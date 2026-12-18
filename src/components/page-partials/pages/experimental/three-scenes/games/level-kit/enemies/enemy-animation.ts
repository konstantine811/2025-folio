import { AnimationMixer, Color, Group, LoopOnce, MathUtils, Mesh, Vector3, type Material, type Object3D } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { adaptMixamoClip } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import { FootIKSolver, type GroundQuery } from "../../../character-controller/character-animation/foot-ik-core";
import { adaptRifleClips, AIM_WALK, BASE, buildRig, NAMES, sampleRifle } from "../../../character-controller/rifle/rifle-animation";
import { RIFLE_POINTS } from "../../../character-controller/rifle/rifle-config";
import { BodySurface } from "../../../character-controller/rifle/body-surface";
import { solveRifleGrip } from "../../../character-controller/rifle/rifle-ik";
import { createRifleModel } from "../../../character-controller/rifle/rifle-model";
import { poseMagazine } from "../../../character-controller/rifle/rifle-reload";
import { hubHandClip, installHubFingers } from "../../starter-hub/hub-fingers";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { prepareEnemyMesh } from "./enemy-mesh";

const falls = ["death from the front", "death from the back", "death from front headshot", "death from back headshot"];
export const FALL_URLS = falls.map(file => encodeURI("/3d-models/animations-pack/rifle/Pro Rifle Pack/" + file + ".fbx"));
const directions = AIM_WALK.map(name => NAMES.indexOf(name));
const base = BASE.map(name => NAMES.indexOf(name));
const idle = NAMES.indexOf("idle"), walk = NAMES.indexOf("walk"), run = NAMES.indexOf("run");
const sprint = NAMES.indexOf("sprint");
const ready = NAMES.indexOf("aimIdle"), fire = NAMES.indexOf("fire"), reload = NAMES.indexOf("reload");
const skins = new WeakMap<Material, Material>();
const tint = new Color("#4b4f58");

function enemySkin(material: Material) {
  let skin = skins.get(material);
  if (!skin) {
    skin = material.clone();
    (skin as Material & { color?: Color }).color?.multiply(tint);
    skins.set(material, skin);
  }
  return skin;
}

export function enemyClips(source: Object3D, rifle: Group[], deaths: Group[]) {
  const hips = source.getObjectByName("mixamorigHips")!;
  return {
    clips: adaptRifleClips(source, hips, rifle, true),
    deaths: deaths.map((fbx, i) => hubHandClip(adaptMixamoClip({
      source: fbx, target: source, name: falls[i], skipMissingBones: true,
      translationScale: hips.position.length() / fbx.getObjectByName("mixamorigHips")!.position.length(),
    }))),
  };
}

/** Drive the live pose from movement each frame. No mixer actions are
 * started during render, so an effect teardown cannot stop locomotion. */
export function createEnemyRig(source: Object3D, rifle: Group, clips: ReturnType<typeof enemyClips>, phase: number) {
  const root = new Group();
  // The follow camera would CPU-skin the body and outline on every nearby
  // ray, even after the fall. Shots use the Rapier capsule and BodySurface.
  root.userData.camExcludeCollision = true;
  root.scale.setScalar(sampleHubConfig.modelScale);
  const model = clone(source);
  installHubFingers(model);
  model.traverse(node => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = true;
    node.material = Array.isArray(node.material) ? node.material.map(enemySkin) : enemySkin(node.material);
  });
  // Hit locations need the individual parts, before rendering batches
  // them together or switches to a lower detail silhouette.
  const surface = new BodySurface(model);
  const updateDetail = prepareEnemyMesh(model);
  root.add(model);
  root.updateMatrixWorld(true);
  const rig = buildRig(root, clips);
  if (!rig) throw new Error("Missing rifle rig on the Level Kit enemy");
  const { grip } = rig;
  const holder = new Group();
  holder.name = "enemy-rifle";
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(grip.holder);
  const gun = createRifleModel(rifle);
  gun.model.traverse(node => { if (node instanceof Mesh) node.castShadow = node.name === "AK47" || node.name === "AK-magazine"; });
  holder.add(gun.model);
  grip.right.hand.add(holder);
  const head = model.getObjectByName("mixamorigHead")!;
  const muzzle = new Vector3();
  const focus = new Vector3();
  const feet = new FootIKSolver(sampleHubConfig.footRest);
  const frame = {
    weights: NAMES.map((_, i) => +(i === idle)), times: clips.clips.map(clip => phase * clip.duration),
    armed: 1, fire: 0, reload: 0, reloadTime: 0,
  };
  let stride = phase, aim = 0, sinceShot = Infinity;
  const desired = NAMES.map(() => 0);
  const death = new AnimationMixer(root);
  function fall(front: boolean, headshot: boolean) {
    const clip = clips.deaths[(headshot ? 2 : 0) + (front ? 0 : 1)];
    const action = death.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.fadeIn(0.14).play();
    return clip.duration;
  }

  function falling(dt: number) {
    death.update(dt);
    if (gun.kit) poseMagazine(gun.kit, grip, root, -1);
  }

  const animate = (dt: number, velocity: Vector3, target: Vector3 | null, shot: boolean, reloadPhase: number,
    flinch: number, ground: GroundQuery) => {
    const speed = Math.hypot(velocity.x, velocity.z);
    const moving = speed > 0.12;
    const aiming = target !== null && reloadPhase < 0;
    const running = !aiming && speed > 3;
    const sprinting = running && speed > 5.5;
    desired.fill(0);
    if (aiming && moving) {
      const angle = Math.atan2(velocity.x, velocity.z) - root.rotation.y;
      const sector = MathUtils.euclideanModulo(angle / (Math.PI / 4), 8);
      const lo = Math.floor(sector);
      desired[directions[lo]] = 1 - (sector - lo);
      desired[directions[(lo + 1) % 8]] = sector - lo;
    } else {
      desired[aiming ? ready : !moving ? idle : sprinting ? sprint : running ? run : walk] = 1;
    }
    // In-place clips. Advance by metres actually travelled, including
    // sideways steps. A blocked character slows to a planted stance.
    stride = (stride + dt * speed / (sprinting ? 4.25 : running ? 3.55 : aiming ? 2.85 : 2.23)) % 1;
    for (const i of base) {
      frame.weights[i] = MathUtils.damp(frame.weights[i], desired[i], 12, dt);
      if (frame.weights[i] < 0.001) frame.weights[i] = 0;
      const duration = clips.clips[i].duration;
      frame.times[i] = i === idle || i === ready ? (frame.times[i] + dt) % duration : stride * duration;
    }
    sinceShot = shot ? 0 : sinceShot + dt;
    frame.fire = 1 - MathUtils.smoothstep(sinceShot, 0.045, 0.19);
    frame.reload = MathUtils.damp(frame.reload, +(reloadPhase >= 0), 13, dt);
    if (frame.reload > 0.999) frame.reload = 1;
    if (frame.reload < 0.001) frame.reload = 0;
    if (reloadPhase >= 0) frame.reloadTime = clips.clips[reload].duration * reloadPhase;
    sampleRifle(rig, frame, Math.min(sinceShot, 0.2) * clips.clips[fire].duration / 0.2);
    if (flinch > 0) grip.chest?.rotateX(-0.32 * flinch);
    feet.update(root, dt, true, ground, !moving);
    if (aiming) focus.copy(target);
    aim = MathUtils.damp(aim, +aiming, 14, dt);
    solveRifleGrip(root, grip, aim > 0.001 ? focus : null, MathUtils.smoothstep(aim, 0, 1), 1, frame.reload,
      reloadPhase < 0 ? 1 : reloadPhase);
    if (gun.kit) poseMagazine(gun.kit, grip, root, reloadPhase);
    holder.localToWorld(muzzle.copy(RIFLE_POINTS.muzzle));
  };
  // A floor or the player may still be loading when the mesh first appears.
  animate(0, new Vector3(), null, false, -1, 0, () => null);
  return { root, head, holder, muzzle, animate, fall, falling, updateDetail, surface };
}
