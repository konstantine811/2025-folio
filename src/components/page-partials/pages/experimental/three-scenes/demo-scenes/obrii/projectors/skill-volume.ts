import {
  BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Points, ShaderMaterial, Uint8BufferAttribute,
} from "three";
import { arenaPoints, gateY, gateZ } from "./sky-arena";
import { mapPoints, mapTilt } from "./dream-map";
import { fieldPoints } from "./kernel-fields";
import { helixPoints } from "./ixlayer-helix";
import { codePoints } from "./code-sheet";
import { accentSRGB } from "../deck/palette";
import { terrainSamples } from "../tour/plot-cloud";
import type { ProjectionKind } from "../tour/portfolio-route";

export type Dot = (point: [number, number, number], light: number, size: number, role?: number) => void;
const gatherSeconds = 1.1;
const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

// Static bead centres, brightness, diameter (8 mm units) and assembly phase.
// Use one draw per projector, including the particles travelling up from the pad.
function plotGeometry(kind: ProjectionKind) {
  const data: number[] = [];
  const roles: number[] | undefined = kind === "city" || kind === "arena" || kind === "telemetry" ? [] : undefined;
  const dot: Dot = (p, light, size, role = 0) => {
    roles?.push(role);
    const seed = (data.length * .1030056648) % 1;
    data.push(...p, light, size, seed);
  };
  switch (kind) {
    case "frontend":
      codePoints(dot);
      break;
    case "dna":
      helixPoints(dot);
      break;
    case "telemetry":
      fieldPoints(dot);
      break;
    case "terrain": {
      for (const { x, z, h, shade } of terrainSamples()) {
        dot([x * .34, (h - .13) * .62, z * .56], shade, 3.3);
      }
      break;
    }
    case "city":
      mapPoints(dot);
      break;
    case "arena":
      arenaPoints(dot);
      break;
  }
  const interleaved = new InterleavedBuffer(new Float32Array(data), 6);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new InterleavedBufferAttribute(interleaved, 3, 0));
  geometry.setAttribute("signal", new InterleavedBufferAttribute(interleaved, 3, 3));
  if (roles) geometry.setAttribute("role", new Uint8BufferAttribute(roles, 1));
  return geometry;
}

export function skillVolume(kind: ProjectionKind, time: { value: number }, reveal = { value: 1 }, emitterY = 0) {
  const geometry = plotGeometry(kind);
  const pixels = { value: 1 };
  const gather = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { time, pixels, reveal, gather, emitterY: { value: emitterY }, accent: { value: accentSRGB } },
    defines: geometry.hasAttribute("role") || kind === "dna" ? { [kind.toUpperCase()]: 1 } : {},
    // Depth testing keeps rear rows from bleaching the silhouette in close-ups.
    transparent: true,
    vertexShader: /* glsl */ `
      uniform float time, pixels, reveal, gather, emitterY;
      uniform vec3 accent;
      attribute vec3 signal;
      #if defined(CITY) || defined(ARENA) || defined(TELEMETRY)
        attribute float role;
      #endif
      varying vec4 light;
      #ifdef CITY
        varying float pulse;
      #endif
      void main() {
        vec3 point = position;
        #ifdef ARENA
          if (role == 3.) {
            float a = time * 1.1;
            vec2 axis = vec2(0., ${gateZ});
            point.xz = axis + mat2(cos(a), sin(a), -sin(a), cos(a)) * (position.xz - axis);
            point.y += .024 * sin(time * 2.);
          }
        #endif
        vec4 v = modelViewMatrix * vec4(point, 1.);
        vec3 local = v.xyz - modelViewMatrix[3].xyz;
        float shade = signal.x;
        float size = signal.y;
        shade *= .86 + .21 * smoothstep(-.35, .18, local.z);
        float energy = 1.;
        float arc = 0.;
        if (gather < 1.) {
          // Lift the same beads out of the aperture and bring them to rest
          // on their exact samples. No extra halo cloud after assembly.
          float seed = signal.z;
          float level = clamp(.5 + dot(viewMatrix[1].xyz, local), 0., 1.);
          float delay = .2 * level + .14 * seed;
          float t = clamp((gather - delay) / .66, 0., 1.);
          float travel = t * t * (3. - 2. * t);
          arc = 4. * travel * (1. - travel);
          float stream = floor(fract(seed * 19.) * 3.);
          float angle = stream * 2.094395 + .56 * sin(seed * 173.18) + 2.8 * travel;
          float radius = .32 * (1. - travel) + (.24 + .24 * fract(seed * 7.)) * arc;
          vec3 offset = vec3(radius * cos(angle), arc * (.12 + .22 * fract(seed * 11.)), radius * sin(angle));
          vec3 source = modelViewMatrix[3].xyz + viewMatrix[1].xyz * (emitterY - modelMatrix[3].y);
          v.xyz = mix(source, v.xyz, travel) + mat3(viewMatrix) * offset;
          energy = smoothstep(0., .32, t);
        }
        float scan = 1. - smoothstep(0., .07, abs(position.y - fract(time * .18) * 1.6 + .8));
        vec3 tint = mix(vec3(.98, .99, 1.), accent, .48 * scan + .42 * arc);
        #ifdef DNA
          // Let the near ribbon cast the far one into shadow at crossings.
          shade *= .46 + .57 * smoothstep(-.2, .15, local.z);
        #endif
        #ifdef CITY
          pulse = -1.;
          if (role > 0. && gather > .88) {
            pulse = fract(time * .53 + position.x * .7 - position.z * .4);
            size = mix(size, role == 1. ? 18. : 12., smoothstep(.88, 1., gather));
          }
        #endif
        #ifdef TELEMETRY
          if (role > 0.) {
            float age = fract(time * .27 - role / 256. + .5) - .5;
            float head = 1. - smoothstep(0., .04, abs(age));
            float trail = smoothstep(-.04, 0., age) * exp(-8. * max(0., age));
            tint = mix(accent, vec3(.8, .96, 1.), max(head, trail));
            size += 1.2 * trail + 4. * head;
          }
        #endif
        #ifdef ARENA
          if (role == 1.) {
            shade = .65 + .35 * cos(position.z * 20. + time * 3.);
          } else if (role == 2.) {
            float a = atan(position.y - ${gateY}, position.x);
            tint = mix(accent, vec3(.8, .96, 1.), .5 + .5 * sin(2. * a - time * 2.));
          } else if (role == 3.) {
            tint = mix(vec3(.52, .76, 1.), vec3(1.), signal.x * .6);
          }
        #endif
        // Compensate for the lost highlight on the few-pixel beads in tour view.
        float diameter = size * projectionMatrix[1][1] * pixels / -v.z;
        float farView = 1. - smoothstep(2., 5., diameter);
        light = vec4(tint * min(1.12, shade * (1. + .23 * farView) + .24 * scan + .48 * arc), energy * reveal);
        gl_PointSize = clamp(diameter + .23 * farView, 1.25, 96.);
        gl_Position = projectionMatrix * v;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 light;
      #ifdef CITY
        varying float pulse;
      #endif
      void main() {
        // The same off-centre highlight and dark edge as the WebGPU card beads.
        vec2 uv = (gl_PointCoord - .5) * vec2(2., -2.);
        float d = length(uv);
        #ifdef CITY
          if (pulse >= 0.) {
            float aa = clamp(.5 * fwidth(d), .02, .28);
            float ring = abs(d - mix(.33, .92, pulse));
            float wave = (1. - pulse) * (1. - smoothstep(.055, .055 + aa, ring));
            float core = 1. - smoothstep(.26 - aa, .26 + aa, d);
            float alpha = light.a * min(1., core + wave + .4 * exp(-7. * d * d));
            if (alpha < .025) discard;
            gl_FragColor = vec4(mix(vec3(1., .42, .16), vec3(1., .81, .43), core), alpha);
            return;
          }
        #endif
        float aa = clamp(.5 * fwidth(d), .015, .42);
        float alpha = light.a * (1. - smoothstep(.92 - aa, .92 + aa, d));
        if (alpha < .025) discard;
        float t = length(uv - vec2(-.25, .333) * (1. - d));
        float shade = max(.12, 1.3 - .88 * t - .42 * t * t);
        gl_FragColor = vec4(light.rgb * shade, alpha);
      }
    `,
  });
  const beads = new Points(geometry, material);
  beads.userData.camExcludeCollision = true;
  beads.renderOrder = 2;
  return {
    beads, pixels, gather,
    orient() {
      const t = time.value;
      const rotation = beads.rotation;
      switch (kind) {
        case "frontend": rotation.set(.21, -.33 + .17 * Math.sin(t * .45), -.075); break;
        case "dna": rotation.set(.08, .28 + t * .32, -1.09, "ZXY"); break;
        case "telemetry": rotation.set(.74, -.46 + .16 * Math.sin(t * .37), 0); break;
        case "terrain": rotation.set(.46, -.35 + .27 * Math.sin(t * .32), 0); break;
        case "city": rotation.set(mapTilt, -.04 + .1 * Math.sin(t * .33), 0); break;
        case "arena": rotation.set(.275, -.29 + .15 * Math.sin(t * .36), 0); break;
      }
    },
    updateGather(visible: boolean, dt: number) {
      if (!visible) gather.value = 0;
      else if (reducedMotion?.matches) gather.value = 1;
      else gather.value = Math.min(1, gather.value + Math.min(dt, .08) / gatherSeconds);
      return gather.value;
    },
    dispose() {
      material.dispose();
      geometry.dispose();
    },
  };
}
