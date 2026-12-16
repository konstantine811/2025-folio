import { BufferAttribute, BufferGeometry, Points, Raycaster, ShaderMaterial, Vector3, type Object3D } from "three";
import { isMobileDevice } from "@/utils/device-capabilities";

const up = new Vector3(0, 1, 0);

// The hall's ceiling panels are baked into the deck mesh. Their layout matches
// deck-light.ts: side strips every 5.6 m at |x| 4.3, centre panels every 11.2 m.
export function hallLamps(deck: Object3D, ray: Raycaster) {
  const lamps: Vector3[] = [];
  deck.updateMatrixWorld(true);
  const hit = (x: number, z: number) => {
    ray.set(new Vector3(x, 1.6, z), up);
    ray.far = 3.2;
    const [first] = ray.intersectObject(deck, true);
    if (first && first.point.y > 2.6) lamps.push(new Vector3(x, first.point.y - .28, z));
  };
  for (let z = -1.4; z > -46; z -= 5.6) for (const x of [-4.3, 4.3]) hit(x, z);
  for (let z = -2.8; z > -46; z -= 11.2) hit(0, z);
  return lamps;
}

// Moths and midges circling every lamp. One draw call; each insect follows
// a few incommensurate sines around its lamp and now and then dives at it.
// Not glowing: dull grey-brown bodies, lit only from the lamp above, with a
// pale blur of wings on each beat. Dark enough to read against the diffuser,
// lit enough to read against the dark ceiling.
export function insects(lamps: Vector3[]) {
  const centres: number[] = [], seeds: number[] = [];
  for (const lamp of lamps) {
    // The pilot's own cabin (port side, by the hatch) keeps only a couple of tiny midges.
    const berth = lamp.x < -2.25 && lamp.z > 0 && lamp.z < 5.2;
    const swarm = berth ? 2 : (isMobileDevice ? 4 : 7) + Math.floor(Math.random() * 6);
    for (let i = 0; i < swarm; i++) {
      centres.push(lamp.x, lamp.y - .12, lamp.z);
      seeds.push(Math.random(), Math.random(), Math.random(), berth ? 2 : Math.random() < .25 ? 1 : 0);
    }
  }
  const count = seeds.length / 4;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("lamp", new BufferAttribute(new Float32Array(centres), 3));
  geometry.setAttribute("seed", new BufferAttribute(new Float32Array(seeds), 4));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 }, pixels: { value: 1000 } },
    vertexShader: /* glsl */ `
      attribute vec3 lamp;
      attribute vec4 seed;
      uniform float time;
      uniform float pixels;
      varying float vAlpha;
      varying float vMoth;
      varying float vBeat;
      void main() {
        // seed.w: 0 midge, 1 moth, 2 a tiny midge.
        float a = seed.x * 6.283, b = seed.y * 6.283, moth = float(seed.w == 1.), tiny = float(seed.w > 1.5);
        float t = time * mix(1., .55, moth) + seed.z * 50.;
        float radius = mix(.14, .5, seed.y) * mix(1., 1.5, moth);
        vec3 orbit = vec3(
          sin(t * 1.7 + a) + .45 * sin(t * 4.3 + b) + .2 * sin(t * 11.1),
          .5 * sin(t * 2.3 + b) + .3 * sin(t * 6.7 + a),
          cos(t * 1.3 + b) + .45 * cos(t * 3.7 + a) + .2 * cos(t * 9.3));
        // A short dive at the diffuser every few seconds.
        float dive = pow(max(0., sin(t * .9 + a * 3.)), 12.);
        vec3 p = lamp + orbit * radius * (1. - .75 * dive) + vec3(0., -.18 - .1 * seed.z + .16 * dive, 0.);
        vec4 view = modelViewMatrix * vec4(p, 1.);
        float depth = -view.z;
        float near = length(p - lamp) / (radius * 1.8);
        // Fade in past the lens and out with distance; a speck, not a light.
        vAlpha = smoothstep(.3, 1., depth) * (1. - smoothstep(16., 26., depth)) * mix(1., .8, tiny);
        vMoth = moth;
        // Wing beat: the silhouette widens and thins (moths slower than midges).
        vBeat = .5 + .5 * sin(time * mix(70., 22., moth) + seed.z * 9.);
        gl_PointSize = clamp(mix(.026, .045, moth) * mix(1., .6, tiny) * pixels / max(depth, .01), mix(4.5, 3., tiny), 16.);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vMoth;
      varying float vBeat;
      void main() {
        vec2 q = gl_PointCoord - .5;
        // A small dark body with a pale blur of wings either side of it.
        float body = smoothstep(.26, .12, length(q * vec2(1.5, 1.)));
        float wings = smoothstep(.5, .18, length(q * vec2(1., mix(2.4, 1.5, vBeat))));
        // the top edge catches the lamp above
        float lit = .75 + .5 * smoothstep(.2, -.2, q.y);
        vec3 bodyColor = mix(vec3(.13, .12, .11), vec3(.3, .26, .22), vMoth) * lit;
        vec3 wingColor = mix(vec3(.5, .5, .52), vec3(.62, .57, .5), vMoth) * lit;
        float wingAlpha = wings * mix(.55, .7, vMoth) * (.55 + .45 * vBeat);
        float alpha = max(body, wingAlpha) * vAlpha;
        if (alpha < .01) discard;
        gl_FragColor = vec4(mix(wingColor, bodyColor, body), alpha);
      }
    `,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.name = "Комахи біля світла";
  points.userData.camExcludeCollision = true;
  return { points, material };
}
