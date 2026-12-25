import {
  Group, MathUtils, Mesh, Object3D, Uint16BufferAttribute, Vector3,
  type AnimationClip, type BufferGeometry, type Interpolant,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { adaptMixamoClip, spreadArms } from "../three-scenes/character-controller/character-animation/adapt-mixamo-clip";
import { boneId, editableBone, GRIP, ITEM, PoseLayer, type Motion, type PoseId, type PoseSet } from "../three-scenes/character-controller/character-animation/pose-corrections";
import type { GeneratedMotion } from "../three-scenes/character-controller/character-animation/generated-motion";
import { FLASHLIGHT_SCALE } from "../three-scenes/character-controller/character-attachment/flashlight-model";
import { HandGripSolver } from "../three-scenes/character-controller/character-attachment/hand-grip-core";
import { buildRig, NAMES, sampleRifle } from "../three-scenes/character-controller/rifle/rifle-animation";
import { buildRifleGrip, type RifleGrip } from "../three-scenes/character-controller/rifle/rifle-grip";
import { solveRifleGrip } from "../three-scenes/character-controller/rifle/rifle-ik";
import { RELOAD, RIFLE, RIFLE_POINTS, type RifleClipName } from "../three-scenes/character-controller/rifle/rifle-config";
import { createRifleModel } from "../three-scenes/character-controller/rifle/rifle-model";
import { poseMagazine, previewDrop, releaseMagazine, type MagazineDrop } from "../three-scenes/character-controller/rifle/rifle-reload";
import { obriiPilotRig } from "../three-scenes/games/level-kit/components/obrii-pilot-rig";
import { hubHandClip, installHubFingers } from "../three-scenes/games/starter-hub/hub-fingers";
import { sampleHubConfig } from "../three-scenes/games/starter-hub/sample-hub.config";
import type { PlayCharacter } from "../three-scenes/games/level-kit/use-level-editor-store";
import { bonesOf } from "./animation-core";
import { canAim, gearOf, type Gear } from "./level-poses";

// WebGPU widens glTF joint indices in place on upload. A Uint32 attribute
// then binds as an integer in WebGL, but the skinning shader expects vec4.
// SkeletonUtils.clone shares geometry, so keep the fix local to the preview.
const webglSkins = new WeakMap<BufferGeometry, BufferGeometry>();
function previewGeometry(source: BufferGeometry) {
  const joints = source.getAttribute("skinIndex");
  if (!(joints?.array instanceof Uint32Array)) return source;
  let geometry = webglSkins.get(source);
  if (!geometry) {
    geometry = source.clone();
    // glTF JOINTS_0 is unsigned byte or unsigned short before WebGPU upload.
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(joints.array, joints.itemSize));
    webglSkins.set(source, geometry);
  }
  return geometry;
}

function locomotion(model: Object3D, character: PlayCharacter, clips: AnimationClip[], idle: Group, name: Motion) {
  const hub = sampleHubConfig.animationNames;
  const names = character === "obrii"
    ? { idle: "Idle", walk: "Walk", run: "Run", air: "FallingIdle" }
    : { idle: hub.idle, walk: hub.run, run: hub.run, air: hub.fall };
  let clip = clips.find(c => c.name === names[name]);
  if (character === "hub" && name === "idle") {
    clip = adaptMixamoClip({ source: idle, target: model, name: "PACK_IDLE", skipMissingBones: true });
    spreadArms(clip, model, MathUtils.degToRad(8));
  }
  if (!clip) throw new Error("Відсутній кліп " + name);
  if (character === "hub") clip = hubHandClip(clip);
  const tracks = clip.tracks.flatMap(track => {
    const [node, property] = track.name.split(".");
    const target = model.getObjectByName(node);
    if (!target || (property !== "quaternion" && property !== "position" && property !== "scale")) return [];
    const sampler = (track as unknown as { createInterpolant(): Interpolant }).createInterpolant();
    return [{ value: target[property], sampler }];
  });
  return {
    duration: clip.duration,
    sample(time: number) {
      for (const { value, sampler } of tracks) value.fromArray(sampler.evaluate(time) as unknown as number[]);
    },
  };
}

/** Sample directly at the requested time, independently of playback direction.
 * No controller, physics world or input side effects are needed in Studio. */
export function buildPreview(
  character: PlayCharacter, id: PoseId, source: Group, clips: AnimationClip[], fbxs: Group[], prop?: Group, attachment: Gear = gearOf(id),
  motion?: GeneratedMotion,
) {
  const root = new Group(), stage = new Group();
  root.name = "studio-character";
  root.scale.setScalar(character === "hub" ? sampleHubConfig.modelScale : obriiPilotRig.scale);
  const model = clone(source);
  if (character === "hub") installHubFingers(model);
  model.traverse(node => {
    if (!(node instanceof Mesh)) return;
    node.frustumCulled = false;
    node.geometry = previewGeometry(node.geometry);
  });
  root.add(model);
  stage.add(root);
  root.updateMatrixWorld(true);
  const bones = bonesOf(model);
  const rest = bones.map(bone => ({ bone, rotation: bone.quaternion.clone(), position: bone.position.clone() }));
  const nodes = new Map<string, Object3D>();
  for (const bone of bones) if (editableBone(bone.name)) nodes.set(boneId(bone.name), bone);

  const gear = gearOf(id), name = id.split(".")[1];
  const layer = new PoseLayer();
  const target = new Vector3();
  const item = new Group(), gripHandle = new Object3D();
  item.name = "studio-item";
  // The preview can try another prop without replacing the equipped item
  // in Play. Capture the same local socket as the corresponding grip solver.
  const attached = attachment === gear ? item : new Group();
  const rifle = gear === "rifle" && attachment === gear && prop ? createRifleModel(prop) : undefined;
  const kit = rifle?.kit;
  let rifleGrip: RifleGrip | undefined;
  if (prop) {
    if (attachment === gear) {
      nodes.set(ITEM, item);
      nodes.set(GRIP, gripHandle);
    } else {
      const hand = nodes.get("righthand")!;
      attached.matrixAutoUpdate = false;
      if (attachment === "rifle") {
        const grip = buildRifleGrip(nodes);
        if (grip) attached.matrix.copy(grip.holder);
      } else {
        const solver = new HandGripSolver();
        const socket = solver.update(root, 1, null);
        if (socket) {
          attached.matrix.compose(socket.position, socket.rotation, new Vector3().setScalar(FLASHLIGHT_SCALE));
          hand.updateWorldMatrix(true, false);
          attached.matrix.premultiply(hand.matrixWorld.clone().invert());
        }
        solver.restore();
      }
      hand.add(attached);
    }
    attached.add(rifle?.model ?? prop.clone(true));
  }
  let duration: number;
  let pose: (time: number, phase: number) => void;
  if (motion) {
    duration = (motion.frames - 1) / 30;
    // PoseLayer samples the generated bones immediately before manual offsets.
    pose = () => {};
  } else if (gear === "rifle") {
    const r = buildRig(root, fbxs);
    if (!r) throw new Error("Скелет не підтримує хват AK");
    rifleGrip = r.grip;
    item.matrixAutoUpdate = false;
    item.matrix.copy(r.grip.holder);
    r.grip.right.hand.add(item);
    const clip = name as RifleClipName;
    const base = NAMES.indexOf(clip === "fire" ? "aimIdle" : clip === "reload" ? "idle" : clip);
    const frame = {
      weights: NAMES.map((_, i) => +(i === base)), times: NAMES.map(() => 0),
      armed: 1, reload: +(clip === "reload"), fire: +(clip === "fire"), reloadTime: 0,
    };
    const length = r.clips[NAMES.indexOf(clip)].duration;
    duration = clip === "reload" ? RIFLE.reloadSeconds : length;
    const aim = canAim(id);
    pose = (time, phase) => {
      frame.times[base] = time % r.clips[base].duration;
      if (phase === 1 && !frame.fire && !frame.reload) frame.times[base] = length;
      frame.reloadTime = phase * length;
      sampleRifle(r, frame, phase * length);
      solveRifleGrip(root, r.grip, aim ? target : null, +aim, 1, frame.reload, phase);
    };
  } else {
    const clip = locomotion(model, character, clips, fbxs[0], name as Motion);
    duration = clip.duration;
    const torch = gear === "torch" ? new HandGripSolver() : null;
    if (torch) {
      item.scale.setScalar(FLASHLIGHT_SCALE);
      stage.add(item);
    }
    pose = time => {
      torch?.restore();
      clip.sample(time);
      // Snap the procedural grip to the selected pitch even when scrubbing backwards.
      const grip = torch?.update(root, 2, canAim(id) ? target : null, name === "run");
      if (grip) {
        item.position.copy(grip.position);
        item.quaternion.copy(grip.rotation);
      }
    };
  }
  const dropped = kit && name === "reload" ? kit.magazine.clone() : undefined;
  if (dropped) {
    dropped.name = "AK-dropped";
    item.add(dropped);
  }
  let launch: MagazineDrop | undefined, launchEdits: PoseSet | undefined;
  let magazineLanded = false;
  function samplePose(phase: number, pitch: number, edits: PoseSet) {
    layer.restore();
    for (const { bone, rotation, position } of rest) {
      bone.quaternion.copy(rotation);
      bone.position.copy(position);
    }
    const angle = MathUtils.degToRad(pitch);
    target.set(0, 1.4 + 80 * Math.sin(angle), 80 * Math.cos(angle));
    pose(phase * duration, phase);
    layer.poses = edits;
    const socket = layer.apply(root, id, phase, gear === "free" ? undefined : item, motion);
    if (kit && rifleGrip) poseMagazine(kit, rifleGrip, root, name === "reload" ? phase : -1);
    return socket;
  }
  return {
    stage, model, nodes, item: attached, duration,
    get magazineLanded() { return magazineLanded; },
    sample(phase: number, pitch: number, edits: PoseSet) {
      if (dropped && kit) {
        dropped.visible = phase >= RELOAD.drop;
        // Capture the actual release key even when scrubbing straight to the end.
        if (dropped.visible && (!launch || launchEdits !== edits)) {
          samplePose(RELOAD.drop, pitch, edits);
          launch = releaseMagazine(kit.magazine, root);
          launchEdits = edits;
        }
      }
      const socket = samplePose(phase, pitch, edits);
      magazineLanded = dropped?.visible && launch
        ? previewDrop(dropped, launch, (phase - RELOAD.drop) * duration) : false;
      stage.updateMatrixWorld(true);
      if (nodes.has(GRIP)) {
        const matrix = socket ?? item.matrixWorld;
        matrix.decompose(gripHandle.position, gripHandle.quaternion, gripHandle.scale);
        if (gear === "rifle") gripHandle.position.copy(RIFLE_POINTS.grip).applyMatrix4(matrix);
      }
      return layer.gripFraction;
    },
  };
}
