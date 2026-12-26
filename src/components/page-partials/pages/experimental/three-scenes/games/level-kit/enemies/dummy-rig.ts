import { Color, Group, Mesh, Quaternion, Vector3, type Interpolant, type Material, type Object3D } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { adaptMixamoClip, spreadArms } from "../../../character-controller/character-animation/adapt-mixamo-clip";
import { BodySurface } from "../../../character-controller/rifle/body-surface";
import { installHubFingers } from "../../starter-hub/hub-fingers";
import { sampleHubConfig } from "../../starter-hub/sample-hub.config";
import { desertOutfit, dressPilot, fieldModel } from "../../arah/field-armor";
import { obriiPilotRig } from "../components/obrii-pilot-rig";
import type { DummyLook } from "./dummy-settings";
import { prepareEnemyMesh } from "./enemy-mesh";

const PACK = "/3d-models/animations-pack/";
export const DUMMY_URLS = ["Locomotion Pack/idle", "Not So Scary Zombie Pack/zombie stand up", "Not So Scary Zombie Pack/zombie stand up (3)"]
  .map(name => encodeURI(PACK + name + ".fbx"));

export const DUMMY_MODELS: Record<DummyLook, string> = { pilot: fieldModel, wood: sampleHubConfig.modelPath };

/** The part of each recording between lying and standing, in seconds. `head`
 * says where the crown points at the start, along the clip's own facing. */
export const RISE = {
  back: { clip: 1, from: 0.3, to: 2.75, head: -1 },
  front: { clip: 2, from: 1.2, to: 3.1, head: 1 },
} as const;

const skins = new WeakMap<Material, Material>();
const paint = new Color("#e3a13c");
function dummySkin(material: Material) {
  let skin = skins.get(material);
  if (!skin) {
    skin = material.clone();
    if (material.name !== "outline") (skin as Material & { color?: Color }).color?.multiply(paint);
    skins.set(material, skin);
  }
  return skin;
}

/** A character of the game at rest, standing on its own origin. */
export function dummyRig(source: Object3D, sources: Group[], look: DummyLook) {
  const wood = look === "wood";
  const root = new Group();
  root.userData.camExcludeCollision = true;
  root.scale.setScalar(wood ? sampleHubConfig.modelScale : obriiPilotRig.scale);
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
  const end = [RISE.back, RISE.front].map(({ clip, to }) => new Vector3().fromArray(paths[clip].evaluate(to) as unknown as number[]));
  const q = new Quaternion(), p = new Vector3();

  function place(x: number, y: number, z: number) {
    // Offsets are in the clip's facing, on the ground under the root.
    p.set(x, y, z).applyQuaternion(root.quaternion).add(root.position);
    root.updateWorldMatrix(true, false);
    hips.position.copy(hips.parent!.worldToLocal(p));
  }

  /** Idle at `time`, or a rise blended into it by `weight`. */
  function sample(time: number, rise?: { side: keyof typeof RISE; at: number; weight: number }) {
    const range = rise && RISE[rise.side];
    for (const { joint, curves } of channels) {
      const idle = curves[0]!;
      joint.quaternion.fromArray(idle.evaluate(time % clips[0].duration) as unknown as number[]);
      const up = range && curves[range.clip];
      if (up && rise) joint.quaternion.slerp(q.fromArray(up.evaluate(rise.at) as unknown as number[]), rise.weight);
    }
    const y = (paths[0].evaluate(time % clips[0].duration) as unknown as number[])[1] * scale;
    if (!range || !rise) return place(0, y, 0);
    const at = paths[range.clip].evaluate(rise.at) as unknown as number[];
    const stop = end[rise.side === "back" ? 0 : 1];
    place((at[0] - stop.x) * scale * rise.weight, y + (at[1] * scale - y) * rise.weight, (at[2] - stop.z) * scale * rise.weight);
  }
  function dispose() {
    const suit = model.getObjectByName("ArahOutfit");
    if (suit instanceof Mesh) suit.geometry.dispose();
  }
  return { root, model, hips, surface, updateDetail, sample, dispose };
}
export type DummyRig = ReturnType<typeof dummyRig>;
