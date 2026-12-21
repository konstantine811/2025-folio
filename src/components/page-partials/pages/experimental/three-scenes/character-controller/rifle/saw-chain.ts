import { DynamicDrawUsage, MathUtils, Matrix4, type InstancedMesh, type Object3D } from "three";
import { CUT_TIME, SAW_PERIOD } from "./weapons";

// Local metres in chainsword.glb. The cutting edge is +Y and the tip is +Z.
// Each cutter has a separate connector half a pitch behind it, so the joints
// articulate around both ends while the teeth keep their rigid shape.
const REAR = 0.271, TIP = 0.991, RADIUS = 0.0358;
const STRAIGHT = TIP - REAR;
const HALF = STRAIGHT + Math.PI * RADIUS;
const LENGTH = 2 * HALF;
const matrix = new Matrix4();

function placeLinks(mesh: InstancedMesh, phase: number) {
  for (let i = 0; i < mesh.count; ++i) {
    const s = ((i + phase) % mesh.count) * LENGTH / mesh.count;
    const back = s >= HALF;
    const d = back ? s - HALF : s;
    const angle = Math.max(0, d - STRAIGHT) / RADIUS;
    const z = Math.min(d, STRAIGHT) + RADIUS * Math.sin(angle);
    const y = RADIUS * (1 + Math.cos(angle));
    matrix.makeRotationX(back ? angle + Math.PI : angle);
    matrix.setPosition(0, back ? 2 * RADIUS - y : y, back ? TIP - z : REAR + z);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/** Shared throttle envelope for visible teeth and the two engine loops. */
export function sawThrottle(time: number) {
  return MathUtils.smoothstep(time, 0.055, CUT_TIME - 0.055)
    * (1 - MathUtils.smoothstep(time, CUT_TIME + 0.15, SAW_PERIOD - 0.09));
}

/** Each equipped saw owns its phase. Dropped models keep the baked rest pose. */
export function createSawChain(model: Object3D) {
  const cutters = model.getObjectByName("chain") as InstancedMesh | undefined;
  const joints = model.getObjectByName("chainJoints") as InstancedMesh | undefined;
  if (!cutters?.isInstancedMesh || !joints?.isInstancedMesh) return;
  cutters.instanceMatrix.setUsage(DynamicDrawUsage);
  joints.instanceMatrix.setUsage(DynamicDrawUsage);
  let phase = 0;
  return (dt: number, swing: number) => {
    if (dt <= 0) return;
    const power = sawThrottle(swing);
    // Keep displacement below half a pitch on slow frames. Beyond that
    // the repeating teeth would appear to reverse direction.
    const travel = Math.min(0.44, dt * (1.6 + 23.4 * power));
    phase = (phase + cutters.count - travel) % cutters.count;
    placeLinks(cutters, phase);
    placeLinks(joints, phase + 0.5);
  };
}
