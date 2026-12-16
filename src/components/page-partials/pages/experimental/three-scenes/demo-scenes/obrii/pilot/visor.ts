import { ShaderMaterial, type Color } from "three";

// One transparent surface. Approximate a frosted coating and reflected ceiling
// strips without an extra scene render, transmission buffer or environment map.
export function visorMaterial(tint: Color) {
  return new ShaderMaterial({
    name: "Obrii • silvered polycarbonate",
    uniforms: { bounce: { value: tint } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 local;
      varying vec3 eye;
      varying vec3 outward;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        local = position;
        eye = -p.xyz;
        outward = normalMatrix * normal;
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 bounce;
      varying vec3 local;
      varying vec3 eye;
      varying vec3 outward;
      void main() {
        vec3 V = normalize(eye);
        vec3 N = normalize(outward);
        vec3 R = reflect(-V, N);
        float grazing = 1. - clamp(dot(V, N), 0., 1.);
        float rim = pow(grazing, 3.);
        float top = smoothstep(.068, .210, local.y);
        float front = smoothstep(.105, .229, local.z);
        float tail = 1. - smoothstep(-.119, -.018, local.z);
        float coating = top * (1. - .69 * tail) * (1. - .51 * front);
        float polar = smoothstep(.05, .96, R.y);
        float pearl = clamp(.18 + .52 * polar + .55 * coating, 0., 1.);
        vec3 fog = mix(vec3(.034, .056, .072), vec3(.82, .90, .95), pearl);
        float haze = 1. - smoothstep(.006, .105, local.y);
        float density = .128 + coating * .81 + rim * .52 + polar * .14 + .11 * haze;
        // Swept highlight, with the bright strip sliding over the crown as the observer moves.
        float y = .231 - .076 * front - .023 * tail + .009 * R.y;
        float dist = abs(local.y-y);
        float aa = max(fwidth(local.y-y), .0004);
        float strip = 1. - smoothstep(.0042, .0042 + aa, dist);
        float widthMask = smoothstep(-.125, -.100, local.z) * (1. - smoothstep(.145, .202, local.z));
        float glow = (.83 * strip + .38 * exp(-dist * 84.)) * widthMask;
        float panel = smoothstep(.954, .992, dot(R,normalize(vec3(-.58, .76, .19))));
        float light = clamp(glow + .23 * panel + .36 * rim, 0., 1.);
        vec3 highlight = mix(bounce, vec3(1.), .62 * smoothstep(.03, .7, bounce.g));
        vec3 col = mix(fog * bounce, highlight, light);
        gl_FragColor = vec4(col, clamp(density + light * .87, .06, .985));
        #include <colorspace_fragment>
      }
    `,
  });
}
