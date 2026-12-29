import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { createNoise3D } from "simplex-noise";
import { rockSizes, type RockSettings } from "./rocks";

type Random = (min: number, max: number) => number;
type Face = Vector3[];
const tau = Math.PI * 2;

// Cut an irregular convex block with a family of oblique fracture planes.
// The new face is formed by the ordered intersections of the old edges.
function cut(faces: Face[], n: Vector3, distance: number) {
  const ring: Face = [];
  const result: Face[] = [];
  for (const face of faces) {
    const next: Face = [];
    let a = face[face.length - 1];
    let da = a.dot(n) - distance;
    for (const b of face) {
      const db = b.dot(n) - distance;
      if ((da < 0) !== (db < 0)) {
        const p = a.clone().lerp(b, da / (da - db));
        // Adjacent faces traverse the same edge in opposite directions.
        const shared = ring.find(q => q.distanceToSquared(p) < 1e-18);
        if (!shared) ring.push(p);
        next.push(shared ?? p);
      }
      if (db < 0) next.push(b);
      a = b;
      da = db;
    }
    if (next.length >= 3) result.push(next);
  }
  if (ring.length >= 3) {
    const center = ring.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(ring.length);
    const u = ring[0].clone().sub(center).normalize();
    const v = n.clone().cross(u);
    const angle = (p: Vector3) => Math.atan2(p.dot(v) - center.dot(v), p.dot(u) - center.dot(u));
    ring.sort((a, b) => angle(a) - angle(b));
    result.push(ring);
  }
  return result;
}

function fracture(rand: Random, wear: number, chip: boolean, whole: number) {
  const corners = Array.from({ length: 8 }, (_, i) =>
    new Vector3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1));
  let faces = [[0,4,6,2], [1,3,7,5], [0,1,5,4], [2,6,7,3], [0,2,3,1], [4,5,7,6]]
    .map(face => face.map(i => corners[i]));
  for (const corner of corners) {
    const n = corner.clone().multiply(new Vector3(rand(.45,1), rand(.4,1), rand(.4,1))).normalize();
    faces = cut(faces, n, rand(1.12, 1.48) - wear * .18 + whole);
  }
  if (!chip) {
    for (let i = 0; i < 12; i++) {
      const axis = Math.floor(i / 4);
      const n = new Vector3();
      n.setComponent((axis+1)%3, i & 1 ? 1 : -1);
      n.setComponent((axis+2)%3, i & 2 ? 1 : -1);
      n.multiply(new Vector3(rand(.6,1), rand(.6,1), rand(.6,1))).normalize();
      n.setComponent(axis, rand(-.24,.24)).normalize();
      faces = cut(faces, n, rand(1.21,1.38) - wear * .17);
    }
  }
  return faces;
}

type Block = {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  yaw?: number; slope?: number; lean?: number; taper?: number;
  bend?: (p: Vector3) => void;
  chip?: boolean;
  /** Less broken corners, so that an edge is left to hold on to. */
  whole?: number;
};

// Units are metres before the editor transform. A separate random stream per
// block keeps the layout stable when an artist changes the erosion or debris.
export function rockGeometry({ shape, seed, size, tilt, erosion, debris }: Omit<RockSettings, "coverage" | "biome">) {
  function stream(initial: number): Random {
    let state = initial;
    return (min, max) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return min + (max - min) * state / 4294967296;
    };
  }
  const rand = stream(Math.imul(seed, 2654435761));
  const noise = createNoise3D(() => rand(0, 1));
  const wear = erosion / 100, scale = rockSizes[size];
  const slope = Math.tan(tilt * Math.PI / 180);
  const vertices: number[] = [], indices: number[] = [], tones: number[] = [];
  let serial = 0;

  function block({ x, y, z, w, h, d, yaw = 0, lean = 0, slope: grade = 0, taper = .12, bend, chip = false, whole = 0 }: Block) {
    const local = stream(seed ^ Math.imul(++serial, 1597334677));
    const faces = fracture(local, wear, chip, whole);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const shade = local(.74, 1.13), offset = local(-50, 50);
    const rake = local(-.14, .14), skew = local(-.15,.15);
    for (const face of faces) {
      const start = vertices.length / 3;
      for (const a of face) {
        const n = noise(a.x + offset, a.y, a.z);
        const radius = 1 - taper * a.y + n * wear * .115;
        const u = (a.x * radius + skew * a.z) * w / 2;
        const v = (a.z * radius + rake * a.y) * d / 2;
        const p = new Vector3(u, (a.y + n * wear * .105) * h / 2, v);
        if (bend) bend(p);
        p.x += lean * p.y;
        p.y += u * grade;
        p.set(x + c*p.x - s*p.z, y + p.y, z + s*p.x + c*p.z);
        p.x += slope * p.y;
        vertices.push(p.x * scale, p.y * scale, p.z * scale);
        const base = Math.min(1, Math.max(.34, .45 + p.y * 1.55));
        tones.push(shade * base * (.85 + a.y * .16 + n * .13));
      }
      for (let j = 2; j < face.length; j++) indices.push(start, start+j-1, start+j);
    }
  }

  const scatter: [number, number, number][] = [];
  switch (shape) {
    case "cliff": {
      // Continuous fluted walls, with the same longitudinal fractures at
      // every elevation. Closely spaced rings form ledges that catch snow.
      const sides = 64;
      const rings = [-.2, -.04, 0, .035, .094, .155, .16, .25, .38, .404, .41, .57, .71, .718, .795, .895, .96, 1, 1.014];
      const lean = rand(-1.5, 1.5), crown = rand(-.13, .13), head = rand(0, tau);
      const taper = rand(.08, .38), phase = rand(8, 72);
      for (const [row, t] of rings.entries()) {
        const cap = Math.max(0, (t - .87) / .15);
        const ledge = row === 5 || row === 9 || row === 12 ? .085 : 0;
        for (let i = 0; i < sides; i++) {
          const a = i * tau / sides, u = Math.cos(a), v = Math.sin(a);
          const fault = noise(phase + 3 * u, 3 * v, t * .65);
          const flute = noise(11 * u, phase + 11 * v, t * .54);
          const chip = noise(7 * u, 7 * v, t * 11);
          const face = (u ** 6 + v ** 6) ** (-1 / 6);
          const r = face * (1 - taper * t + .3 * Math.max(0, 1 - t * 9) - cap ** 3 * .53)
            * (1 + wear * (.13 * fault + .095 * flute + .054 * chip + ledge * (1 + fault)));
          const y = 36 * (t + Math.max(0, t) ** 3 * crown * Math.sin(a + head) + .011 * fault + .002 * chip);
          vertices.push((u * r * 7 + lean * t + slope * y) * scale, y * scale, v * r * 7 * scale);
          tones.push((.9 + .16 * flute + .14 * fault + .066 * chip) * Math.min(1, .57 + Math.max(0, t) * 5));
          if (row > 0) {
            const p = (row - 1) * sides + i, q = (row - 1) * sides + (i + 1) % sides;
            indices.push(p, p + sides, q, q, p + sides, q + sides);
          }
        }
      }
      const top = (rings.length - 1) * sides;
      // Cap from the central axis. A fan from the rim folds over itself
      // on the concave flutes and leaves dark wedges on the summit.
      const baseCenter = vertices.length / 3;
      for (const t of [rings[0], rings[rings.length - 1]]) {
        vertices.push((lean + slope * 36) * t * scale, 36 * t * scale, 0);
        tones.push(.93);
      }
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        indices.push(baseCenter, i, j, baseCenter + 1, top + j, top + i);
      }
      scatter.push([0, 9.6, 9.6]);
      break;
    }
    case "crag": {
      // Strata with a broken lip every arm's length, up to a flat top. A body
      // climbs all sizes alike, so the lips are laid out in level metres.
      const m = 1 / scale, top = 6.4, half = 4.4, front = 1.7;
      // The mass behind: tall fractured columns, set back so that the lips stand out.
      for (let i=0; i<5; i++) {
        const x = (i-2)*1.86 + rand(-.2,.2), h = top - .35 + rand(-.3,.05);
        const back = 1.5, d = back + front - rand(.2,.32)*m;
        block({ x, y:(h-.8)/2, z:d/2-back, w:rand(2.3,2.9), h:h+.8, d, yaw:rand(-.02,.02), taper:rand(-.01,.02) });
      }
      for (const side of [-1,1]) for (let i=0; i<3; i++) {
        const h = top*rand(.3,.92-i*.2);
        block({ x:side*(half+.1+i*.45), y:h*.4, z:rand(-.9,.5), w:rand(1.3,2.1), h:h*1.2, d:rand(1.6,2.7), yaw:side*rand(0,.4), slope:-side*rand(.1,.4), taper:.16 });
      }
      for (let i=0; i<3; i++) {
        const h = top*rand(.25,.7);
        block({ x:(i-1)*2.7+rand(-.4,.4), y:h*.4, z:-front-.1, w:rand(2,3), h:h*1.2, d:rand(1,1.9), slope:rand(-.2,.2), taper:.2 });
      }
      // The lips. Seams run on through a row, and every row starts elsewhere.
      const rows = Math.round((top/m - 1.1) / .74), rise = (top/m - 1.1) / rows;
      for (let row=0; row<=rows; row++) {
        const last = row === rows, y = 1.1 + row*rise;
        let x = -half/m + rand(-.3,.5);
        while (x < half/m - .7) {
          const w = last ? rand(2.2,3.4) : rand(1.6,2.7), d = rand(1,1.4), h = rand(.62,.9);
          block({ x:(x+w/2)*m, y:(y + (last ? 0 : rand(-.06,.06)) - h/2)*m, z:front + (rand(-.05,.05) - d/2)*m,
            w:w*m*1.12, h:h*m, d:d*m, slope:rand(-.035,.035), yaw:rand(-.05,.05), taper:rand(-.02,.05), chip:true, whole:.2 });
          x += w + (last ? -.2 : rand(.05,.4));
        }
      }
      block({ x:0, y:top-.42, z:-.25, w:half*2.05, h:.84, d:front*1.9, taper:.03 });
      scatter.push([0,half+.5,front+.9]);
      break;
    }
    case "boulder": {
      const h = rand(1.35, 2.3), lean = rand(-.45,.45);
      block({ x:0, y:h*.35, z:0, w:rand(1.9,2.7), h, d:rand(1.5,2.2), yaw:rand(-.6,.6), lean,
        slope:rand(-.42,.42), taper:.28 });
      for (const side of [-1,1]) {
        const r = rand(.48,1.16);
        block({ x:side*.84, y:r*.18, z:rand(-.6,.6), w:r, h:r*1.18, d:r*.91, lean, slope:rand(-.5,.5), taper:.35 });
      }
      scatter.push([0,1.45,1.15]);
      break;
    }
    case "slabs": {
      const layers = Math.floor(rand(3,6)), rise = rand(-.12,.12);
      let y = -.6;
      for (let i=0; i<layers; i++) {
        const top = i===layers-1;
        const h = top ? rand(.34,.64) : rand(.7,1.22);
        const x = rand(-.4,.4) + i*.21;
        block({ x, y:y+h*.5+rise*x, z:rand(-.22,.22), w:top ? 6.6 : rand(5,6.2), h, d:rand(3.6,4.7),
          yaw:rand(-.11,.11), slope:rise, taper:rand(-.16,.13) });
        y += h*.79;
      }
      block({ x:.32, y:y*.41, z:0, w:4.85, h:y*1.16, d:3.35, slope:rise, taper:.18 });
      for (let i=0; i<5; i++) {
        const x = rand(-3.6,-1.8), h = (i+1)*.36;
        block({ x, y:h*.37, z:rand(-1.9,1.9), w:rand(1.4,3.1), h, d:rand(1.2,2), slope:.15 });
      }
      scatter.push([0,3.9,2.4]);
      break;
    }
    case "pillar": {
      const height = rand(8.5,13);
      for (let i=0; i<10; i++) {
        const angle = tau * i / 9;
        const r = i===0 ? 0 : rand(1.2,2.5);
        const x = Math.cos(angle)*r, z = Math.sin(angle)*r;
        const width = i===0 ? 2.95 : rand(1.1,2.1);
        const h = height * (i===0 ? 1 : rand(.34,1.18) * (1.28-r*.3));
        let y = -.65;
        const breaks = Math.ceil(h / 4);
        for (let j=0; j<breaks; j++) {
          const dy = j===breaks-1 ? h-y : h/breaks * rand(.7,1.18);
          const w = width*(1-y*.034);
          block({ x:x*(1-y*.03), y:y+dy*.5, z:z*(1-y*.03), w, h:dy+.27, d:w*1.04,
            slope:rand(-.23,.23), yaw:angle*.23, taper:rand(-.04,.15) });
          y += dy;
        }
      }
      scatter.push([0,3.6,3.5]);
      break;
    }
    case "ridge": {
      const grade = rand(.37,.61);
      for (let i=0; i<11; i++) {
        const x = i===0 ? 0 : rand(-3.6,3.4);
        const z = i===0 ? 0 : rand(-1.75,1.75);
        const h = (x+5)*grade * (i===0 ? .86 : rand(.62,1.45));
        block({ x, y:0, z, w:i===0 ? 9.8 : rand(2.3,4.5), h:h*2.16, d:i===0 ? 2.8 : rand(.65,1.7),
          yaw:rand(-.16,.16), slope:grade*rand(.85,1.35), lean:.18, taper:rand(.02,.16),
          bend:p=>{ if (p.y < 0) p.y -= Math.max(0, p.x*grade); } });
      }
      // Parallel, staggered fins break up the long sloping face.
      for (let i=0; i<8; i++) {
        const x = (i%4-1.5)*1.95 + rand(-.4,.4);
        const h = (x+5)*grade*rand(.52,.89);
        block({ x, y:h*.3, z:(i<4 ? -1 : 1)*rand(1.48,1.95), w:rand(1.8,3.2), h:h*1.5,
          d:rand(.48,.95), lean:.29, slope:grade*1.24, taper:.17 });
      }
      scatter.push([0,5.35,2.5]);
      break;
    }
    case "arch": {
      const rx = rand(4.3,5.5), ry = rand(4.9,6.4);
      const count = 13, span = Math.PI / count;
      for (let i=0; i<count; i++) {
        const mid = (i+.5)*span;
        const bend = (p: Vector3) => {
          const a = mid - p.x / rx;
          p.set((rx+p.y)*Math.cos(a), (ry+p.y)*Math.sin(a)-.24, p.z);
        };
        block({ x:0, y:0, z:0, w:rx*span*1.62, h:rand(1.58,2.25), d:rand(2.4,3.1), bend, taper:-.02 });
        if (i%2 === 0) {
          block({ x:0, y:0, z:rand(-.8,.8), w:rx*span*rand(1.4,2.7), h:rand(.5,1.14), d:rand(1.25,2.5),
            bend:p=>{p.y+=.92; bend(p);} });
        }
      }
      block({ x:-1.12, y:ry+.64, z:.13, w:rx*.72, h:.74, d:2.35, slope:.17, taper:.14 });
      for (const side of [-1,1]) {
        for (let j=0; j<5; j++) {
          const h = rand(2.7,4.8)*(1-j*.17);
          block({ x:side*(rx+j*.56), y:h*.32, z:rand(-.54,.54), w:rand(2.4,3.2), h:h*1.27, d:rand(3.2,4.6),
            lean:-side*.25, slope:-side*rand(.18,.48), taper:.25 });
        }
        scatter.push([side*(rx+.9),2.8,2.55]);
      }
      break;
    }
    case "cluster": {
      const lean = rand(.37,.83);
      for (let i=0; i<13; i++) {
        const a = i*tau/5, r = .24*i;
        const h = rand(1.55,3.95)*(1-.056*i);
        block({ x:r*Math.cos(a), y:h*.04, z:r*.58*Math.sin(a), w:rand(.64,1.42), h, d:rand(.8,1.95),
          lean, yaw:rand(-.34,.34), slope:rand(.16,.58), taper:rand(.15,.42) });
      }
      scatter.push([0,3.5,1.84]);
    }
  }

  // Loose stones move with the ground under them, so they stay out of the main
  // collider. `looseStoneCollider` makes the ones too big to step over solid.
  const solidIndexCount = indices.length;
  const solidVertexCount = vertices.length / 3;
  const chips: { start: number; end: number; first: number; center: Vector3 }[] = [];
  for (const [center,rx,rz] of scatter) {
    const rubble = stream(seed + Math.round(center*1000));
    const count = Math.round((18+rx*8)*debris/100*(size === "S" ? .45 : 1));
    for (let i=0; i<count; i++) {
      const a = rubble(0,tau), r = rubble(.8,1.32);
      const d = rubble(.06,.15) + Math.pow(rubble(0,1),3)*Math.min(.67,rx*.24);
      const x = center+Math.cos(a)*rx*r, z = Math.sin(a)*rz*r;
      const start = vertices.length / 3, first = indices.length;
      block({ x, y:d*.08, z, w:d*1.3, h:d*rubble(.52,1.28),
        d, yaw:a, chip:true, slope:rubble(-.5,.5), taper:.24 });
      chips.push({ start, end: vertices.length / 3, first, center: new Vector3(x*scale, 0, z*scale) });
    }
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("tone", new Float32BufferAttribute(tones, 1));
  geometry.setAttribute("coat", new Float32BufferAttribute(new Float32Array(tones.length), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  // Keep the authored positions only for loose chips. Each placement starts
  // from these offsets, so moving a formation back and forth cannot drift.
  const rest = geometry.attributes.position.array.slice(solidVertexCount * 3);
  return { geometry, solidIndexCount, solidVertexCount, chips, rest };
}

/** Stones lower than this are stepped over; the rest block the way. Metres in the level. */
export const SOLID_STONE_HEIGHT = 0.35;

/** A triangle mesh of the loose stones tall enough to be obstacles, where they
 * lie now. `scaleY` is the object's vertical scale. Null when all are small. */
export function looseStoneCollider({ geometry, chips }: ReturnType<typeof rockGeometry>, scaleY: number) {
  const position = geometry.attributes.position.array, index = geometry.index!.array;
  const vertices: number[] = [], indices: number[] = [];
  chips.forEach(({ start, end, first }, i) => {
    let low = Infinity, high = -Infinity;
    for (let v = start; v < end; v++) {
      low = Math.min(low, position[v*3+1]);
      high = Math.max(high, position[v*3+1]);
    }
    // A stone hidden for lack of support is collapsed to a point and drops out here.
    if ((high - low) * Math.abs(scaleY) < SOLID_STONE_HEIGHT) return;
    const shift = vertices.length / 3 - start;
    for (let v = start*3; v < end*3; v++) vertices.push(position[v]);
    const last = i + 1 < chips.length ? chips[i+1].first : index.length;
    for (let k = first; k < last; k++) indices.push(index[k] + shift);
  });
  return vertices.length ? { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) } : null;
}
