import { BufferAttribute, BufferGeometry } from "three";

/** Carved by scripts/redwall-crags.py: two cliffs and a boulder, each a grid wrapped round its core. */
export const CRAGS_URL = "/3d-models/redwall/crags.bin";
const COLS = 160, ROWS = 120;
/** The box the numbers of a grid are parts of, metres. */
const BOX = [[40, 90, 40], [40, 90, 40], [2, 2, 2]];
export const CRAG_KINDS = ["Ребра", "Ребра навхрест", "Валун"];

/** Every `step`-th line of the grid. All levels share the points. */
function weave(step: number) {
  const out: number[] = [], row = COLS + 1;
  for (let r = 0; r < ROWS; r += step) for (let c = 0; c < COLS; c += step) {
    const a = r * row + c, up = a + step * row;
    out.push(a, up, a + step, a + step, up, up + step);
  }
  return new Uint16Array(out);
}
export type Crag = { fine: BufferGeometry; coarse: BufferGeometry; vertices: Float32Array; indices: Uint32Array };

export function readCrags(data: ArrayBuffer): Crag[] {
  const points = new Int16Array(data), count = (COLS + 1) * (ROWS + 1);
  const fineIndex = new BufferAttribute(weave(1), 1), coarseIndex = new BufferAttribute(weave(2), 1);
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    uv[2 * i] = i % (COLS + 1) / COLS;
    uv[2 * i + 1] = Math.floor(i / (COLS + 1)) / ROWS * .999 + .0005;
  }
  return BOX.map((box, k) => {
    const vertices = Float32Array.from(points.subarray(k * count * 3, (k + 1) * count * 3), (v, i) => v / 16000 * box[i % 3]);
    const fine = new BufferGeometry();
    fine.setAttribute("position", new BufferAttribute(vertices, 3));
    fine.setAttribute("uv", new BufferAttribute(uv, 2));
    fine.setIndex(fineIndex);
    fine.computeVertexNormals();
    fine.computeBoundingBox();
    fine.computeBoundingSphere();
    const coarse = fine.clone();
    for (const name of ["position", "uv", "normal"]) coarse.setAttribute(name, fine.getAttribute(name));
    coarse.setIndex(coarseIndex);
    return { fine, coarse, vertices, indices: Uint32Array.from(coarseIndex.array) };
  });
}
