import {
  LinearFilter, MirroredRepeatWrapping, RedFormat, RepeatWrapping, RGFormat,
  ShaderMaterial, SRGBColorSpace, Texture, Vector3,
} from "three";

// One set for every device. The window frames a close view of the limb, so
// a 1024 px surface looked blurred on phones; 4096 px costs 32 MB of GPU memory.
export const earthMapWidths = { surface: 4096, lights: 2048, weather: 2048 };

export function earthMaps() {
  return Object.entries(earthMapWidths).map(([name, width]) => `/3d-models/obrii/earth/${name}-${width}.webp`);
}

const tau = Math.PI * 2;

// mapUV already rotates every layer with the globe. Only add wind relative
// to the surface here. Keep phases small even on a long-running tab.
export function updateEarthMotion(material: ShaderMaterial, seconds: number, spin: number, windRatio: number) {
  const turns = seconds * spin / tau;
  const wind = turns * windRatio;
  material.uniforms.rotation.value = turns % 1;
  // At the deck's time scale, banks lead the surface by 15%, fine streaks
  // by 25% in total. The circulation completes a cycle in about 98 seconds.
  material.uniforms.cloudFlow.value.set((3 * wind) % 1, (2 * wind) % 1, ((256 * wind) % 1) * tau);
}

// Every pane shares the same orbital view, including the rotating globe.
// Use a ray/sphere intersection for the globe and a second radius for the
// clouds. No polygonal silhouette, full-screen pass, sky box or far-clip change.
export function earthMaterial(centre: Vector3, radius: number, sun: Vector3, maps: Texture[]) {
  const [surface, lights, weather, wear] = maps;
  wear.format = RedFormat;
  wear.wrapS = wear.wrapT = RepeatWrapping; // Keep mipmaps at grazing angles.
  surface.colorSpace = SRGBColorSpace;
  weather.wrapT = MirroredRepeatWrapping;
  lights.format = RedFormat;
  weather.format = RGFormat; // R = specular water mask, G = cloud cover
  for (const map of [surface, lights, weather]) {
    map.wrapS = RepeatWrapping;
    map.generateMipmaps = false;
    map.minFilter = LinearFilter;
  }
  return new ShaderMaterial({
    name: "Obrii orbital glazing",
    toneMapped: false,
    uniforms: {
      surface: { value: surface }, lightsMap: { value: lights }, weather: { value: weather }, wearMap: { value: wear },
      centre: { value: centre }, inverseRadius: { value: 1 / radius }, sun: { value: sun },
      rotation: { value: 0 }, cloudFlow: { value: new Vector3() },
    },
    vertexShader: /* glsl */ `
      uniform vec3 centre;
      uniform float inverseRadius;
      attribute vec2 span;
      varying vec3 ray, origin, paneNormal;
      varying vec4 pane;
      void main() {
        vec4 windowPoint = modelMatrix * vec4(position, 1.);
        paneNormal = mat3(modelMatrix) * normal;
        pane = vec4(uv, span);
        ray = windowPoint.xyz - cameraPosition;
        origin = (cameraPosition - centre) * inverseRadius;
        gl_Position = projectionMatrix * viewMatrix * windowPoint;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D surface, lightsMap, weather, wearMap;
      uniform vec3 sun, cloudFlow;
      uniform float rotation;
      varying vec3 ray, origin, paneNormal;
      varying vec4 pane;

      // World-space stars. Keep the point radii in screen pixels.
      vec3 space(vec2 cell, float pixels) {
        vec3 p = fract(floor(cell).xyx * vec3(.1031, .103, .0973));
        p += dot(p, p.yzx + 33.33);
        vec3 seed = fract((p.xxy + p.yzz) * p.zyx);
        vec2 delta = fract(cell) - (.18 + .64 * seed.xy);
        float d2 = dot(delta, delta) / (pixels * pixels);
        float amount = smoothstep(.77, 1., seed.z);
        float light = .52 * exp2(-d2 * (5.6 - 3.22 * amount)) + .006 * exp2(-.32 * d2);
        return vec3(.0016, .0022, .0028) + vec3(.93, .95, 1.) * amount * amount * light;
      }

      // Tilt the globe on its axis and rotate its longitudes about that axis.
      vec2 mapUV(vec3 n) {
        vec2 tilted = mat2(.98384, .17903, -.17903, .98384) * n.yz;
        return vec2(.423 + atan(n.x, tilted.y) * .15915494 - rotation,
                    .5 + asin(clamp(tilted.x, -1., 1.)) * .31830989);
      }

      // Bounded eddies in the moving air mass. Integer longitude cycles
      // meet at the date line and never stretch the map as time accumulates.
      vec2 weatherUV(vec3 n) {
        vec2 p = mapUV(n) + vec2(.327 - cloudFlow.x, 0.);
        float wave = 6.2831853 * 6. * p.x + cloudFlow.z;
        float band = 6.2831853 * 5. * (p.y - .5);
        vec2 curl = sin(vec2(wave + band, wave - band));
        float fade = smoothstep(.02, .16, min(p.y, 1. - p.y));
        return p + fade * vec2(.0012 * (curl.x - curl.y), -.00075 * (curl.x + curl.y));
      }

      vec3 orbit(vec3 dir) {
        float along = -dot(origin, dir);
        vec3 nearAxis = origin + dir * along;
        float h = 1. - dot(nearAxis, nearAxis);
        float aa = max(fwidth(h), .00001);
        // Side windows also face aft. Use longitude instead of a projection
        // with a singularity on the aft axis.
        vec2 cell = vec2(atan(dir.x, -dir.z), asin(clamp(dir.y, -1., 1.))) * 68.;
        float pixels = clamp(length(fwidth(dir)) * 44., .001, .38);
        vec3 sky = vec3(0.);
        if (h < aa || along <= 0.) {
          sky = space(cell, pixels);
          float band = dot(dir, vec3(-.132, .981, .14));
          float cloud = texture2D(weather, vec2(.58, .38) + cell * .0018).g;
          sky += vec3(.013, .021, .023) * (.18 + cloud) * exp2(-57. * band * band);
          if (along <= 0. || h < -.16) return sky;
        }

        // A thin lit limb and a softer outer atmosphere fall off into space.
        float sunEdge = dot(nearAxis, sun);
        float daylight = smoothstep(-.25, .32, sunEdge);
        vec3 rim = mix(vec3(.032, .048, .061), vec3(.25, .54, .91), daylight);
        if (h < aa) {
          float altitude = max(0., -h);
          sky += rim * smoothstep(-.16, -.05, h) * (exp2(-altitude * 258.) + .23 * exp2(-altitude * 64.));
          if (h <= -aa) return sky;
        }

        float facing = sqrt(max(0., h));
        vec3 normal = nearAxis - dir * facing;
        float incidence = dot(normal, sun);
        float day = smoothstep(-.135, .16, incidence);
        vec2 uv = mapUV(normal);
        vec3 land = texture2D(surface, uv).rgb;
        float water = texture2D(weather, uv).r;
        float cities = texture2D(lightsMap, uv).r;

        // Intersect the same cloud shell from the camera and from the
        // ground towards the sun. Both samples follow the same wind field.
        const float shellDelta = .008; // squared cloud radius minus unit radius squared
        const float invShell = .99602;
        vec3 cloudNormal = (nearAxis - dir * sqrt(max(0., h + shellDelta))) * invShell;
        vec2 cloudUv = weatherUV(cloudNormal);
        float cloud = texture2D(weather, cloudUv).g;
        vec2 wisps = (cloudUv - vec2(cloudFlow.y, 0.)) * vec2(6., 4.);
        float detail = texture2D(weather, wisps).g;
        cloud *= .91 + detail * .67;
        float sunlit = max(0., incidence);
        float toSun = shellDelta / (sqrt(sunlit * sunlit + shellDelta) + sunlit);
        vec3 shadowNormal = (normal + toSun * sun) * invShell;
        float shadow = texture2D(weather, weatherUV(shadowNormal)).g * smoothstep(0., .15, sunlit);
        float sparkle = pow(max(0., dot(reflect(dir, normal), sun)), 70.);
        vec3 ocean = vec3(.018, .076, .085) + vec3(.7, .86, 1.) * sparkle;
        vec3 ground = mix(land * .82, ocean, water) * (1. - shadow * .48);
        vec3 lit = ground * (.45 + 1.13 * sunlit);
        vec3 dark = land * .027 + vec3(.0025, .005, .0068);
        // Sub-pixel variation locked to the land, never to the camera.
        float grid = texture2D(weather, mat2(8., 2., -2., 4.) * uv + vec2(.12, .5)).g;
        dark += vec3(1., .49, .135) * cities * (.51 + 4.1 * grid * grid);
        vec3 colour = mix(dark, lit, day);
        vec3 vapour = mix(vec3(.024, .037, .043), vec3(.958, .965, .961) * (.69 + sunlit), day);
        colour = mix(colour, vapour, smoothstep(.05, .98, cloud) * .94);
        float haze = (1. - facing) * (1. - facing);
        colour = mix(colour, rim * .8, haze * haze * (.28 + .41 * daylight));
        colour += vec3(.82, .92, 1.) * daylight * exp2(-facing * 12.);
        colour += vec3(.34, .107, .029) * exp2(-64. * sunEdge * sunEdge - 9. * facing);
        return mix(sky, colour, smoothstep(-aa, aa, h));
      }

      // Project the reflected ray onto simplified ceiling and floor strips.
      // No second camera, framebuffer or transparent sorting.
      vec3 interior(vec3 p, vec3 r, float blur) {
        float ceiling = step(0., r.y);
        float t = abs(ceiling * 3.79 - p.y) / max(abs(r.y), .001);
        vec3 hit = p + t * r;
        float x = abs(hit.x);
        float fade = (1. - smoothstep(7.1, 7.5, x)) * (1. - smoothstep(48., 50., -hit.z))
                     * (1. - smoothstep(7., 24., t));
        float softness = .018 + t * (.012 + .022 * blur);
        float joint = abs(mod(hit.z, 2.8) - 1.4);
        float lamp = 1. - smoothstep(.038, .103 + softness, min(abs(x - 4.91), abs(x - 7.05)));
        lamp *= 1. - smoothstep(.98, 1.18 + softness, joint);
        float strip = mix(1. - step(2.8, mod(-hit.z, 5.6)), step(11.2, mod(-hit.z, 16.8)), step(5.8, x));
        vec3 light = mix(vec3(.85, .94, .9), vec3(1., .87, .7), strip);
        float rail = 1. - smoothstep(.01, .065 + softness, abs(x - 3.63));
        vec3 lines = mix(vec3(.36, .265, .133) * rail, light * lamp, ceiling);
        float seam = smoothstep(.0, .08 + softness, 1.4 - joint);
        return fade * (lines * (.13 / (.1 + softness)) + vec3(.037, .042, .041) * (.52 + .48 * seam));
      }

      vec3 laminate(vec3 sky, vec3 dir) {
        vec3 p = ray + cameraPosition;
        float grazing = 1. - clamp(-dot(dir, paneNormal), 0., 1.);
        float fresnel = .053 + .46 * pow(grazing, 4.);
        // Match the eight-sided rubber seal in the deck mesh.
        float gallery = 1. - step(1.6, pane.w);
        vec2 q = pane.zw - abs(pane.xy) - mix(vec2(.25, .35), vec2(.293, .148), gallery);
        float edge = min(min(q.x, q.y), (q.x + q.y - .207) * .7071);
        float haze = exp2(-max(0., edge) * 9.);
        // Skew the repeat relative to the seals to avoid a row of identical marks.
        vec2 st = mat2(.261, .121, -.121, .261) * vec2(p.x - p.z, p.y) + paneNormal.x * .23;
        float wear = texture2D(wearMap, st).r;
        float scratch = smoothstep(.51, .92, wear);
        float film = max(0., wear - .23) * (.006 + haze * .068 + .035 * grazing);
        float aa = max(.002, fwidth(edge));
        float lip = 1. - smoothstep(.002, .006 + aa, abs(edge - .024));
        vec3 reflection = interior(p, reflect(dir, paneNormal), wear);
        vec3 tint = vec3(.59, .79, .76);
        vec3 glass = sky * vec3(.982, .996, .989) + tint * (.003 + .003 * grazing + .017 * haze + film);
        glass = mix(glass, reflection + tint * .045, fresnel);
        glass += tint * lip * (.039 + .055 * grazing) * min(1., .009 / aa);
        glass += tint * scratch * (.024 + .085 * grazing + .12 * haze + .26 * reflection.g);
        return glass;
      }

      void main() {
        vec3 dir = normalize(ray);
        gl_FragColor = vec4(laminate(orbit(dir), dir), 1.);
        #include <colorspace_fragment>
      }
    `,
  });
}
