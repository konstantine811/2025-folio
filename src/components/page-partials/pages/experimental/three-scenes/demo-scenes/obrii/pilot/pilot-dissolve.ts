import {
  AdditiveBlending, BufferAttribute, BufferGeometry, InstancedMesh, Mesh, Points, ShaderMaterial, SkinnedMesh, Vector3,
  type Camera, type Material, type Object3D, type Scene, type WebGLRenderer,
} from "three";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { portal } from "../deck/deck-layout";

// A single moving boundary for the mesh fragments and the point emitters.
// World space also catches the detached tubes and the visor's own shader.
const wave = /* glsl */ `
  uniform vec3 feet;
  uniform float elapsed;
  float detachAt(vec3 positionWS) {
    vec3 p = positionWS - feet;
    float level = clamp(p.y * .52, 0., 1.);
    float ripple = .073 * sin(15. * p.x + 9. * p.z + 3. * p.y);
    ripple += .037 * sin(dot(p, vec3(39.,23.,-26.))) + .018 * sin(dot(p,vec3(-92.,61.,85.)));
    return .09 + 1.46 * level + ripple * mix(.45, 1., smoothstep(0., .25, level));
  }
`;

function disintegrate(source: Material, feet: Vector3, elapsed: { value: number }) {
  const material = source.clone();
  const visor = source instanceof ShaderMaterial;
  // Keep the visor's live light sample as the pilot walks away from the desk.
  if (visor && material instanceof ShaderMaterial) material.uniforms.bounce = source.uniforms.bounce;
  material.customProgramCacheKey = () => "obrii-crossing-" + source.type;
  material.onBeforeCompile = shader => {
    shader.uniforms.feet = { value: feet };
    shader.uniforms.elapsed = elapsed;
    shader.vertexShader = "varying vec3 surfaceWS;\n" + shader.vertexShader.replace(/}\s*$/, `
      vec4 posed = vec4(${visor ? "position" : "transformed"}, 1.);
      #ifdef USE_INSTANCING
        posed = instanceMatrix * posed;
      #endif
      surfaceWS = (modelMatrix * posed).xyz;
    }`);
    shader.fragmentShader = wave + "\nvarying vec3 surfaceWS;\n" + shader.fragmentShader.replace(
      "#include <colorspace_fragment>", /* glsl */ `
        float left = detachAt(surfaceWS) - elapsed;
        if (left < 0.) discard;
        float fringe = exp(-left * 29.);
        gl_FragColor.rgb += fringe * vec3(.19,.66,1.) + vec3(1.,.88,.58) * pow(fringe, 5.);
        gl_FragColor.a = max(gl_FragColor.a, fringe);
        #include <colorspace_fragment>
      `);
  };
  return material;
}

// Pick evenly spaced areas on the original surface while the console is
// active. Store the three corner indices and two barycentric coordinates,
// not positions: the bones and cable vertices will move before entry.
function bindSurface(mesh: Mesh, count: number, offset: number) {
  const { index, attributes } = mesh.geometry;
  const areas = new MeshSurfaceSampler(mesh).build().distribution!;
  const corners = new Uint32Array(count * 3);
  const weights = new Float32Array(count * 2);
  const step = areas[areas.length - 1] / count;
  let face = 0;
  for (let i = 0; i < count; i++) {
    const area = (i + Math.random()) * step;
    while (face < areas.length - 1 && areas[face] <= area) face++;
    for (let j = 0; j < 3; j++) {
      const v = face * 3 + j;
      corners[3*i+j] = index ? index.getX(v) : v;
    }
    const u = Math.random(), v = Math.random();
    weights[2*i] = u + v > 1 ? 1 - u : u;
    weights[2*i+1] = u + v > 1 ? 1 - v : v;
  }

  const posed = mesh instanceof SkinnedMesh
    ? new BufferAttribute(new Float32Array(attributes.position.count * 3), 3)
    : undefined;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  return (out: Float32Array) => {
    // Skin each vertex once. Rigid parts and deforming tubes can use the
    // existing local buffer directly. Never write to the shared GLB.
    if (posed) {
      for (let i = 0; i < posed.count; i++) {
        mesh.getVertexPosition(i, a);
        posed.setXYZ(i, a.x, a.y, a.z);
      }
    }
    const vertices = posed ?? attributes.position;
    for (let i = 0; i < count; i++) {
      const u = weights[2*i], v = weights[2*i+1];
      a.fromBufferAttribute(vertices, corners[3*i]);
      b.fromBufferAttribute(vertices, corners[3*i+1]);
      c.fromBufferAttribute(vertices, corners[3*i+2]);
      a.multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v)
        .applyMatrix4(mesh.matrixWorld).toArray(out, (offset + i) * 3);
    }
  };
}

export function pilotDissolve(model: Object3D, cables: Object3D, mobile: boolean) {
  const feet = new Vector3();
  const elapsed = { value: -1 };
  const parts: { mesh: Mesh; source: Material; variant: Material }[] = [];
  const variants = new Map<Material, Material>();
  const unique: typeof parts = [];
  const surfaces: ReturnType<typeof bindSurface>[] = [];
  let total = 0;
  for (const rig of [model, cables]) {
    rig.traverseVisible(object => {
      if (!(object instanceof Mesh) || Array.isArray(object.material)) return;
      const source = object.material;
      let variant = variants.get(source);
      if (!variant) {
        variant = disintegrate(source, feet, elapsed);
        variants.set(source, variant);
        unique.push({ mesh: object, source, variant });
      }
      parts.push({ mesh: object, source, variant });
      if (object instanceof InstancedMesh || object.name === "Markings") return;
      const budget = rig === cables ? 235 : object instanceof SkinnedMesh ? 11000 : 920;
      const count = mobile ? Math.round(budget * .5) : budget;
      surfaces.push(bindSurface(object, count, total));
      total += count;
    });
  }
  const geometry = new BufferGeometry();
  const positions = new Float32Array(total * 3);
  const seeds = new Float32Array(positions.length);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("seed", new BufferAttribute(seeds, 3));
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: {
      feet: { value: feet }, elapsed, centre: { value: new Vector3().fromArray(portal) }, scale: { value: 1 },
    },
    vertexShader: /* glsl */ `
      ${wave}
      uniform vec3 centre;
      uniform float scale;
      attribute vec3 seed;
      varying vec3 color;
      varying float alpha;
      void main() {
        float delay = elapsed - detachAt(position);
        float age = clamp(delay / (.77 + .35 * seed.x), 0., 1.);
        float pull = smoothstep(.095, 1., age);
        // A brief dust suspension, a curved arc, then capture at the membrane.
        float spin = seed.z * 6.283185 + age * (2.1 + 2.8 * seed.x);
        vec2 axis = vec2(cos(spin), sin(spin));
        float spread = sin(3.14159 * age) * (.14 + .83 * seed.y * seed.y);
        vec3 end = centre + vec3(axis * (.19 + 1.16 * seed.y), -.045);
        vec3 p = mix(position, end, pull);
        p.xy += spread * axis;
        p.y += sin(3.14159 * age) * (.19 + seed.z * .33);
        p.z -= spread * (.26 + seed.x * .63);
        vec4 eye = viewMatrix * vec4(p,1.);
        gl_Position = projectionMatrix * eye;
        float bright = pow(seed.z, 8.);
        float flicker = .76 + .24 * sin(delay * 22. + seed.y * 47.);
        color = mix(vec3(.37,.77,1.), vec3(.94,.98,1.),seed.x);
        if (seed.y > .82) color = vec3(1.,.73,.39);
        alpha = smoothstep(-.042,.008,delay) * (1. - smoothstep(.76,1.,age)) * flicker;
        gl_PointSize = clamp(scale * (1.7 + 3. * seed.x + 8. * bright) / max(.4,-eye.z), 1.3, 13.);
        if (alpha <= 0.) gl_Position = vec4(2.,2.,2.,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 color;
      varying float alpha;
      void main() {
        vec2 d = gl_PointCoord - .5;
        float r = dot(d,d);
        gl_FragColor = vec4(color, alpha * (exp(-35.*r) + .17 * exp(-14.*r)));
      }
    `,
  });
  const cloud = new Points(geometry, material);
  cloud.name = "Обрій · розпад пілота";
  cloud.frustumCulled = false;
  cloud.renderOrder = 3;
  cloud.visible = false;

  // Linking alone can leave the driver to initialise every pipeline on the
  // first draw. Submit one program per frame, then exercise them one at a
  // time in the normal render pass. Negative time keeps the wave invisible.
  function* prepare() {
    yield cloud;
    for (const { mesh, variant } of unique) {
      const proxy = mesh.clone(false);
      proxy.material = variant;
      yield proxy;
    }
    cloud.visible = true;
    yield;
    cloud.visible = false;
    for (const { mesh, source, variant } of unique) {
      mesh.material = variant;
      yield;
      mesh.material = source;
    }
  }
  const pending = prepare();
  let prepared = false;

  function reset() {
    elapsed.value = -1;
    cloud.visible = false;
    for (const { mesh, source, variant } of parts) {
      if (mesh.material === variant) mesh.material = source;
    }
  }

  return {
    cloud,
    warm(renderer: WebGLRenderer, camera: Camera, scene: Scene) {
      if (prepared) return;
      const next = pending.next();
      if (next.done) prepared = true;
      else if (next.value) renderer.compile(next.value, camera, scene);
    },
    start() {
      prepared = true;
      model.updateWorldMatrix(true, true);
      cables.updateWorldMatrix(true, true);
      feet.setFromMatrixPosition(model.matrixWorld);
      for (const capture of surfaces) capture(positions);
      geometry.attributes.position.needsUpdate = true;
      geometry.boundingSphere = null;
      elapsed.value = 0;
      for (const { mesh, variant } of parts) mesh.material = variant;
      cloud.visible = true;
    },
    reset,
    update(time: number, screenHeight: number) {
      elapsed.value = time;
      material.uniforms.scale.value = Math.max(1.25, screenHeight / 390);
      cloud.visible = time < 2.83;
    },
    dispose() {
      reset();
      variants.forEach(m => m.dispose());
      geometry.dispose();
      material.dispose();
    },
  };
}
