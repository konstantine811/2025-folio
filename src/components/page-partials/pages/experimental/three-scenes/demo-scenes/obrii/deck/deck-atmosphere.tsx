import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DstColorFactor, Mesh, PlaneGeometry, Points,
  ShaderMaterial, SrcColorFactor, Vector2, Vector3, type PerspectiveCamera,
} from "three";
import { isMobileDevice } from "@/utils/device-capabilities";
import { roomSpots } from "./deck-light";
import { torchBeam } from "./equipment";
import { shipPulse } from "../ship/ship-life";

const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

// Dust lives in a box that travels with the view and wraps, so the count is
// constant wherever the pilot or the scroll camera is. The box sits ahead of
// the camera because the tour camera trails the pilot by ten metres.
const HALF = 11, AHEAD = 10, FLOOR = .05, CEILING = 2.8;

const glsl = (v: number) => v.toFixed(4);
const spots = roomSpots.map(({ source, axis, outer, inner, watts }) => ({ source, axis, cone: new Vector2(outer, inner), watts: new Vector3(...watts) }));

// Dust is seen only by the light it scatters: each mote samples the same light
// model the deck was baked with (deck-light.ts), so it shows in the lamp pools
// and the window shafts and vanishes in the dark corners and the passage.
function dust(count: number) {
  const geometry = new BufferGeometry();
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seed[4*i] = Math.random() * 2 * HALF;
    // A little heavier near the deck, where it settles.
    seed[4*i+1] = FLOOR + Math.random() ** 1.4 * (CEILING - FLOOR);
    seed[4*i+2] = Math.random() * 2 * HALF;
    seed[4*i+3] = Math.random();
  }
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("seed", new BufferAttribute(seed, 4));
  geometry.boundingSphere = null;
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: {
      time: { value: 0 }, centre: { value: new Vector3() }, pixels: { value: 1000 }, power: { value: 1 },
      tint: { value: new Vector3(1, 1, 1) },
      // The pilot's flashlight (pilot.tsx): lens + intensity, direction + cos(cone).
      torchPos: { value: torchBeam.position }, torchDir: { value: torchBeam.direction },
      spotSource: { value: spots.map(s => s.source) }, spotAxis: { value: spots.map(s => s.axis) },
      spotCone: { value: spots.map(s => s.cone) }, spotWatts: { value: spots.map(s => s.watts) },
    },
    vertexShader: /* glsl */ `
      #define SPOTS ${spots.length}
      uniform float time;
      uniform vec3 centre;
      uniform float pixels;
      uniform float power;
      uniform vec3 tint;
      uniform vec4 torchPos;
      uniform vec4 torchDir;
      uniform vec3 spotSource[SPOTS];
      uniform vec3 spotAxis[SPOTS];
      uniform vec2 spotCone[SPOTS];
      uniform vec3 spotWatts[SPOTS];
      attribute vec4 seed;
      varying vec3 vColor;
      varying float vSoft;
      varying float vSeed;
      const float TAU = 6.2831853;
      float bell(float v) { return exp(-v * v); }

      // deck-light.ts deckLight(), without the visibility rays.
      vec3 deckLight(vec3 p) {
        float x = p.x, y = p.y, z = p.z, a = abs(x);
        if (z < 0.) {
          float glass = smoothstep(15.4, 19., -z);
          float bow = smoothstep(41., 50., -z);
          float rib = cos((z + .39 * (7.5 - a) - .19 * y) * (TAU / 5.6));
          float sky = glass * (.12 + .64 * smoothstep(.5, 7.6, a)) * (1. - .87 * smoothstep(.44, .94, rib));
          float rim = bow * (.4 + .96 * bell(x / 3.7)) + sky * (1. - bow);
          float strips = bell((a - 4.3) / 1.55) * (.4 + .52 * cos((z + 1.4) * (TAU / 5.6)));
          float middle = bell(x / 2.7) * (.29 + .21 * cos((z + 2.8) * (TAU / 11.2)));
          float gate = .72 * bell((a - 2.) / 2.8) * bell(z / 2.7);
          float wash = .36 + middle + gate + .26 * strips;
          // Right under the ceiling panels the air itself glows.
          float panels = (bell((a - 4.3) / .7) * pow(max(0., cos((z + 1.4) * (TAU / 5.6))), 6.)
            + bell(x / .9) * pow(max(0., cos((z + 2.8) * (TAU / 11.2))), 10.)) * smoothstep(1.6, 2.6, y);
          // The fixtures shine down: the air up by the dark ceiling stays unlit.
          float under = 1. - .8 * smoothstep(2., 2.75, y);
          return vec3(wash + .62 * rim + .69 * strips, wash + .91 * rim + .48 * strips, wash + 1.08 * rim + .26 * strips) * under
            + 1.4 * panels;
        }
        // The service passage has no fixtures: dust there stays unseen.
        if (z < 12.57 && (a < 2.35 || z > 10.45)) return vec3(.02);
        vec3 light = vec3(.05);
        for (int i = 0; i < SPOTS; i++) {
          vec3 d = spotSource[i] - p;
          float len = length(d);
          float beam = -dot(spotAxis[i], d) / max(len, .001);
          light += spotWatts[i] * smoothstep(spotCone[i].x, spotCone[i].y, beam) / (.48 + len * len);
        }
        return light;
      }

      void main() {
        float r = seed.w;
        // Slow eddies from the vents, a drift along the ship, a faint settling,
        // and a fine jitter on top: dust never moves in clean curves.
        vec3 p = seed.xyz + vec3(
          .24 * sin(time * (.11 + .07 * r) + r * 40.) + .05 * sin(time * (.7 + .4 * r) + r * 13.) + .03 * time,
          .08 * sin(time * (.09 + .05 * r) + r * 71.) + .025 * sin(time * (.9 + .5 * r) + r * 5.) - .006 * time,
          .24 * cos(time * (.08 + .06 * r) + r * 23.) + .05 * cos(time * (.6 + .5 * r) + r * 31.));
        vec3 box = vec3(${glsl(2 * HALF)}, ${glsl(CEILING - FLOOR)}, ${glsl(2 * HALF)});
        vec3 origin = vec3(centre.x - ${glsl(HALF)}, ${glsl(FLOOR)}, centre.z - ${glsl(HALF)});
        p = origin + mod(p - origin, box);
        vec4 view = modelViewMatrix * vec4(p, 1.);
        float depth = -view.z;
        vec3 edge = abs(p - vec3(centre.x, ${glsl((FLOOR + CEILING) / 2)}, centre.z)) / (box * .5);
        float wrap = 1. - smoothstep(.75, 1., max(edge.x, max(edge.y, edge.z)));

        // Lint and skin flakes scatter a little warm, unlike the cold starfield outside.
        vec3 light = deckLight(p) * power * tint * vec3(1., .95, .88);
        // In the flashlight's cone the motes light up, most strongly near the lens.
        if (torchPos.w > 0.) {
          vec3 toMote = p - torchPos.xyz;
          float reach = length(toMote);
          float cone = smoothstep(torchDir.w, mix(torchDir.w, 1., .35), dot(toMote / max(reach, .001), torchDir.xyz));
          light += vec3(1., .93, .8) * torchPos.w * 2.2 * cone / (.35 + .18 * reach * reach) * smoothstep(.15, .5, reach);
        }
        float lum = dot(light, vec3(.3, .5, .2));
        // Dim air shows almost nothing; a lamp pool or a shaft lights it up.
        float scatter = .14 + 1.2 * smoothstep(.4, 1.5, lum);
        // A few flat flakes turn and catch the light for a moment.
        float glint = r > .86 ? pow(max(0., sin(time * (.8 + 2.6 * r) + r * 310.)), 30.) * 3.5 : 0.;
        // Near the lens only a little softer, never a big disc; the closest fade out.
        float size = (.0025 + .0035 * r) * pixels / max(depth, .01);
        float blur = smoothstep(1.4, .5, depth);
        float px = clamp(size * (1. + .6 * blur), 1., 5.);
        float spread = size / px;
        vColor = light * (scatter + glint) * wrap * (1. - smoothstep(14., 22., depth)) * smoothstep(.35, .9, depth)
          * mix(.55, 1., fract(r * 7.13)) * max(spread * spread, .05) * 1.3;
        vSoft = blur;
        vSeed = r;
        gl_PointSize = px;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vSoft;
      varying float vSeed;
      void main() {
        vec2 q = (gl_PointCoord - .5) * 2.;
        // A ragged flake, its own outline per mote (fibres and skin flakes, not beads).
        float angle = atan(q.y, q.x);
        float outline = .62 + .16 * sin(angle * 3. + vSeed * 41.) + .1 * sin(angle * 5. + vSeed * 17.)
          + .06 * sin(angle * 9. + vSeed * 73.);
        float d = length(q) / outline;
        float shape = smoothstep(1., mix(.25, .55, vSoft), d) * mix(1., .7, vSoft);
        if (shape < .01) discard;
        gl_FragColor = vec4(vColor * shape, 1.);
      }
    `,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.name = "Пил у відсіках";
  points.userData.camExcludeCollision = true;
  return { points, material };
}

// Film grain like the sci-fi demo's Noise(SOFT_LIGHT), without a composer
// pass: a full-screen quad drawn last with dst * (2 * src) blending, so each
// pixel is scaled by 1 ± n and dark areas stay dark.
function grain() {
  const material = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    blending: CustomBlending, blendSrc: DstColorFactor, blendDst: SrcColorFactor,
    uniforms: { seed: { value: 0 }, amount: { value: .085 } },
    vertexShader: /* glsl */ `
      void main() { gl_Position = vec4(position.xy, 0., 1.); }
    `,
    fragmentShader: /* glsl */ `
      uniform float seed;
      uniform float amount;
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * .1031 + seed);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      void main() {
        float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 17.) - 1.;
        gl_FragColor = vec4(vec3(.5 + amount * n), 1.);
      }
    `,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  quad.renderOrder = 10000;
  quad.name = "Плівкове зерно";
  quad.userData.camExcludeCollision = true;
  return { quad, material };
}

export function DeckAtmosphere() {
  const motes = useMemo(() => dust(isMobileDevice ? 5000 : 12000), []);
  const film = useMemo(grain, []);
  const forward = useMemo(() => new Vector3(), []);
  useEffect(() => () => {
    motes.points.geometry.dispose();
    motes.material.dispose();
    film.quad.geometry.dispose();
    film.material.dispose();
  }, [motes, film]);
  useFrame(({ camera, clock, size, viewport }) => {
    const { uniforms } = motes.material;
    const still = reduced?.matches;
    uniforms.time.value = still ? 0 : clock.elapsedTime;
    camera.getWorldDirection(forward);
    uniforms.centre.value.copy(camera.position).addScaledVector(forward, AHEAD);
    const fov = (camera as PerspectiveCamera).fov ?? 30;
    uniforms.pixels.value = size.height * viewport.dpr / (2 * Math.tan(fov * Math.PI / 360));
    // The deck's power and alarm red, as the bake is scaled (ship-power.tsx).
    uniforms.power.value = shipPulse.power + 1.1 * shipPulse.red;
    uniforms.tint.value.set(1, 1 - .84 * shipPulse.red, 1 - .88 * shipPulse.red);
    // A new grain pattern per frame; a frozen one while motion is reduced.
    if (!still) film.material.uniforms.seed.value = (clock.elapsedTime * 37.1) % 97;
  });
  return <>
    <primitive object={motes.points} />
    <primitive object={film.quad} />
  </>;
}
