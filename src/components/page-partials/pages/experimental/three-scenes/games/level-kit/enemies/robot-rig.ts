import {
  AnimationClip, AnimationMixer, Group, LoopOnce, MathUtils, Sphere, Vector3, type AnimationAction,
  type Object3D, type SkinnedMesh,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { buildRifleGrip } from "../../../character-controller/rifle/rifle-grip";
import { solveRifleGrip, solveSawGrip } from "../../../character-controller/rifle/rifle-ik";
import type { buildSawMotion } from "../../../character-controller/rifle/saw-motion";
import { CUT_TIME, READY_SAW, SAW_ATTACKS, SAW_PERIOD, WEAPONS, type RobotWeapon } from "../../../character-controller/rifle/weapons";
import { ENEMY_WEAPONS } from "./enemy-kinds";
import { TERRAIN_SHADOW_MASK } from "../landscape/shadow-layers";
import type { PlayerSight } from "./level-combat";
import type { HunterProfile, Pivot, StalkerMotion } from "./stalker-brain";
import { robotTurn } from "./robot-turn";
import { StalkerContact } from "./stalker-contact";
import { takeBuild, zombieClip } from "./zombie-takes";

export type RobotLOD = 0 | 1 | 2;
export const ROBOT_ROOT = "/3d-models/skeleton-robot/";
export const robotURL = (lod: RobotLOD) => ROBOT_ROOT + "Skeleton-Robot-LOD" + lod + ".glb";

export const ROBOT_SCALE = 2.38; // about 2 m in the crouched idle
const SWIPE = 39, LANDING_HIT = 47;
const mix = MathUtils.lerp;

// The run clip covers 2.47 m per cycle in place, about 3 m/s at 1×.
// Chasing at 5–7 m/s played it at 1.7–2.3×, like fast-forwarded film.
export const robotProfile: HunterProfile = {
  size: 1, back: 1.68,
  eye: 1.74, chase: 3.1, burst: 3.6, pounceRange: 5.6, prep: 0.34, maxRate: 1.2, turnRate: 7, pivotDuration: 0.6,
  walkStride: 1.052 * ROBOT_SCALE, sprintStride: 1.04 * ROBOT_SCALE, walkCycle: 43 / 30, sprintCycle: 25 / 30,
  idleCycle: 121 / 30, standoff: 1.33, clawRange: 1.36, clawImpact: 1.02, clawEnd: 2.05,
  clawFrame(t) {
    // Hold the tell, then let the left wrist travel through the target.
    if (t < 0.84) return 33 * t / 0.84;
    if (t < this.clawImpact) return mix(33, SWIPE, (t - 0.84) / (this.clawImpact - 0.84));
    return mix(SWIPE, 72, (t - this.clawImpact) / (this.clawEnd - this.clawImpact));
  },
};

// The chase clock uses the Stalker's launch/landing landmarks. Sample the
// corresponding Mixamo pose without adding another jump on top of physics.
function jumpFrame(frame: number, attack: boolean) {
  const take = attack ? 16 : 18, land = attack ? 40 : 54, end = attack ? 64 : 78;
  if (frame <= take) return frame * 17 / take;
  if (frame <= land) return mix(17, 46, (frame - take) / (land - take));
  if (frame <= land + 1) return 46 + (frame - land);
  return mix(LANDING_HIT, 96, (frame - land - 1) / (end - land - 1));
}

const adjusted = new WeakMap<AnimationClip, AnimationClip>();
function inPlace(clip: AnimationClip) {
  const cached = adjusted.get(clip);
  if (cached) return cached;
  const result = clip.clone();
  const hips = result.tracks.find(t => t.name === "mixamorigHips.position")!;
  for (let i = 0; i < hips.times.length; ++i) {
    const offset = 3 * i;
    if (clip.name === "jump") {
      // Strip the airborne root arc, retaining knee compression and recovery.
      hips.values[offset + 1] = Math.min(hips.values[offset + 1], 0.58);
      hips.values[offset + 2] = Math.min(hips.values[offset + 2], 0.11);
    } else {
      hips.values[offset + 2] *= 0.65;
    }
  }
  adjusted.set(clip, result);
  return result;
}

const climbs = new WeakMap<AnimationClip, AnimationClip>();
/** Measured from the standing pose once, for every robot. */
function climbOf(model: Object3D, idle: AnimationClip) {
  let clip = climbs.get(idle);
  if (!clip) {
    const mixer = new AnimationMixer(model);
    mixer.clipAction(idle).play();
    mixer.update(0);
    climbs.set(idle, clip = zombieClip(model, "scramble", "climb", takeBuild(model), "gait"));
    mixer.stopAllAction();
  }
  return clip;
}

function meshesOf(model: Object3D) {
  const meshes: SkinnedMesh[] = [];
  model.traverse(o => { if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh); });
  return meshes;
}

/** An armed robot gives up the pounce. A firearm holds it at range. */
export function armedProfile(weapon?: RobotWeapon): HunterProfile {
  if (!weapon) return robotProfile;
  return { ...robotProfile, pounceRange: 0, clawRange: 1.8, fireRange: ENEMY_WEAPONS[weapon].range };
}

function armRobot(model: Object3D, weapon: RobotWeapon) {
  const bones = new Map<string, Object3D>();
  model.traverse(o => {
    if (o.name.startsWith("mixamorig")) bones.set(o.name.slice("mixamorig".length).toLowerCase(), o);
  });
  const grip = buildRifleGrip(bones, "robot");
  if (!grip) throw new Error("Skeleton Robot is missing its grip bones");
  const holder = new Group();
  holder.matrixAutoUpdate = false;
  const { melee } = WEAPONS[weapon];
  holder.matrix.copy(melee ? grip.saw.holder : grip.holder);
  grip.right.hand.add(holder);
  const aim = new Vector3();
  const origin = new Vector3();
  const saved = [bones.get("spine"), bones.get("spine1"), bones.get("neck"), bones.get("head"), grip.chest, ...[grip.right, grip.left].flatMap(a =>
    [a.shoulder, a.arm, a.fore, a.hand, ...a.fingers.map(f => f.bone)])]
    .filter((bone): bone is Object3D => !!bone).map(bone => ({ bone, rotation: bone.quaternion.clone() }));
  return {
    ...READY_SAW, nextAttack: 0, holder, weapon, swingTime: Infinity, sword: null as ReturnType<typeof buildSawMotion> | null,
    restore() {
      for (const { bone, rotation } of saved) bone.quaternion.copy(rotation);
    },
    pose(motion: StalkerMotion | "Die", frame: number, dt: number, upper?: PlayerSight["upperBody"]) {
      for (const { bone, rotation } of saved) rotation.copy(bone.quaternion);
      holder.visible = motion !== "Die";
      if (!holder.visible) return null;
      if (melee) {
        // Invert the robot's two-stage wind-up. Its swipe reaches frame
        // 33 at 0.84 s and contact at 39 regardless of the render rate.
        const previous = this.swingTime;
        this.swingTime = motion !== "Claw" ? Infinity : frame < 33 ? 0.32 * frame / 33
          : frame <= SWIPE ? mix(0.32, CUT_TIME, (frame - 33) / (SWIPE - 33))
          : mix(CUT_TIME, SAW_PERIOD, (frame - SWIPE) / (72 - SWIPE));
        if (this.swingTime < previous) {
          this.attack = this.nextAttack;
          this.nextAttack = (this.nextAttack + 1) % SAW_ATTACKS.length;
        }
        const run = motion === "Sprint";
        const stride = (frame / (run ? 25 : 43)) % 1;
        const blend = this.sword?.(dt, this.swingTime, 0.72, run ? 5 : motion === "SandWalk" ? 2 : 0, stride, false, this);
        solveSawGrip(model, grip, this.swingTime, 1, blend, 0, this);
        return motion === "Claw" ? upper?.chest ?? null : null;
      }
      model.getWorldPosition(origin);
      aim.set(0, 1.35, 6);
      model.localToWorld(aim.divideScalar(ROBOT_SCALE));
      if (upper && motion === "Idle") {
        const dx = upper.chest.x - origin.x, dz = upper.chest.z - origin.z;
        const distance = Math.hypot(dx, dz);
        if (dx * Math.sin(model.rotation.y) + dz * Math.cos(model.rotation.y) > distance * 0.94) {
          aim.copy(upper.chest).sub(origin);
          aim.multiplyScalar(Math.max(1, 2 / distance)).add(origin).setY(upper.chest.y);
        }
      }
      solveRifleGrip(model, grip, aim, 1, 1, 0, undefined, true);
      return null;
    },
  };
}

export function robotRig(source: Object3D, clips: AnimationClip[], weapon?: RobotWeapon) {
  const model = clone(source);
  model.scale.setScalar(ROBOT_SCALE);
  const meshes = meshesOf(model);
  for (const mesh of meshes) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.mask |= TERRAIN_SHADOW_MASK;
    mesh.boundingSphere = new Sphere(new Vector3(0, 0.42, 0), 1.23);
  }
  // Each compressed LOD has a slightly different quantization box baked
  // into the inverse bind matrices. Keep the running pose and mixer intact.
  function detail(scene: Object3D) {
    // Keep the actor's cut index buffers and matching inverse bind matrices.
    if (model.userData.injured) return;
    meshesOf(scene).forEach((part, i) => {
      const mesh = meshes[i];
      mesh.geometry = part.geometry;
      mesh.material = part.material;
      mesh.skeleton.boneInverses = part.skeleton.boneInverses;
    });
  }
  const get = (name: string) => {
    const clip = AnimationClip.findByName(clips, name);
    if (!clip) throw new Error("Missing Skeleton Robot animation " + name);
    return clip;
  };
  const jump = inPlace(get("jump"));
  const climbing = climbOf(model, get("idle"));
  const actions = {
    Idle: get("idle"), Sprint: get("run"), SandWalk: get("walk"),
    Claw: inPlace(get("swipe")), Bound: jump, Pounce: jump, Climb: climbing, Die: get("die"),
  };
  const mixer = new AnimationMixer(model);
  const claws = new StalkerContact(model, "Left"), above = new Vector3();
  const turn = robotTurn(model);
  const mount = weapon && armRobot(model, weapon);
  let current: AnimationAction | undefined;
  function pose(motion: StalkerMotion | "Die", time: number, dt: number, upper?: PlayerSight["upperBody"], pivot?: Pivot | null) {
    mount?.restore();
    claws.restore();
    turn.restore();
    // The robot neither bites nor screams: its profile has no such attacks.
    const clip = actions[motion as keyof typeof actions];
    if (current?.getClip() !== clip) {
      const next = mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play();
      next.paused = next.clampWhenFinished = true;
      if (current) next.crossFadeFrom(current, motion === "Die" ? 0.15 : motion === "Climb" || current.getClip() === climbing ? 0.19 : 0.09, false);
      current = next;
    }
    const frame = motion === "Pounce" || motion === "Bound" ? jumpFrame(time * 30, motion === "Pounce") : time * 30;
    current.time = Math.min(clip.duration, frame / 30);
    mixer.update(dt);
    turn.pose(motion, time, pivot);
    if (mount) return mount.pose(motion, frame, dt, upper);
    if (!upper) return null;
    if (motion === "Climb") return above.lerpVectors(upper.chest, upper.head, 0.75);
    if (motion === "Claw") return claws.fit(motion, frame, upper, SWIPE);
    if (motion === "Pounce") return claws.fit(motion, frame, upper, LANDING_HIT);
    return null;
  }
  pose("Idle", 0, 0);
  return {
    model, pose, detail, mount, fallDuration: actions.Die.duration,
    dispose() {
      for (const mesh of meshes) mesh.skeleton.dispose();
    },
  };
}
