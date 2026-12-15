import { BufferGeometry, Float32BufferAttribute } from "three";

// Atlas rectangles from the same sheet as the surrounding doorway.
// One mirrored mesh per leaf, including the edges visible while it travels.
export function shutterGeometry(side: number) {
  const positions: number[] = [], uvs: number[] = [];
  const plate = [1163,233,192,192], dark = [1597,657,112,88], steel = [1233,3,192,192];
  const stripe = [1809,547,112,88], light = [1263,201,24,24];
  function panel(left: number, bottom: number, right: number, top: number, depth: number, rect: number[], lettering = false) {
    const [x,y,w,h] = rect;
    for (const [u,v] of [[0,0],[0,1],[1,0],[1,0],[0,1],[1,1]]) {
      positions.push(u ? right : left, v ? bottom : top, depth);
      // Keep lettering readable on both mirrored leaves, viewed from the hall.
      const s = lettering && side > 0 ? 1 - u : u;
      uvs.push((x + s*w) / 2048, (y + v*h) / 1024);
    }
  }
  panel(0,0,1.864,2.74,.057,steel);
  panel(0,0,1.864,2.74,-.057,dark);
  panel(.165,.285,1.842,2.52,-.059,plate);
  panel(.165,1.74,1.842,1.901,-.062,stripe);
  panel(.165,1.705,1.842,1.722,-.062,stripe);
  panel(.185,.048,1.828,.25,-.06,[1249,629,192,80],true);
  panel(.009,.02,.148,2.72,-.061,steel);
  panel(.06,.36,.097,2.34,-.064,light);
  panel(.29,1.08,.76,1.55,-.061,[1099,723,192,192],true);
  panel(1.07,.47,1.68,.59,-.061,[297,965,256,48]);
  for (const [y,z] of [[0,0],[0,1],[1,0],[1,0],[0,1],[1,1]]) {
    positions.push(0, y * 2.74, z ? .057 : -.057);
    uvs.push(.955 + .032 * z, .64 + .05 * y);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  return geo;
}
