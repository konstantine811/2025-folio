import { Color, Group, Mesh, Quaternion, Vector3, type Interpolant, type Material, type Object3D } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { adaptMixamoClip, spreadArms } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import { BodySurface } from "../../../character-controller/rifle/body-surface";
import { installHubFingers } from "../../starter-hub/hub-fingers";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { desertOutfit, dressPilot, fieldModel } from "../../arah/field-armor";
import { obriiPilotRig } from "../components/obrii-pilot-rig";
import type { DummyLook, DummyRole } from "./dummy-settings";
import { prepareEnemyMesh } from "./enemy-mesh";
import { RISE, RISE_URLS } from "./knockdown";

const PACK = "/3d-models/animations-pack/";
export const DUMMY_URLS = [encodeURI(PACK + "Locomotion Pack/idle.fbx"), ...RISE_URLS];

export const DUMMY_MODELS: Record<DummyLook, string> = { pilot: fieldModel, wood: sampleHubConfig.modelPath };

/** One colour per role, to tell them apart from a distance. */
export const DUMMY_PAINT: Record<DummyRole, string> = { none: "#e3a13c", guard: "#8fa04e", stalker: "#c4573b", robot: "#5b8fbf" };
const skins = new WeakMap<Material, Map<DummyRole, Material>>();
function dummySkin(material: Material, role: DummyRole) {
  let painted = skins.get(material);
  if (!painted) skins.set(material, painted = new Map());
  let skin = painted.get(role);
  if (!skin) {
    skin = material.clone();
    if (material.name !== "outline") (skin as Material & { color?: Color }).color?.multiply(new Color(DUMMY_PAINT[role]));
    painted.set(role, skin);
  }
  return skin;
}

export const dummyScale = (look: DummyLook) => look === "wood" ? sampleHubConfig.modelScale : obriiPilotRig.scale;

/** A character of the game at rest, standing on its own origin. `size` 1 is its usual height. */
export function dummyRig(source: Object3D, sources: Group[], look: DummyLook, role: DummyRole = "none", size = 1) {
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
    node.material = Array.isArray(node.material) ? node.material.map(m => dummySkin(m, role)) : dummySkin(node.material, role);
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
  const clips = sources.map((clip, i) => adaptMixamoClip({ name: DUMMY_URLS[i], target: model, source: clip, skipMissingBones: true }));
  spreadArms(clips[0], model, wood ? 0.13 : 0.08);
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
  return { root, model, hips, surface, updateDetail, sample, place, toRest, dispose };
}
export type DummyRig = ReturnType<typeof dummyRig>;
