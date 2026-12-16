import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DstColorFactor, Mesh, PlaneGeometry, Points,
  ShaderMaterial, SrcColorFactor, Vector3, type PerspectiveCamera,
} from "three";
import { isMobileDevice } from "@/utils/device-capabilities";

const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

// Dust lives in a box that travels with the view and wraps, so the count is
// constant wherever the pilot or the scroll camera is. The box sits ahead of
// the camera because the tour camera trails the pilot by ten metres.
const HALF = 11, AHEAD = 10, FLOOR = .08, CEILING = 2.3;

function dust(count: number) {
  const geometry = new BufferGeometry();
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seed[4*i] = Math.random() * 2 * HALF;
    // Heavier near the deck: dust settles, insects keep to the lamps above.
    seed[4*i+1] = FLOOR + Math.random() ** 1.8 * (CEILING - FLOOR);
    seed[4*i+2] = Math.random() * 2 * HALF;
    seed[4*i+3] = Math.random();
  }
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("seed", new BufferAttribute(seed, 4));
  geometry.boundingSphere = null;
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: {
      time: { value: 0 }, centre: { value: new Vector3() }, pixels: { value: 1000 },
    },
    vertexShader: /* glsl */ `
      uniform float time;
      uniform vec3 centre;
      uniform float pixels;
      attribute vec4 seed;
      varying float vAlpha;
      void main() {
        float r = seed.w;
        // Slow eddies from the vents plus a faint common drift along the ship.
        vec3 p = seed.xyz + vec3(
          .22 * sin(time * (.11 + .07 * r) + r * 40.) + .035 * time,
          .07 * sin(time * (.09 + .05 * r) + r * 71.) - .004 * time,
          .22 * cos(time * (.08 + .06 * r) + r * 23.));
        vec3 box = vec3(${(2 * HALF).toFixed(1)}, ${(CEILING - FLOOR).toFixed(2)}, ${(2 * HALF).toFixed(1)});
        vec3 origin = vec3(centre.x - ${HALF.toFixed(1)}, ${FLOOR.toFixed(2)}, centre.z - ${HALF.toFixed(1)});
        p = origin + mod(p - origin, box);
        vec4 view = modelViewMatrix * vec4(p, 1.);
        float depth = -view.z;
        // Fade at the wrap edges, very close to the lens and far down the hall.
        vec3 edge = abs(p - vec3(centre.x, (${FLOOR.toFixed(2)} + ${CEILING.toFixed(2)}) * .5, centre.z)) / (box * .5);
        float wrap = 1. - smoothstep(.75, 1., max(edge.x, max(edge.y, edge.z)));
        float twinkle = .75 + .25 * sin(time * (.4 + .5 * r) + r * 90.);
        vAlpha = wrap * twinkle * smoothstep(.35, 1.4, depth) * (1. - smoothstep(16., 24., depth));
        gl_PointSize = clamp((.0035 + .004 * r) * pixels / max(depth, .01), 1., 4.5);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - .5);
        float soft = smoothstep(.5, 0., d);
        gl_FragColor = vec4(vec3(.62, .64, .63) * soft * vAlpha * .42, 1.);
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
  const motes = useMemo(() => dust(isMobileDevice ? 1200 : 3000), []);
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
    // A new grain pattern per frame; a frozen one while motion is reduced.
    if (!still) film.material.uniforms.seed.value = (clock.elapsedTime * 37.1) % 97;
  });
  return <>
    <primitive object={motes.points} />
    <primitive object={film.quad} />
  </>;
}
