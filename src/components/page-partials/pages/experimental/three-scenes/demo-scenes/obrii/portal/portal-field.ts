import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, MathUtils, Points, ShaderMaterial,
  SRGBColorSpace, TextureLoader, type Texture,
} from "three";
import noise from "../../../particle-morphing/shaders/simplexNoise3d.glsl?raw";
import { portal } from "../deck/deck-layout";
import { accentLinear } from "../deck/palette";

// The surface uses the ship's atlas UVs. Work in metres on its own XY disc,
// viewed from -Z, so a landmark on the left stays on the left in the ring.
const fragmentShader = /* glsl */ `
  uniform sampler2D landscape, previous;
  uniform float clock, energy, opening, aspect, lastAspect, blend, crossing, dive;
  uniform vec3 accent;
  varying vec2 local;
  varying vec4 screen;

  ${noise}

  vec3 picture(sampler2D image, vec2 p, float ratio) {
    vec2 cover = min(vec2(1.), vec2(1. / ratio, ratio));
    vec2 disc = vec2(-p.x, p.y) * cover;
    // Open out into the landscape as the camera passes through the ring.
    vec2 frame = screen.xy / screen.z * min(vec2(1.), vec2(screen.w / ratio, ratio / screen.w));
    return texture2D(image, .5 + .465 * mix(disc, frame, dive * dive)).rgb;
  }

  vec3 iris(float r, float angle) {
    float blade = fract(1.90986 * angle + .42 * r);
    vec3 metal = mix(vec3(.004,.006,.007), vec3(.031,.036,.039), blade);
    metal *= smoothstep(.004,.018,abs(blade - .5)) * (.77 + .23 * cos(64. * r));
    float rim = exp(-abs(.92 - r) * 180.) + exp(-abs(.21 - r) * 190.);
    return metal + accent * (.16 + energy) * rim;
  }

  void main() {
    float r = length(local);
    float a = atan(local.y, local.x + .00001);
    vec3 color = iris(r, a);
    if (energy > .001) {
      // Advect a second layer of noise through the first. Varying the
      // radius before thresholding splits the moving edge into filaments.
      float t = clock * .28;
      vec2 tangent = vec2(-local.y, local.x);
      vec2 field = local + tangent * (.27 * r * r - crossing * .41);
      float wave = snoise(vec3(field * 2.35, t));
      float curl = snoise(vec3(field * 4.8 + .84 * wave, t * 1.63 + 6.));
      float dust = snoise(vec3(field * 12. + 1.23 * curl, -t * 2.1));
      float edge = smoothstep(.22, .97, r);
      float pressure = .13 * wave + .091 * curl + .032 * dust;
      float boundary = r + pressure * edge;
      float fold = boundary - .875;
      float thread = exp(-abs(fold) * 49.) + .66 * exp(-abs(fold + .05 + .025 * dust) * 112.);
      float rim = exp(-abs(r - .968 + pressure * .19) * 56.);
      float wisps = pow(.5 + .5 * sin(59. * boundary + 2. * curl - 9. * t), 6.);
      float glow = exp(-abs(fold) * 9.);
      float current = .5 + .5 * sin(a * 4. - 6. * t + 3. * wave);
      vec3 cold = mix(accent, vec3(.36,.85,.95), .64);
      vec3 filament = mix(cold, vec3(1.,.81,.56), .72 * current * current);
      vec3 core = vec3(.009,.018,.029) + cold * (.08 + .15 * wave * wave);
      if (opening > .001) {
        // Leave the centre quiet. Only the outer lens and the front of
        // the travelling wave bend the photo appreciably.
        vec2 p = local * (1. - .075 * r*r - .11 * crossing);
        p += (.004 + edge * edge * .075) * (tangent * wave + local * curl);
        vec3 view = picture(landscape, p, aspect);
        if (blend < .999) {
          float wipe = smoothstep(-.10,.10, blend * 1.32 - .14 - r - pressure * .54);
          view = mix(picture(previous, p, lastAspect), view, wipe);
          view += .26 * cold * wipe * (1. - wipe);
        }
        view *= mix(vec3(1.), vec3(.12,.19,.25), .89 * crossing);
        float border = r + pressure * .58 - opening * 1.32 + .10;
        core = mix(core, view, (1. - smoothstep(-.09,.035,border)) * (1. - .86 * smoothstep(.53,1.,boundary)));
        core += filament * 1.42 * exp(-42. * abs(border));
      }
      float light = .46 * glow + .36 * glow * wisps + 1.4 * thread + 1.62 * rim;
      light += .23 * edge * edge + .07 * smoothstep(.24,.98,r) * wisps;
      core += filament * light * (.64 + .49 * current - .26 * crossing);
      core += vec3(.86,.96,1.) * (thread * thread * .52 + .16 * glow * crossing);
      color = mix(color, core, smoothstep(0.,1.,energy));
    }
    gl_FragColor = vec4(color,1.);
    #include <colorspace_fragment>
  }
`;

export function portalField() {
  const u = {
    clock: { value: 0 }, energy: { value: 0 }, crossing: { value: 0 }, dive: { value: 0 }, opening: { value: 0 },
    aspect: { value: 1 }, lastAspect: { value: 1 }, blend: { value: 1 }, accent: { value: accentLinear },
    landscape: { value: null as Texture | null }, previous: { value: null as Texture | null },
  };
  const material = new ShaderMaterial({
    name: "Обрій · перехід", side: DoubleSide, uniforms: u, fragmentShader,
    vertexShader: /* glsl */ `
      varying vec2 local;
      varying vec4 screen;
      void main() {
        local = position.xy / 2.119;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        screen = vec4(gl_Position.xyw, projectionMatrix[1][1] / projectionMatrix[0][0]);
      }
    `,
  });

  // One tiny, depth-tested draw around the lip. No bloom or render target.
  const geometry = new BufferGeometry();
  const seeds = new Float32Array(185 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute("position", new BufferAttribute(seeds, 3));
  const sparks = new Points(geometry, new ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float clock, energy, crossing;
      varying float glow;
      void main() {
        float age = fract(clock * (.20 + .31 * position.z) + position.y);
        float a = 6.28318 * position.x + age * (.6 + position.z);
        float radius = 2.04 - age * (.38 + .69 * position.z + crossing * .78);
        vec3 p = vec3(vec2(cos(a), sin(a)) * radius, -(.06 + sin(age * 3.14159) * position.z * .84));
        vec4 eye = modelViewMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * eye;
        glow = energy * sin(age * 3.14159) * (.52 + position.z);
        gl_PointSize = clamp((10. + 33. * position.z) / -eye.z, 1., 16.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float glow;
      void main() {
        vec2 d = gl_PointCoord - .5;
        float r = dot(d,d);
        gl_FragColor = vec4(.77,.92,1.,glow * (exp(-58.*r) + .18 * exp(-14.*r)));
      }
    `,
  }));
  sparks.position.fromArray(portal);
  sparks.name = "Обрій · іскри кільця";
  sparks.visible = false;
  sparks.frustumCulled = false;
  const loader = new TextureLoader();
  const images = new Map<string, Texture>();

  function update(dt: number, image: string | undefined, crossing: number, dive: number) {
    if (image && !images.has(image)) {
      const texture = loader.load(image);
      texture.colorSpace = SRGBColorSpace;
      images.set(image, texture);
    }
    const next = image ? images.get(image) : undefined;
    u.clock.value += dt;
    u.energy.value = MathUtils.clamp(u.energy.value + (image ? 1 : -1) * dt * 1.85, 0, 1);
    u.crossing.value = crossing;
    u.dive.value = dive;
    sparks.visible = u.energy.value > .001;
    if (next?.image && next !== u.landscape.value) {
      u.previous.value = u.landscape.value;
      u.lastAspect.value = u.aspect.value;
      u.blend.value = u.landscape.value && u.opening.value ? 0 : 1;
      u.landscape.value = next;
      u.aspect.value = next.image.width / next.image.height;
    }
    u.blend.value = Math.min(1, u.blend.value + dt * 2.25);
    u.opening.value = MathUtils.clamp(u.opening.value + dt * (next?.image ? 1.4 : -2.7), 0, 1);
    if (u.blend.value === 1) u.previous.value = null;
  }
  function dispose() {
    images.forEach(t => t.dispose());
    images.clear();
    geometry.dispose();
    sparks.material.dispose();
    material.dispose();
  }
  return { material, sparks, update, dispose, energy: u.energy };
}
