import { Color, Group, Mesh, Quaternion, Vector3, type AnimationClip, type Interpolant, type Material, type Object3D } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { adaptMixamoClip, spreadArms } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import { BodySurface } from "../../../character-controller/rifle/body-surface";
import { installHubFingers } from "../../starter-hub/hub-fingers";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { desertOutfit, dressPilot, fieldModel } from "../../arah/field-armor";
import { obriiPilotRig } from "../components/obrii-pilot-rig";
import type { DummyLook } from "./dummy-settings";
import { enemyPhase } from "./enemy-tactics";
import { prepareEnemyMesh } from "./enemy-mesh";
import { RISE, RISE_URLS } from "./knockdown";

const PACK = "/3d-models/animations-pack/";
export const DUMMY_URLS = [encodeURI(PACK + "Locomotion Pack/idle.fbx"), ...RISE_URLS];

export const DUMMY_MODELS: Record<DummyLook, string> = { pilot: fieldModel, wood: sampleHubConfig.modelPath };

/** Plain white plastic, whatever the role. The seams between the parts stay dark. */
const skins = new WeakMap<Material, Material>();
function dummySkin(material: Material) {
  if (material.name.startsWith("outline")) return material;
  let skin = skins.get(material);
  if (!skin) {
    skin = material.clone();
    Object.assign(skin, { color: new Color("#f4f4f2"), roughness: 0.55, metalness: 0 });
    skins.set(material, skin);
  }
  return skin;
}

/** Metres from the soles to the crown, as each character is built. */
export const DUMMY_HEIGHT: Record<DummyLook, number> = { wood: 2.42, pilot: 1.74 };
/** Makes a dummy as tall as the hero, give or take a few centimetres of its own. */
export function dummySize(look: DummyLook, hero: DummyLook, id: string) {
  return DUMMY_HEIGHT[hero] / DUMMY_HEIGHT[look] * (0.96 + 0.08 * enemyPhase(id));
}

export const dummyScale = (look: DummyLook) => look === "wood" ? sampleHubConfig.modelScale : obriiPilotRig.scale;

/** Recordings fitted to each character once, however many of them there are. */
const fitted = new WeakMap<Object3D, Map<string, AnimationClip>>();
/** `model` has to be in the pose it was built in. `spread` keeps the arms off the hips. */
export function dummyClip(scene: Object3D, look: DummyLook, model: Object3D, source: Group, name: string, spread: boolean) {
  let clips = fitted.get(scene);
  if (!clips) fitted.set(scene, clips = new Map());
  let clip = clips.get(name);
  if (!clip) {
    clip = adaptMixamoClip({ name, target: model, source, skipMissingBones: true });
    if (spread) spreadArms(clip, model, look === "wood" ? 0.13 : 0.08);
    clips.set(name, clip);
  }
  return clip;
}

/** A character of the game at rest, standing on its own origin. `size` 1 is its usual height. */
export function dummyRig(source: Object3D, sources: Group[], look: DummyLook, size = 1) {
  const wood = look === "wood";
  const root = new Group();
  root.userData.camExcludeCollision = true;
  root.scale.setScalar(dummyScale(look) * size);
  const model = clone(source);
  if (wood) installHubFingers(model);
  else dressPilot(model, desertOutfit);
  model.traverse(node => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = true;
    if (!wood) {
      node.frustumCulled = false;
      return;
    }
    node.material = Array.isArray(node.material) ? node.material.map(dummySkin) : dummySkin(node.material);
  });
  const surface = new BodySurface(model);
  const updateDetail = wood ? prepareEnemyMesh(model) : () => {};
  root.add(model);
  root.updateMatrixWorld(true);

  const hips = model.getObjectByName("mixamorigHips")!;
  const rest: { node: Object3D; turn: Quaternion }[] = [];
  model.traverse(node => { rest.push({ node, turn: node.quaternion.clone() }); });
  const seat = hips.position.clone();
  /** Back to the pose the model was built in. */
  function toRest() {
    for (const { node, turn } of rest) node.quaternion.copy(turn);
    hips.position.copy(seat);
  }
  const clips = sources.map((clip, i) => dummyClip(source, look, model, clip, i ? DUMMY_URLS[i] : "idle", !i));
  const curve = (clip: number, name: string) => {
    const track = clips[clip].tracks.find(t => t.name === name) as unknown as { createInterpolant(): Interpolant } | undefined;
    return track?.createInterpolant();
  };
  // The wooden hands keep their relaxed shape. Everything else follows the clips.
  const channels = clips[0].tracks.filter(t => t.name.endsWith(".quaternion") && !(wood && /Hand(Index|Middle|Ring|Pinky|Thumb)/i.test(t.name)))
    .map(({ name }) => ({ joint: model.getObjectByName(name.split(".")[0])!, curves: clips.map((_, i) => curve(i, name)) }));

  // Root travel of the recordings, scaled from their skeleton to this one.
  const travel = sources.map(clip => clip.animations[0].tracks.find(t => /Hips\.position$/i.test(t.name)) as unknown as { values: Float32Array; times: Float32Array; createInterpolant(): Interpolant });
  const paths = travel.map(track => track.createInterpolant());
  const standing = hips.getWorldPosition(new Vector3()).y - root.getWorldPosition(new Vector3()).y;
  const scale = standing / travel[0].values[1];
  const end = [RISE.back, RISE.front].map(({ clip, to }) => new Vector3().fromArray(paths[1 + clip].evaluate(to) as unknown as number[]));
  const q = new Quaternion(), p = new Vector3();

  /** Put the hips at an offset from the root, in metres along its facing. */
  function place(x: number, y: number, z: number) {
    root.updateWorldMatrix(true, false);
    root.localToWorld(p.set(x, y, z).divideScalar(root.scale.x));
    hips.position.copy(hips.parent!.worldToLocal(p));
  }

  /** Idle at `time`, or a rise blended into it by `weight`. */
  function sample(time: number, rise?: { side: keyof typeof RISE; at: number; weight: number }) {
    const range = rise && RISE[rise.side];
    for (const { joint, curves } of channels) {
      const idle = curves[0]!;
      joint.quaternion.fromArray(idle.evaluate(time % clips[0].duration) as unknown as number[]);
      const up = range && curves[1 + range.clip];
      if (up && rise) joint.quaternion.slerp(q.fromArray(up.evaluate(rise.at) as unknown as number[]), rise.weight);
    }
    const y = (paths[0].evaluate(time % clips[0].duration) as unknown as number[])[1] * scale;
    if (!range || !rise) return place(0, y, 0);
    const at = paths[1 + range.clip].evaluate(rise.at) as unknown as number[];
    const stop = end[rise.side === "back" ? 0 : 1];
    place((at[0] - stop.x) * scale * rise.weight, y + (at[1] * scale - y) * rise.weight, (at[2] - stop.z) * scale * rise.weight);
  }
  function dispose() {
    const suit = model.getObjectByName("ArahOutfit");
    if (suit instanceof Mesh) suit.geometry.dispose();
  }
  return { root, model, hips, surface, updateDetail, standing, recorded: scale, sample, place, toRest, dispose };
}
export type DummyRig = ReturnType<typeof dummyRig>;
