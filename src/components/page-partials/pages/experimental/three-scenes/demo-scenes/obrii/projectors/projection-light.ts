import { accentSRGB } from "../deck/palette";
import { DoubleSide, ShaderMaterial } from "three";

// The aperture and a soft field behind the plotted lines. The translucent
// falloff keeps fine strokes visible in front of the panoramic window.
export function projectionLight(time: { value: number }, ring: boolean, reveal = { value: 1 }) {
  const material = new ShaderMaterial({
    uniforms: { time, reveal, accent: { value: accentSRGB } },
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 coord;
      void main() {
        coord = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 coord;
      uniform float time, reveal;
      uniform vec3 accent;
      float trace(float x, float width) {
        return 1. - smoothstep(0., width + fwidth(x) * .56, abs(x));
      }
      void main() {
        vec2 p = coord;
        float radius = length(p);
        vec3 beam = mix(accent, vec3(.92, 1., .97), .58);
        ${ring ? `
          float a = atan(p.y, p.x);
          float ticks = step(.72, fract(a * 6.366 - time * .16));
          float strength = .45 * trace(radius - .45, .01)
            + .9 * trace(radius - .64, .012)
            + .62 * trace(radius - .72, .05) * ticks
            + .39 * trace(radius - .82, .006);
          float flare = exp(-radius * 5.) + .33 * exp(-abs(radius - .64) * 20.);
          gl_FragColor = vec4(mix(beam, vec3(1.), flare), min(1., strength + flare));
        ` : `
          float x = abs(p.x);
          float core = exp(-x * 6.5 - abs(p.y + .894) * 14.);
          float rail = floor(p.x * 34.);
          float seed = fract(sin(rail * 36.81) * 730.5);
          float head = fract(p.y * .68 - time * (.12 + seed * .21) + seed * 11.);
          float rays = trace(fract(p.x * 34.) - .5, .1) * seed * (.26 + pow(head, 32.));
          rays *= (1. - smoothstep(.09, .42, x)) * (1. - smoothstep(-.85, .39, p.y));
          float light = min(1., core + 1.2 * rays + .31 * exp(-x * 7. - abs(p.y + .73) * 5.));
          float shade = .64 * (1. - smoothstep(.37, .94, radius));
          float gate = 1. - smoothstep(.91, .99, abs(p.y));
          gl_FragColor = vec4(mix(vec3(.036, .049, .052), beam, light), max(shade, light) * gate);
        `}
        gl_FragColor.a *= reveal;
      }
    `,
  });
  material.forceSinglePass = true;
  return material;
}
