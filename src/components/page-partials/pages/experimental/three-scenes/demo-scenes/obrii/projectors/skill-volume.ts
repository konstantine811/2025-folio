import { accentSRGB } from "../deck/palette";
import {
  AdditiveBlending, BufferGeometry, DoubleSide, Group, InterleavedBuffer, InterleavedBufferAttribute,
  LineSegments, Mesh, Points, ShaderMaterial,
} from "three";
import type { ProjectionKind } from "../tour/portfolio-route";

type Position = [number, number, number];
type Plot = (t: number) => Position;
const tau = Math.PI * 2;
const gatherSeconds = 1.1;
const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
const { sin, cos } = Math;
const xy = (r: number, a: number): Position => [r * cos(a), r * sin(a), 0];
const xz = (r: number, a: number, y: number): Position => [r * cos(a), y, r * sin(a)];

// One static buffer per primitive type. Strength, spot size and white highlights
// are vertex data, so a sweep across a globe needs no CPU particle updates.
function plotGeometry(kind: ProjectionKind) {
  const lines: number[] = [], dots: number[] = [], faces: number[] = [];
  const dot = (p: Position, strength = .8, size = 4, highlight = 0) =>
    dots.push(...p, strength, size, highlight);
  const line = (a: Position, b: Position, strength = .5, highlight = 0) =>
    lines.push(...a, strength, 0, highlight, ...b, strength, 0, highlight);
  function curve(count: number, strength: number, plot: Plot) {
    let previous = plot(0);
    for (let i = 1; i <= count; i++) {
      const p = plot(i / count);
      line(previous, p, strength);
      previous = p;
    }
  }

  switch (kind) {
    case "frontend": {
      // Segmented interface dial with a fine graduated scale.
      for (const r of [.125, .17, .297, .394, .442, .484]) curve(80, .54, t => xy(r, t * tau));
      for (let i = 0; i < 120; i++) {
        const a = tau * i / 120;
        line(xy(.35, a), xy(i % 5 ? .365 : .391, a), i % 5 ? .32 : .76);
        if (i % 30 === 0) line(xy(.055, a), xy(.236, a), .54);
        if (i % 10 === 0) dot(xy(.464, a), .89, 5, i === 0 ? 1 : 0);
      }
      for (let i = 0; i < 8; i++) {
        const start = i * tau / 8;
        const r = i % 2 ? .422 : .266;
        for (const dr of [0, .009, .018]) {
          curve(14, i % 3 ? .86 : .4, t => xy(r + dr, start + t * (i % 2 ? .58 : .46)));
        }
      }
      dot([0, 0, 0], 1, 14);
      break;
    }
    case "gamepad": {
      // The controls sit in front of an open browser frame. Leave the sill
      // broken behind the grips so additive lines don't cross the buttons.
      function path(points: [number, number][], z: number, strength: number) {
        for (let i = 1; i < points.length; i++) line([...points[i - 1], z], [...points[i], z], strength);
      }
      const frame = -.18;
      path([[-.41, -.17], [-.51, -.17], [-.51, .38], [-.47, .42], [.47, .42],
        [.51, .38], [.51, -.17], [.41, -.17]], frame, .56);
      line([-.51, .3, frame], [.51, .3, frame], .49);
      for (const x of [-.43, -.37, -.31]) dot([x, .36, frame], 1, 6, .6);
      line([-.16, .36, frame], [.32, .36, frame], .4);
      const grip: [number, number][] = [
        [0, .105], [.16, .105], [.225, .15], [.31, .15], [.377, .11], [.412, .04],
        [.456, -.15], [.47, -.31], [.453, -.38], [.408, -.407], [.35, -.398],
        [.31, -.36], [.205, -.21], [.145, -.185], [0, -.185],
      ];
      for (const side of [-1, 1]) {
        const outline: [number, number][] = grip.map(([x, y]) => [side * x, y]);
        path(outline, .11, 1);
        path(outline, -.02, .35);
        for (const i of [2, 3, 5, 7, 9, 11, 13]) line([...outline[i], -.02], [...outline[i], .11], .56);
        curve(20, .82, t => [side * .12 + .047 * cos(t * tau), -.092 + .047 * sin(t * tau), .13]);
        dot([side * .12, -.092, .14], 1, 6);
      }
      const x = -.265, a = .033, b = .088;
      path([[x-a,b], [x+a,b], [x+a,a], [x+b,a], [x+b,-a], [x+a,-a], [x+a,-b],
        [x-a,-b], [x-a,-a], [x-b,-a], [x-b,a], [x-a,a], [x-a,b]], .14, 1);
      for (let i = 0; i < 4; i++) {
        const cx = .265 + .069 * cos(i * tau / 4), cy = .069 * sin(i * tau / 4);
        curve(14, 1, t => [cx + .03 * cos(t * tau), cy + .03 * sin(t * tau), .14]);
        dot([cx, cy, .14], .95, 5, .67);
      }
      path([[-.033, .059], [.041, .015], [-.033, -.029], [-.033, .059]], .14, 1);
      break;
    }
    case "terrain": {
      const terrain = (i: number, j: number): Position => {
        const x = i / 22, z = j / 23;
        const h = .36 * Math.exp(-((x - .1) ** 2 + (z + .09) ** 2) * 28)
          + .22 * Math.exp(-((x + .245) ** 2 + (z - .08) ** 2) * 51)
          + .042 * sin(x * 24 + z * 13) * cos(z * 24) + .019 * sin(54 * x - 66 * z);
        return [x, h - .155, z];
      };
      for (let j = -8; j <= 8; j++) for (let i = -11; i <= 11; i++) {
        const p = terrain(i, j);
        if (i > -11) line(p, terrain(i - 1, j), .36 + p[1]);
        if (j > -8) line(p, terrain(i, j - 1), .47 + p[1]);
        dot(p, .72, i % 4 || j % 4 ? 2.45 : 4.25);
      }
      dot(terrain(2, -2), 1, 10, 1);
      break;
    }
    case "telemetry": {
      // An instrument plot, not actual crop readings. Keep the bright trace
      // in front of the columns so it remains readable down the aisle.
      const series = [.24, .36, .29, .53, .61, .44, .68, .79, .65];
      const base = -.36;
      let previous: Position | undefined;
      for (const r of [.46, .505]) curve(72, .42, t => xz(r, t * tau, base - .02));
      for (let n = 0; n < 48; n++) dot(xz(.48, n * tau / 48, base - .02), .7, 4);
      for (let row = 0; row <= 4; row++) {
        const y = base + .19 * row;
        line([-.48, y, -.1], [.48, y, -.1], .24);
        dot([-.48, y, -.1], .95, 6);
      }
      for (const [i, height] of series.entries()) {
        const x = (i - 4) * .103;
        const y = base + height * .78;
        const a: Position = [x - .032, base, 0], b: Position = [x + .032, base, 0];
        const c: Position = [b[0], y, 0], d: Position = [a[0], y, 0];
        for (const v of [a, b, c, a, c, d]) faces.push(...v, .21, 0, .44);
        line(a, d, .58); line(b, c, .58); line(c, d, .9);
        const sample: Position = [x, base + height + .06, .086];
        if (previous) line(previous, sample, 1, .86);
        dot(sample, 1, i === 7 ? 15 : 9, 1);
        previous = sample;
      }
      break;
    }
    case "globe": {
      // Dotted geographic grid, sparser toward the poles.
      const globe = (angle: number, lat: number) => xz(.46 * cos(lat), angle, .46 * sin(lat));
      for (let j = -15; j <= 15; j++) {
        const lat = j * tau / 60;
        const count = Math.max(1, Math.round(58 * cos(lat)));
        if (j % 5 === 0) curve(64, .25, t => globe(t * tau, lat));
        for (let i = 0; i < count; i++) dot(globe(i * tau / count, lat), .66, 2.8);
      }
      for (let i = 0; i < 10; i++) curve(36, .23, t => globe(i * tau / 10, (t - .5) * Math.PI));
      for (const [a, b] of [[.73, .44], [2.34, -.09], [4.19, -.62]]) {
        const p = globe(a, b), q = globe(a + .77, b + .28);
        dot(p, 1, 9, 1);
        dot(q, 1, 7);
        curve(24, .83, t => {
          const v = globe(a + .77 * t, b + .28 * t), scale = 1 + .19 * sin(Math.PI * t);
          return [v[0] * scale, v[1] * scale, v[2] * scale];
        });
      }
      break;
    }
    case "dna": {
      // Two strands with a slight twist between the paired bases.
      const strand = (t: number, side: number) => xz(.233, t * tau * 1.56 + side * Math.PI, t - .5);
      for (const side of [0, 1]) {
        curve(96, 1, t => strand(t, side));
        curve(96, .52, t => strand(t + .014, side));
      }
      for (let i = 0; i <= 27; i++) {
        const a = strand(i / 27, 0), b = strand(i / 27, 1);
        line(a, b, i % 3 === 0 ? .92 : .46, .37);
        for (const p of [a, b]) dot(p, 1, i % 3 === 0 ? 9 : 6, .76);
      }
      for (const y of [-.46, .46]) {
        curve(64, .31, t => xz(.373, t * tau, y));
        for (let i = 0; i < 32; i++) dot(xz(.401, i * tau / 32, y), .62, 3.4);
      }
      break;
    }
  }
  // Negative highlights mark fine dust. Sample the actual wire paths into
  // the existing point buffer so each glyph gathers into its own silhouette.
  // A fixed sequence keeps the same specks on a reverse scroll.
  for (let i = 0; i < lines.length; i += 12) {
    const x = lines[i], y = lines[i + 1], z = lines[i + 2];
    const dx = lines[i + 6] - x, dy = lines[i + 7] - y, dz = lines[i + 8] - z;
    const count = Math.max(1, Math.round(Math.hypot(dx, dy, dz) * 33));
    for (let j = 0; j < count; j++) {
      const seed = (dots.length * .1030056648) % 1;
      const t = (j + seed) / count;
      dot([x + dx * t, y + dy * t, z + dz * t], .63, 2.8 + seed * 3.4, -1 - seed);
    }
  }
  return { lines, dots, faces };
}

export function skillVolume(kind: ProjectionKind, time: { value: number }, reveal = { value: 1 }, emitterY = 0) {
  const { lines, dots, faces } = plotGeometry(kind);
  const group = new Group();
  const pixels = { value: 1 };
  const gather = { value: 0 };
  const buffers: BufferGeometry[] = [];
  const materials: ShaderMaterial[] = [];
  for (const data of [faces, lines, dots]) {
    if (data.length === 0) continue;
    const interleaved = new InterleavedBuffer(new Float32Array(data), 6);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new InterleavedBufferAttribute(interleaved, 3, 0));
    geometry.setAttribute("signal", new InterleavedBufferAttribute(interleaved, 3, 3));
    const material = new ShaderMaterial({
      uniforms: { time, pixels, reveal, gather, emitterY: { value: emitterY }, accent: { value: accentSRGB } },
      defines: data === dots ? { SPARK: 1 } : {},
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float time, pixels, reveal, gather, emitterY;
        uniform vec3 accent;
        attribute vec3 signal;
        varying vec4 light;
        void main() {
          vec4 v = modelViewMatrix * vec4(position, 1.);
          float front = smoothstep(-.42, .38, v.z - modelViewMatrix[3].z);
          float scan = 1. - smoothstep(0., .12, abs(position.y - fract(time * .23) * 1.4 + .7));
          // Reveal the wire drawing behind the incoming particles, bottom first,
          // even for the tilted globe and helix.
          float level = clamp(.5 + dot(viewMatrix[1].xyz, v.xyz - modelViewMatrix[3].xyz), 0., 1.);
          float ink = smoothstep(.44 + .19 * level, .77 + .23 * level, gather);
          vec3 color = mix(accent, vec3(.95, 1., .98), .31 + .65 * signal.z);
          light = vec4(color, ink * reveal * reveal * signal.x * (.44 + .79 * front + .48 * scan));
          #ifdef SPARK
            if (signal.z < 0.) {
              float seed = -signal.z - 1.;
              float phase = seed * 173.18;
              float energy = 1.;
              if (gather < 1.) {
                // Three loose streams lift off the ring, turn, and slow into the
                // actual wire samples. Each seed keeps its path across visits.
                float delay = .2 * level + .14 * seed;
                float t = clamp((gather - delay) / .66, 0., 1.);
                float travel = t * t * (3. - 2. * t);
                float arc = 4. * travel * (1. - travel);
                float stream = floor(fract(seed * 19.) * 3.);
                float angle = stream * 2.094395 + .56 * sin(phase) + 2.8 * travel;
                float radius = .32 * (1. - travel) + (.24 + .24 * fract(seed * 7.)) * arc;
                vec3 offset = vec3(radius * cos(angle), arc * (.12 + .22 * fract(seed * 11.)), radius * sin(angle));
                vec3 source = modelViewMatrix[3].xyz + viewMatrix[1].xyz * (emitterY - modelMatrix[3].y);
                v.xyz = mix(source, v.xyz, travel) + mat3(viewMatrix) * offset;
                energy = smoothstep(0., .32, t) * (1. + .52 * arc);
              }
              float theta = phase + .3 * sin(time + phase);
              vec2 orbit = vec2(cos(theta), sin(theta));
              float halo = .009 + .057 * seed * seed;
              v.xy += orbit * halo;
              vec3 dust = mix(accent, vec3(.94, .98, 1.), fract(seed * 13.));
              if (seed > .91) dust = vec3(1., .78, .49);
              float shimmer = .67 + .3 * sin(phase * 3. + time * 1.7);
              light = vec4(dust, energy * sqrt(reveal) * signal.x * (shimmer + scan * .54));
            }
            gl_PointSize = clamp(signal.y * projectionMatrix[1][1] * pixels / -v.z, 1.9, 130.);
          #endif
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec4 light;
        void main() {
          #ifdef SPARK
            float r = 2. * length(gl_PointCoord - .5);
            float intensity = 1. - smoothstep(.1, .43, r) + .64 * pow(max(0., 1. - r), 2.);
            gl_FragColor = vec4(light.rgb, light.a * intensity);
          #else
            gl_FragColor = light;
          #endif
        }
      `,
    });
    material.forceSinglePass = true;
    const primitive = data === dots ? new Points(geometry, material)
      : data === lines ? new LineSegments(geometry, material) : new Mesh(geometry, material);
    primitive.userData.camExcludeCollision = true;
    primitive.renderOrder = 2;
    group.add(primitive);
    materials.push(material);
    buffers.push(geometry);
  }
  return {
    group, pixels, gather,
    updateGather(visible: boolean, dt: number) {
      if (!visible) gather.value = 0;
      else if (reducedMotion?.matches) gather.value = 1;
      else gather.value = Math.min(1, gather.value + Math.min(dt, .08) / gatherSeconds);
      return gather.value;
    },
    dispose() {
      materials.forEach(m => m.dispose());
      buffers.forEach(b => b.dispose());
    },
  };
}
