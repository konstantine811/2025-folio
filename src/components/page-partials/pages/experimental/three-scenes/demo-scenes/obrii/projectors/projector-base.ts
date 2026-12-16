import { accentLinear } from "../deck/palette";
import { BufferGeometry, Float32BufferAttribute, ShaderMaterial, Vector3 } from "three";

export const PAD_RADIUS = .52;
export const PAD_HEIGHT = .07;

// Radial cross-section of a flush deck fitting. The first band is only the
// light spilling onto the floor, outside the solid rim and the player collider.
const profile = [
  [.89, 0, 0], [PAD_RADIUS, 0, -4],
  [PAD_RADIUS, .036, .14], [.493, .059, .68],
  [.46, PAD_HEIGHT, .92], [.403, PAD_HEIGHT, .55],
  [.388, .054, .16], [.37, .054, -1], [.322, .056, .46],
  [.306, .05, -2], [.16, .048, .18], [0, .05, -3],
];

export function projectorGeometry() {
  const segments = 24;
  const positions: number[] = [], coords: number[] = [], finish: number[] = [], indices: number[] = [];
  for (let band = 1; band < profile.length; band++) {
    const offset = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const a = i / segments * Math.PI * 2;
      for (const step of [band - 1, band]) {
        const [r, y] = profile[step];
        // The painted lane and the grate outlines rise 6–9 mm off the deck.
        // Only the glow clears these decals. The casing still meets the floor.
        positions.push(Math.sin(a) * r, band === 1 ? .014 : y, Math.cos(a) * r);
        coords.push(i / segments, step - band + 1);
        finish.push(profile[band][2]);
      }
      if (i === segments) continue;
      const k = offset + i * 2;
      indices.push(k, k + 2, k + 1);
      if (profile[band][0]) indices.push(k + 1, k + 2, k + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(coords, 2));
  geometry.setAttribute("finish", new Float32BufferAttribute(finish, 1));
  geometry.setIndex(indices);
  return geometry;
}

// Shared across all six instances. Etched divisions and blue registration
// marks on the gunmetal casing are shaded directly on the rim.
export function projectorMaterial(actor: Vector3) {
  return new ShaderMaterial({
    transparent: true,
    uniforms: { actor: { value: actor }, accent: { value: accentLinear } },
    vertexShader: /* glsl */ `
      attribute float finish;
      uniform vec3 actor;
      varying vec2 surface;
      varying float metal;
      varying float power;
      void main() {
        power = 1. - smoothstep(3.9, 5.3, length(actor.xz - instanceMatrix[3].xz));
        surface = uv;
        metal = finish;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 accent;
      varying vec2 surface;
      varying float metal;
      varying float power;
      void main() {
        float u = surface.x, v = surface.y;
        float sector = abs(fract(12. * u) - .5);
        float edge = 1. - smoothstep(.43, .5, sector);
        float light = .08 + .92 * power;
        vec3 beam = mix(accent, vec3(.90, 1., .93), .62);
        vec3 c = vec3(.008, .010, .01);
        float alpha = 1.;
        if (metal < -3.5) {
          // The broad spill picks up the deck colour. Blue stays at the emitter.
          c = mix(c, mix(vec3(.16, .205, .19), accent * .42, v * v * .24), power);
          alpha = v * v * (.35 + .11 * power);
        } else if (metal < -2.5) {
          c += light * mix(beam, vec3(.94, .97, 1.), v);
        } else if (metal < 0.) {
          c += light * (metal < -1.5 ? beam * .49 : accent * edge);
        } else {
          float bevel = .7 + .32 * cos(12.566 * u - .6);
          float stud = 1. - smoothstep(.05, .10, length(vec2(sector - .33, (v - .48) * .39)));
          c += vec3(.206, .207, .191) * metal * bevel * (.24 + .76 * edge);
          c *= 1. - .85 * stud;
          if (metal > .48 && abs(fract(u * 4. + .5) - .5) < .033) c = mix(c, accent, light);
          c += beam * light * .036 * pow(v, 5.);
        }
        gl_FragColor = vec4(c, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
}
