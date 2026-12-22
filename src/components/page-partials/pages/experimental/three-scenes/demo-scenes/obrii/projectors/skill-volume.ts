import {
  BufferGeometry, Group, InterleavedBuffer, InterleavedBufferAttribute, Points, ShaderMaterial, Uint8BufferAttribute,
} from "three";
import { arenaPoints } from "./sky-arena";
import { cityPoints } from "./dream-city";
import { farmPoints } from "./kernel-farm";
import { helixPoints } from "./ixlayer-helix";
import { terminalGlass, terminalPoints } from "./retro-terminal";
import { accentSRGB } from "../deck/palette";
import { terrainSamples } from "../tour/plot-cloud";
import type { ProjectionKind } from "../tour/portfolio-route";

type Position = [number, number, number];
const gatherSeconds = 1.1;
const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

// Static bead centres, brightness, diameter (8 mm units) and assembly phase.
// Use one draw per projector, including the particles travelling up from the pad.
function plotGeometry(kind: ProjectionKind) {
  const data: number[] = [];
  const roles: number[] | undefined = kind === "city" || kind === "arena" || kind === "dna" ? [] : undefined;
  function dot(p: Position, light = .8, size = 2.7, role = 0) {
    roles?.push(role);
    const seed = (data.length * .1030056648) % 1;
    data.push(...p, light, size, seed);
  }
  function row(a: Position, b: Position, light: number, size = 2.7) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const n = Math.ceil(Math.hypot(dx, dy, dz) / (.008 * size));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      dot([a[0] + dx * t, a[1] + dy * t, a[2] + dz * t], light, size);
    }
  }
  switch (kind) {
    case "frontend":
      terminalPoints(dot, row);
      break;
    case "dna":
      helixPoints(dot);
      break;
    case "telemetry":
      farmPoints(dot, row);
      break;
    case "terrain": {
      for (const { x, z, h, shade } of terrainSamples()) {
        dot([x * .34, (h - .13) * .62, z * .56], shade, 3.3);
      }
      break;
    }
    case "city":
      cityPoints(dot, row);
      break;
    case "arena":
      arenaPoints(dot, row);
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
  const group = new Group();
  const pixels = { value: 1 };
  const gather = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { time, pixels, reveal, gather, emitterY: { value: emitterY }, accent: { value: accentSRGB } },
    defines: kind === "city" ? { CITY: 1 } : kind === "arena" ? { ARENA: 1 } : kind === "dna" ? { DNA: 1 } : {},
    // Depth testing keeps rear rows from bleaching the silhouette in close-ups.
    transparent: true,
    vertexShader: /* glsl */ `
      uniform float time, pixels, reveal, gather, emitterY;
      uniform vec3 accent;
      attribute vec3 signal;
      #if defined(CITY) || defined(ARENA) || defined(DNA)
        attribute float role;
      #endif
      varying vec4 light;
      #ifdef DNA
        varying float halo;
      #endif
      #ifdef ARENA
        varying float emissive;
      #endif
      #ifdef CITY
        varying float marker;
      #endif
      void main() {
        vec3 point = position;
        #ifdef DNA
          if (role == 2.) {
            float drift = time * 1.6 + position.y * 21.;
            point.xz *= 1. + .066 * sin(drift);
            point.y += .012 * cos(drift + position.z * 11.);
          }
        #endif
        #ifdef CITY
          marker = 0.;
          if (role == 1.) {
            marker = smoothstep(.86, 1., gather);
            point.y += .008 * sin(time * 2. + position.x * 9.);
          } else if (role == 2.) {
            point.x = fract(point.x + .5 + sign(point.z) * time * .15) - .5;
          } else if (role == 3.) {
            point.z = mod(point.z + .47 - sign(point.x) * time * .12, .94) - .47;
          }
        #endif
        #ifdef ARENA
          emissive = role > 0. ? smoothstep(.82, 1., gather) : 0.;
          float life = 0.;
          if (role == 1. || role == 2.) {
            float seed = signal.z;
            float speed = role == 1. ? 1.46 : .84;
            life = fract(time * speed * (.78 + .42 * seed) + seed * 19.);
            float a = seed * 171. + 2. * life;
            float spread = role == 1. ? .042 * (1. - life) : .055;
            point.xz += vec2(cos(a), sin(a)) * spread;
            point.x += life * .018 * sin(7. * time + position.x * 10. + life * 4.);
            point.y += life * (role == 1. ? .112 : .205);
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
          // Illuminate the rotating cross-section independently of the
          // tilted axis. Keep the back strand in shadow at each crossing.
          vec3 radial = mat3(modelViewMatrix) * vec3(position.x, 0., position.z);
          float front = smoothstep(-.18, .14, radial.z);
          float rim = smoothstep(.116, .19, radial.x + .026 * sin(position.y * 14. - time));
          vec3 ice = mix(vec3(.28, .56, 1.), vec3(.76, .91, 1.), front);
          tint = mix(ice, vec3(1., .68, .23), rim);
          shade = signal.x * (.72 + .44 * front + .39 * rim);
          halo = step(2.5, role);
          if (role == 3.) {
            size *= 5.;
            tint = mix(vec3(.19, .55, 1.), vec3(1., .56, .09), rim);
            energy *= smoothstep(.87, 1., gather) * (.16 + .35 * rim + .23 * scan);
          } else if (role == 2.) {
            float glint = .5 + .5 * sin(time * 3. + signal.z * 53.);
            size *= .9 + .44 * glint;
            energy *= .38 + .62 * glint;
            tint = mix(tint, vec3(1.), .26);
          }
        #endif
        #ifdef CITY
          size += 13. * marker;
          if (role > 1.) tint = mix(accent, vec3(.85, .95, 1.), .28 + .22 * arc);
        #endif
        #ifdef ARENA
          if (role == 1. || role == 2.) {
            float burn = smoothstep(.75, 1., gather);
            tint = mix(tint, mix(vec3(1., .91, .54), vec3(1., .29, .05), life), burn);
            size *= role == 1. ? 2. - life : .64;
            energy *= 1. - smoothstep(.7, 1., life);
          } else if (role == 3.) {
            tint = vec3(.43, .72, 1.);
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
      #ifdef DNA
        varying float halo;
      #endif
      #ifdef ARENA
        varying float emissive;
      #endif
      #ifdef CITY
        varying float marker;
      #endif
      void main() {
        // The same off-centre highlight and dark edge as the WebGPU card beads.
        vec2 uv = (gl_PointCoord - .5) * vec2(2., -2.);
        #ifdef CITY
          if (marker > 0.) {
            // Screen-facing pin, with a hollow centre and a soft blue edge.
            float r = length(uv - vec2(0., .25));
            float tip = max(uv.y - .05, abs(uv.x) * .84 - .54 * (uv.y + .88));
            float dist = max(min(r - .57, tip), .22 - r);
            float feather = max(.64 * fwidth(dist), .018);
            float fill = 1. - smoothstep(-feather, feather, dist);
            float glow = .49 * exp(-8. * max(0., dist));
            float alpha = light.a * marker * (fill + (1. - fill) * glow);
            if (alpha < .025) discard;
            gl_FragColor = vec4(mix(vec3(.21,.47,1.), vec3(.86,.96,1.), fill), alpha);
            return;
          }
        #endif
        float d = length(uv);
        #ifdef DNA
          if (halo > .5) {
            float glow = light.a * exp(-4.5 * d * d);
            if (glow < .018) discard;
            gl_FragColor = vec4(light.rgb, glow);
            return;
          }
        #endif
        float aa = clamp(.5 * fwidth(d), .015, .42);
        float alpha = light.a * (1. - smoothstep(.92 - aa, .92 + aa, d));
        if (alpha < .025) discard;
        float t = length(uv - vec2(-.25, .333) * (1. - d));
        float shade = max(.12, 1.3 - .88 * t - .42 * t * t);
        #ifdef DNA
          shade = 1.22 - .68 * t;
        #endif
        #ifdef ARENA
          if (emissive > 0.) {
            shade += emissive * .97;
            alpha *= 1. - .66 * smoothstep(.22, .96, d);
          }
        #endif
        gl_FragColor = vec4(light.rgb * shade, alpha);
      }
    `,
  });
  const beads = new Points(geometry, material);
  beads.userData.camExcludeCollision = true;
  beads.renderOrder = 2;
  group.add(beads);
  const screen = kind === "frontend" ? terminalGlass(time, reveal, gather) : null;
  if (screen) group.add(screen);
  return {
    group, pixels, gather,
    updateGather(visible: boolean, dt: number) {
      if (!visible) gather.value = 0;
      else if (reducedMotion?.matches) gather.value = 1;
      else gather.value = Math.min(1, gather.value + Math.min(dt, .08) / gatherSeconds);
      return gather.value;
    },
    dispose() {
      screen?.geometry.dispose();
      screen?.material.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
