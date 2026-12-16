import { type Object3D, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector3 } from "three";

// Panel junctions in millimetres in the pilot's Helmet frame, +Z forward.
// The chin brace and the dock with its eight sockets belong to the shared Cowl.
function prismHelmet() {
  const positions: number[] = [], colors: number[] = [];
  const shell = new Color(0xdee3e5), pearl = new Color(0xf4f5f3), side = new Color(0xbac4cc);
  const rim = new Color(0x798591), seal = new Color(0x222931), recess = new Color(0x10151a);
  const p = (x: number, y: number, z: number) => new Vector3(x, y, z);
  function triangle(a: Vector3, b: Vector3, c: Vector3, color: Color) {
    for (const v of [a, b, c]) {
      positions.push(v.x / 1000, v.y / 1000, v.z / 1000);
      colors.push(color.r, color.g, color.b);
    }
  }
  // Each plate sits on a continuous dark backing with a narrow chamfer.
  function panel(color: Color, ...points: Vector3[]) {
    const center = points.reduce((sum, v) => sum.add(v), p(0, 0, 0)).divideScalar(points.length);
    const out = center.clone().sub(p(0, 105, 45)).normalize();
    const joined = points.filter(v => v.x === 0).length === 2;
    const edge = (v: Vector3, gap: number, height: number) => {
      const result = v.clone().lerp(center, gap / v.distanceTo(center)).addScaledVector(out, height);
      // Mirrored halves meet at the centreline without a bevel down the nose.
      if (joined && v.x === 0) result.x = 0;
      return result;
    };
    const top = center.clone().addScaledVector(out, 4);
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const u = edge(a, 1, 2), v = edge(b, 1, 2);
      const s = edge(a, 3, 4), t = edge(b, 3, 4);
      if (a.x !== 0 || b.x !== 0) {
        triangle(a, b, v, seal); triangle(a, v, u, seal);
        triangle(u, v, t, rim); triangle(u, t, s, rim);
      }
      triangle(s, t, top, color);
    });
  }

  const brow = p(0, 175, 193), bridge = p(0, 82, 202), crown = p(0, 241, 101);
  const crest = p(0, 244, 23), back = p(0, 194, -65);
  for (const sign of [-1, 1]) {
    const at = (x: number, y: number, z: number) => p(sign * x, y, z);
    const a = at(54, 185, 171), b = at(78, 127, 161), c = at(58, 50, 154);
    const d = at(95, 87, 114), e = at(109, 103, 52), f = at(103, 176, 65);
    const g = at(80, 209, 125), h = at(62, 228, 50), i = at(92, 196, -18);
    const j = at(84, 190, -70), k = at(102, 136, -26), l = at(101, 69, -6);
    panel(pearl, bridge, brow, a, b, at(36, 75, 185));
    panel(shell, at(36, 75, 185), b, d, c);
    panel(shell, b, a, g, f);
    panel(side, d, b, f, e);
    panel(pearl, brow, crown, g, a);
    panel(shell, crown, crest, h, g);
    panel(shell, g, h, i, f);
    panel(side, crest, back, j, i, h);
    panel(shell, f, i, k, e);
    panel(side, i, j, at(97, 110, -74), k);
    panel(seal, back, j, at(97, 110, -74), at(0, 120, -82));
    panel(rim, k, at(97, 110, -74), at(80, 54, -45), l);
    panel(seal, f, k, l, at(103, 34, 47), e);
    panel(seal, c, d, e, at(92, 58, 55), at(46, 60, 137));
    panel(seal, bridge, at(36, 75, 185), c, at(46, 60, 137), at(0, 82, 179));

    // Recessed ear unit, hinged cover and vent slots.
    panel(seal, at(101, 108, 62), at(111, 75, 65), at(109, 29, 53),
      at(81, 13, 41), at(74, 48, 51), at(82, 86, 65));
    panel(seal, at(109, 29, 53), at(114, 55, 3), at(84, 33, -5), at(81, 13, 41));
    panel(recess, at(105, 160, 49), at(112, 146, -9), at(109, 62, -16),
      at(102, 19, 27), at(103, 30, 63), at(110, 98, 70));
    panel(side, at(112, 151, 46), at(115, 135, 6), at(115, 95, 8), at(112, 105, 55));
    panel(shell, at(113, 103, 57), at(116, 94, 5), at(114, 55, 3),
      at(109, 25, 30), at(110, 34, 59), at(113, 79, 67));
    for (const y of [111, 119, 127]) {
      const v = [at(120, y, 17), at(120, y + 4, 17), at(119, y + 9, 40), at(119, y + 5, 40)];
      triangle(v[0], v[1], v[2], seal); triangle(v[0], v[2], v[3], seal);
    }
  }
  // Inlaid triangular insignia on the centre ridge.
  const tip = p(0, 115, 204), notch = p(0, 124, 203);
  for (const x of [-10, 10]) {
    triangle(tip, notch, p(x, 134, 201), rim);
    triangle(p(0, 131, 202), p(0, 134, 201), p(x, 134, 201), rim);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({
    vertexColors: true, side: DoubleSide, roughness: 0.46, metalness: 0.18,
  }));
  mesh.name = "Prism";
  return mesh;
}

export type HelmetStyle = "classic" | "prism";

export function mountHelmet(helmet: Object3D, style: HelmetStyle) {
  if (style === "classic") return;
  const canopy = helmet.getObjectByName("Canopy")!;
  const markings = helmet.getObjectByName("Markings")!;
  const prism = prismHelmet();
  canopy.visible = markings.visible = false;
  helmet.add(prism);
  return () => {
    canopy.visible = markings.visible = true;
    prism.removeFromParent();
    prism.geometry.dispose();
    prism.material.dispose();
  };
}
