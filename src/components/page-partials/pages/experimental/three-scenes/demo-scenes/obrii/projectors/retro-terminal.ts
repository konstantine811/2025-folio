import { Mesh, PlaneGeometry, ShaderMaterial } from "three";

type Position = [number, number, number];
type Dot = (point: Position, light: number, size: number) => void;
type Row = (start: Position, end: Position, light: number, size?: number) => void;

const glassY = .174;
const glassZ = .15;

export function terminalPoints(dot: Dot, row: Row) {
  // The two lips around the glass have softer corners than the outer case.
  function rim(w: number, h: number, y: number, z: number, r: number, light: number, cx = 0) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x = cx + sx * (w - r), top = y + sy * (h - r);
      row([cx, y + sy * h, z], [x, y + sy * h, z], light);
      row([cx + sx * w, y, z], [cx + sx * w, top, z], light);
      const count = Math.ceil(Math.PI * r / .044);
      for (let k = 0; k <= count; k++) {
        const a = Math.PI * .5 * k / count;
        dot([x + sx * r * Math.cos(a), top + sy * r * Math.sin(a), z], light, 2.7);
      }
    }
  }
  rim(.42, .315, .145, .16, .035, .98);
  rim(.397, .247, glassY, .164, .043, .55);
  rim(.363, .229, glassY, .158, .049, .94);
  // The rear tapers away from the bezel into a vented CRT enclosure.
  for (const s of [-1, 1]) {
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, inset = Math.max(0, t - .28);
      const x = s * (.42 - inset * .14), z = .134 - t * .51;
      const top = .46 - .11 * inset, bottom = -.17 + .1 * inset;
      const edge = k === 16 || k === 4;
      dot([x, top, z], .89, 2.85);
      dot([x, bottom, z], .7, 2.85);
      if (edge || k % 3 === 0) row([0, top, z], [x, top, z], edge ? .79 : .43, 2.6);
      if (edge) row([x, bottom, z], [x, top, z], .72);
      else if (k > 5) row([x, top - .16, z], [x, top - .03, z], .42, 2.2);
    }
    row([s * .28, -.17, .06], [s * .28, -.225, .06], .72);
  }
  // Speaker grille, brightness controls, power switch and tilt stand.
  for (let i = 0; i < 12; i++) {
    const x = -.355 + i * .021;
    row([x, -.145, .165], [x, -.088, .165], .69, 2.2);
  }
  for (const x of [.135, .201, .335]) dot([x, -.117, .17], 1, x > .3 ? 5 : 3.6);
  row([-.29, -.2, .06], [.29, -.2, .06], .56, 3);
  // Desktop unit with an inset drive slot and louvres.
  rim(.48, .082, -.306, .205, .016, .94);
  for (const s of [-1, 1]) {
    for (const y of [-.388, -.224]) row([s * .48, y, .19], [s * .48, y, -.382], .72);
    row([s * .48, -.388, -.382], [s * .48, -.224, -.382], .68);
  }
  for (let i = 0; i < 13; i++) {
    const x = -.409 + .025 * i;
    row([x, -.36, .206], [x, -.248, .206], .61, 2.5);
  }
  rim(.164, .037, -.3, .21, .01, .66, .239);
  row([.105, -.3, .212], [.377, -.3, .212], .92, 2.3);
  dot([.403, -.34, .21], 1, 3.6);
  // Keycaps rise in rows above the sloped keyboard tray.
  for (let j = 0; j < 5; j++) {
    const z = .31 + j * .047, y = -.37 - .017 * j;
    for (let i = 0; i < 16; i++) {
      if (j === 4 && i >= 3 && i <= 8) continue;
      const x = -.43 + .047 * i + (i >= 13 ? .028 : 0);
      dot([x, y, z], j ? .96 : .75, 4.65);
    }
  }
  row([-.3, -.438, .498], [-.027, -.438, .498], 1, 4.1);
  for (const x of [-.468, .345]) row([x, -.382, .277], [x, -.47, .541], .84);
  row([-.468, -.47, .541], [.345, -.47, .541], .95);
  row([-.468, -.49, .541], [.345, -.49, .541], .52);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    dot([.449 + .059 * Math.cos(a), -.441, .42 + .091 * Math.sin(a)], .87, 2.8);
    if (i % 2 === 0) dot([.449 + .038 * Math.cos(a), -.405, .42 + .059 * Math.sin(a)], .76, 2.7);
  }
}

// A tiny curved faceplate. Render the code directly in UV space so the
// strokes stay sharp at any angle without uploading a canvas every frame.
export function terminalGlass(time: { value: number }, reveal: { value: number }, gather: { value: number }) {
  const geometry = new PlaneGeometry(.71, .444, 16, 10);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / .355, y = pos.getY(i) / .222;
    pos.setXYZ(i, x * (.355 - .012 * y * y), y * (.222 - .01 * x * x), .042 * (1 - x * x) * (1 - y * y));
  }
  const material = new ShaderMaterial({
    uniforms: { time, reveal, gather },
    transparent: true,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float time, reveal, gather;
      float hash(float n) { return fract(sin(n) * 4375.125); }
      // Five rows of three-bit strokes per glyph, read from top to bottom.
      const int glyphs[16] = int[16](
        0x7b6f, 0x2c97, 0x73e7, 0x73cf, 0x5bc9, 0x79cf, 0x79ef, 0x7249,
        0x7bef, 0x7bcf, 0x2ba9, 0x5f52, 0x4e94, 0x75d2, 0x5c92, 0x27d4
      );
      void main() {
        vec2 q = vUv * 2. - 1.;
        vec2 edge = max(abs(q) - vec2(.9, .84), 0.) * vec2(10., 6.25);
        float alpha = reveal * smoothstep(.72, .96, gather) * (1. - smoothstep(.86, 1., length(edge)));
        if (alpha < .01) discard;
        vec2 p = vec2(vUv.x, 1. - vUv.y) * vec2(23., 11.);
        float col = floor(p.x);
        float clock = time * (2. + 3. * hash(col + 6.)) + 18. * hash(col + 32.);
        float age = mod(clock - floor(p.y), 16.);
        float trail = exp(-.31 * age);
        float head = 1. - smoothstep(.35, 1.35, age);
        float seed = dot(floor(p), vec2(131., 7.)) + floor(clock * .58);
        int glyph = glyphs[int(hash(seed) * 16.)];
        vec2 cell = fract(p) * vec2(4., 6.);
        ivec2 bit = ivec2(cell);
        float ink = bit.x < 3 && bit.y < 5 ? float((glyph >> (14 - bit.y * 3 - bit.x)) & 1) : 0.;
        float resolution = 1. - smoothstep(.85, 2., fwidth(p.y) * 6.);
        ink = mix(.32, ink, resolution);
        vec3 phosphor = mix(vec3(.1, 1., .52), vec3(.84, 1., .92), head);
        vec3 color = vec3(.014,.048,.046) + phosphor * (ink * (.09 + 1.25 * trail) + .16 * trail);
        color *= .96 - .04 * cos(vUv.y * 414.);
        color += .12 * exp(-5. * dot(q + vec2(.59, -.65), q + vec2(.59, -.65)));
        gl_FragColor = vec4(color, alpha * .97);
      }
    `,
  });
  const screen = new Mesh(geometry, material);
  screen.position.set(0, glassY, glassZ);
  screen.userData.camExcludeCollision = true;
  screen.renderOrder = 2;
  return screen;
}
