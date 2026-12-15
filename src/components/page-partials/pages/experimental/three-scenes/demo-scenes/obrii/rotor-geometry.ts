import { actionBlue, deckTheme } from "./palette";
import { BufferGeometry, Color, Float32BufferAttribute, type Object3D } from "three";
import type { Vent } from "./deck-layout";

const orientation = { x: Math.PI / 2, "-x": -Math.PI / 2, z: 0, "-z": Math.PI, y: 0 };

export function placeRotor(target: Object3D, [x, y, z, w, h, face]: Vent) {
  target.position.set(x, y, z);
  target.rotation.set(face === "y" ? -Math.PI / 2 : 0, orientation[face], 0);
  target.scale.set(w, h, Math.min(w, h));
  target.updateMatrix();
}

// Cover just the printed impeller. The baked square housing, labels and rim
// remain on deck.glb. The mask, rotor, guard and bearings share one draw.
export function impellerGeometry() {
  const positions: number[] = [], colors: number[] = [], moving: number[] = [], indices: number[] = [];
  const tau = Math.PI * 2;
  const point = (r: number, angle: number, z: number, paint: string, rotor = 0) => {
    positions.push(r * Math.cos(angle), r * Math.sin(angle), z);
    colors.push(...new Color(paint).toArray());
    moving.push(rotor);
    return moving.length - 1;
  };
  function band(radius: number, width: number, depth: number, paint: string, divisions = 24) {
    const disc = radius === width;
    const centre = disc ? point(0, 0, depth, paint) : -1;
    const first = moving.length;
    for (let i = 0; i < divisions; i++) {
      const outer = point(radius, tau * i / divisions, depth, paint);
      const next = first + ((i + 1) % divisions) * (disc ? 1 : 2);
      if (disc) indices.push(centre, outer, next);
      else {
        const inner = point(radius - width, tau * i / divisions, depth, paint);
        indices.push(inner, outer, next, inner, next, next + 1);
      }
    }
  }
  band(.385, .385, .003, "#0e1010", 32);
  for (let i = 0; i < 7; i++) {
    const a = tau * i / 7;
    const root = point(.062, a, .012, "#383e3c", 1);
    const lead = point(.242, a + .04, .017, "#92948b", 1);
    const tip = point(.347, a + .20, .014, "#adb0a4", 1);
    const rim = point(.346, a + .55, .016, "#585e5a", 1);
    const trailing = point(.26, a + .65, .022, "#494f4c", 1);
    const heel = point(.072, a + .47, .023, "#636861", 1);
    indices.push(root, lead, heel, lead, trailing, heel, lead, tip, rim, lead, rim, trailing);
    if (!i) {
      const mark = point(.291, a + .18, .023, deckTheme.primary, 1);
      point(.322, a + .225, .023, deckTheme.primary, 1);
      point(.318, a + .49, .023, actionBlue, 1);
      point(.289, a + .47, .023, actionBlue, 1);
      indices.push(mark, mark + 1, mark + 2, mark, mark + 2, mark + 3);
    }
  }
  for (const r of [.158, .239, .321]) band(r, .008, .034, "#75776f");
  for (let i = 0; i < 8; i++) {
    const a = tau * i / 8;
    const k = point(.077, a - .066, .035, "#535752");
    point(.38, a - .019, .035, "#585f59");
    point(.38, a + .019, .035, "#8f9185");
    point(.077, a + .066, .035, "#72776e");
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  band(.099, .099, .037, "#8e8d80", 12);
  band(.082, .082, .04, "#282c2b", 12);
  band(.036, .036, .044, "#aaa99e", 8);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("blade", new Float32BufferAttribute(moving, 1));
  geometry.setIndex(indices);
  return geometry;
}
