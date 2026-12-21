import { BufferAttribute, BufferGeometry, LinearFilter, SRGBColorSpace, type Mesh, type MeshBasicMaterial, type Group, type Texture, Vector4 } from "three";
import { lightRange } from "./deck-light";
import { oldDeskLamp } from "./deck-layout";
import type { Album } from "../tour/keepsakes";

// deck.glb uses the same 2048×1024 atlas on every unit. Classify its UV
// islands once per vertex. All lamps in a room still draw in one call.
const vertex = /* glsl */ `
  varying vec4 vPanel;
  bool insideTile(vec2 p, vec4 tile) {
    return all(lessThanEqual(abs(p - tile.xy - .5 * tile.zw), .5 * tile.zw));
  }
  vec4 equipment(vec2 p, vec3 pos) {
    // The blown circuit also takes the breaker LEDs and door strips offline.
    if (pos.z >= 0. && pos.z < 12.57 && abs(pos.x) < 2.35) return vec4(0.);
    float phase = dot(pos, vec3(1.37, 3.23, .94));
    if (insideTile(p, vec4(1731.,3.,160.,160.))) return vec4(p-vec2(1731.,3.),1.,phase);
    if (insideTile(p, vec4(1051.,3.,176.,224.))) return vec4(p-vec2(1051.,3.),2.,phase);
    if (insideTile(p, vec4(687.,375.,240.,152.))) return vec4(p-vec2(687.,375.),3.,phase);
    if (insideTile(p, vec4(805.,113.,240.,152.))) return vec4(p-vec2(805.,113.),3.,phase);
    if (insideTile(p, vec4(853.,533.,240.,152.))) return vec4(p-vec2(853.,533.),3.,phase);
    // The racks share an ice swatch with the portal's fixed trim.
    if (insideTile(p, vec4(1293.,201.,24.,24.)) ||
        (pos.z < 12. && insideTile(p, vec4(933.,501.,24.,24.)))) return vec4(p,4.,phase);
    if (insideTile(p, vec4(1323.,201.,24.,24.))) return vec4(p,5.,phase);
    return vec4(0.);
  }
`;

const fragment = /* glsl */ `
  uniform float panelTime;
  varying vec4 vPanel;
  // Painted lamp centres in the two atlas tiles, negative for cool lenses.
  // Use one oscillator per lens so even a long session cannot split a dot
  // into moving bands. The position phase offsets repeat racks in the room.
  vec3 lamp(vec3 ink, vec2 p, float phase, bool rack) {
    float row;
    vec4 bulbs;
    if (rack) {
      row = floor(p.y/26.);
      if (row < .5) bulbs = vec4(-7.,88.5,104.5,120.5);
      else if (row < 1.5) bulbs = vec4(-5.5,36.5,122.5,152.5);
      else if (row < 2.5) bulbs = vec4(42.5,79.,139.,-146.);
      else if (row < 3.5) bulbs = vec4(98.,123.5,133.5,256.);
      else if (row < 4.5) bulbs = vec4(23.,47.5,108.5,119.5);
      else bulbs = vec4(-23.5,-75.5,116.5,127.5);
      p.y -= 14.5 + 26.*row;
    } else {
      if (p.y < 130. || p.y > 181.) return ink;
      row = floor((p.y-130.)/17.);
      if (row < .5) bulbs = vec4(39.5,-103.5,133.5,148.5);
      else if (row < 1.5) bulbs = p.x < 86. ? vec4(24.5,54.5,-69.5,256.) : vec4(-103.5,118.5,-133.5,256.);
      else bulbs = p.x < 86. ? vec4(24.5,39.5,-54.5,69.5) : vec4(-103.5,133.5,-148.5,256.);
      p.y -= 138.5 + 17.*row;
    }
    vec4 dx = abs(abs(bulbs) - p.x);
    float d = min(min(dx.x,dx.y),min(dx.z,dx.w));
    float r = length(vec2(d,p.y));
    if (r > 7.) return ink;
    float lens = d == dx.x ? bulbs.x : d == dx.y ? bulbs.y : d == dx.z ? bulbs.z : bulbs.w;
    float id = row*2.4 + lens*.158;
    float signal = sin(panelTime*(4.3 + 1.5*sin(id)) + id + phase)
                 + .55*sin(panelTime*2.1 - 2.*id + phase);
    float pulse = smoothstep(.24,.83,signal);
    vec3 tint = lens > 0. ? vec3(1.,.52,.12) : vec3(.22,.55,1.);
    float core = 1.-smoothstep(1.25,3.,r);
    float halo = 1.-smoothstep(1.,7.,r);
    return ink*(1.-.72*core) + tint*(.045*core + pulse*(2.6*core + .33*halo*halo));
  }
  vec3 activity(vec3 ink) {
    vec2 p = vPanel.xy;
    float kind = vPanel.z, seed = vPanel.w;
    if (kind < .5) return ink;
    if (kind < 2.5) return lamp(ink,p,seed,kind < 1.5);
    if (kind < 3.5) {
      // Sweep the phosphor and deflect the nine existing signal columns.
      float line = 190. * fract(panelTime*.29 + seed*.07) - 18.;
      float glow = 1.12 + .68 * (1. - smoothstep(0.,12.,abs(p.y-line)));
      if (p.x > 156. && p.x < 228. && p.y > 24. && p.y < 68.) {
        float band = floor((p.x-156.)/8.);
        float top = 36. + 14.*sin(panelTime*4. + 2.3*band + seed)
                        + 8.*sin(panelTime*7. + band);
        glow *= .21 + 1.24*smoothstep(top,top+2.,p.y);
      }
      return ink * glow;
    }
    float pulse = smoothstep(-.46,.42,sin(panelTime*(kind < 4.5 ? 3.3 : 4.8) + seed));
    return ink * (.075 + 1.22*pulse);
  }
`;

const rooms = new Set(["Bridge", "Radio", "Gallery", "GateHall", "Passage", "Garden", "Cafe", "Berth", "Roof"]);

// Ship batches are authored in deck coordinates. A flash adds light to the
// underlying paint, even where the baked light map is nearly black.
const discharge = /* glsl */ `
  varying vec3 vDeck;
  uniform vec4 arc;
  uniform float portalLight;
  vec3 spill() {
    if (portalLight <= 0. || vDeck.z < 15.4) return vec3(0.);
    vec3 delta = (vDeck - vec3(0., 2.21, 20.22)) * vec3(.32,.32,.31);
    float weight = max(0., 1. - dot(delta, delta) * .56);
    return vec3(.22,.48,.65) * portalLight * weight * weight;
  }
  // The pilot's flashlight: a cone from the lens, on surfaces facing it.
  // The deck has no normals; the screen-space one faces the camera, which
  // stands behind the pilot, on the lit side.
  uniform vec4 torchPos;
  uniform vec4 torchDir;
  vec3 torchLight() {
    if (torchPos.w <= 0.) return vec3(0.);
    vec3 d = vDeck - torchPos.xyz;
    float r2 = max(dot(d,d), 1e-4);
    vec3 l = d * inversesqrt(r2);
    float cone = smoothstep(torchDir.w, mix(torchDir.w, 1., .55), dot(l, torchDir.xyz));
    if (cone <= 0.) return vec3(0.);
    vec3 n = normalize(cross(dFdx(vDeck), dFdy(vDeck)));
    float facing = max(0., dot(n, -l));
    float reach = max(0., 1. - r2 / 196.);
    return vec3(1.,.94,.82) * torchPos.w * cone * facing * reach*reach / (.35+r2);
  }
  vec3 arcLight() {
    if (arc.w <= 0. || abs(vDeck.x) > 2.32) return vec3(0.);
    vec3 d = arc.xyz - vDeck;
    float r2 = dot(d,d);
    float falloff = max(0., 1. - r2 / 11.);
    return vec3(.52,.79,1.) * arc.w * falloff*falloff / (.32+r2);
  }
`;

/** The flashlight's beam on the deck (world = deck units): lens + strength, direction + cos of the cone edge. */
export const torchBeam = { position: new Vector4(), direction: new Vector4() };

function wireLight(material: MeshBasicMaterial, arc: Vector4, portalLight: { value: number }, prints = false) {
  // The two programs share one uniform. Preserve the artwork's vertex
  // pigments, but use the raw deck texel before vertex shading on the hull.
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => prints ? "obrii-prints" : "obrii-deck";
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.arc = { value: arc };
    shader.uniforms.portalLight = portalLight;
    shader.uniforms.torchPos = { value: torchBeam.position };
    shader.uniforms.torchDir = { value: torchBeam.direction };
    shader.vertexShader = "varying vec3 vDeck;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\n vDeck = position;");
    shader.fragmentShader = discharge + shader.fragmentShader
      .replace("#include <color_fragment>", prints ? "#include <color_fragment>" :
        "vec3 reflectedArc = diffuseColor.rgb * (arcLight() + spill() + torchLight());\n #include <color_fragment>")
      .replace("#include <opaque_fragment>", (prints ?
        `// Match inPassage in the artwork bake. Other rooms already have vertex lighting.
        bool passage = vDeck.z >= 0. && vDeck.z < 12.57 && (abs(vDeck.x) < 2.35 || vDeck.z > 10.45);
        vec3 ambientPrint = passage ? vec3(.009,.012,.015) + arcLight() : vec3(1.);
        outgoingLight *= ambientPrint + torchLight();` :
        "outgoingLight += reflectedArc;") + "\n #include <opaque_fragment>");
  };
}

// Index offsets of the faces lying wholly inside a box (world = mesh space on the deck).
function facesIn(mesh: Mesh<BufferGeometry>, { min, max }: { readonly min: readonly number[]; readonly max: readonly number[] }) {
  const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index!;
  const inside = (v: number) => [position.getX(v), position.getY(v), position.getZ(v)].every((c, k) => c >= min[k] && c <= max[k]);
  const found: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    if (inside(index.getX(i)) && inside(index.getX(i + 1)) && inside(index.getX(i + 2))) found.push(i);
  }
  return found;
}

// The artwork bake records the triangles of the old labels and keyboard
// decals. Drop them on the room clone before constructing Rapier meshes.
// Keep the original interleaved positions and light bake in the GLTF cache.
export function fitCollection(deck: Group, collection: Group) {
  const cuts: Record<string, number[]> = { ...collection.userData.replaced };
  cuts.Berth = [...new Set([...(cuts.Berth ?? []), ...facesIn(deck.getObjectByName("Berth") as Mesh<BufferGeometry>, oldDeskLamp)])]
    .sort((a, b) => a - b);
  const changed = Object.entries(cuts).map(([name, offsets]) => {
    const mesh = deck.getObjectByName(name) as Mesh<BufferGeometry>;
    // Only connectivity changes. Reuse the static vertex data for the room.
    const geometry = new BufferGeometry();
    for (const [key, attribute] of Object.entries(mesh.geometry.attributes)) {
      geometry.setAttribute(key, attribute);
    }
    geometry.boundingBox = mesh.geometry.boundingBox;
    geometry.boundingSphere = mesh.geometry.boundingSphere;
    const source = mesh.geometry.index!.array;
    const index = new Uint16Array(source.length - 3 * offsets.length);
    let from = 0, written = 0;
    for (const skip of offsets) {
      index.set(source.subarray(from, skip), written);
      written += skip - from;
      from = skip + 3;
    }
    index.set(source.subarray(from), written);
    geometry.setIndex(new BufferAttribute(index, 1));
    mesh.geometry = geometry;
    return geometry;
  });
  const art = collection.clone(true);
  const atlas = (art.children[0] as Mesh<BufferGeometry, MeshBasicMaterial>).material.map!;
  atlas.anisotropy = 4;
  const album: Album = { get image() { return atlas.image; }, notes: collection.userData.notes };
  return { art, album, dispose: () => changed.forEach(geometry => geometry.dispose()) };
}

export function deckActivity(deck: Group, lightMap: Texture, art: Group, arc: Vector4) {
  // Sparse UV1 defaults to a neutral texel for small details and emissive
  // surfaces. No mip bleed across packed light patches on distant walls.
  lightMap.channel = 1;
  lightMap.colorSpace = SRGBColorSpace;
  lightMap.flipY = false;
  lightMap.generateMipmaps = false;
  lightMap.minFilter = LinearFilter;
  const time = { value: 0 };
  const portalLight = { value: 0 };
  // All six rooms share the letterpress atlas. Only change the scene clone.
  const prints = (art.getObjectByName("Prints_Passage") as Mesh<BufferGeometry, MeshBasicMaterial>).material.clone();
  wireLight(prints, arc, portalLight, true);
  for (const object of art.children) {
    if (object.name.startsWith("Prints_")) (object as Mesh).material = prints;
  }
  const atlas = new Map<MeshBasicMaterial, MeshBasicMaterial>();
  for (const object of deck.children) {
    const mesh = object as Mesh<BufferGeometry, MeshBasicMaterial>;
    if (!mesh.isMesh || !rooms.has(mesh.name) || !mesh.material.isMeshBasicMaterial) continue;
    const shared = mesh.material;
    // Keep the cached GLTF and the portal surface untouched.
    let material = atlas.get(shared);
    if (!material) {
      material = shared.clone();
      material.lightMap = lightMap;
      // MeshBasicMaterial divides the baked irradiance by pi.
      material.lightMapIntensity = Math.PI * lightRange;
      material.onBeforeCompile = shader => {
        shader.uniforms.panelTime = time;
        shader.vertexShader = vertex + shader.vertexShader.replace("#include <uv_vertex>",
          "#include <uv_vertex>\n vPanel = equipment(uv * vec2(2048.,1024.), position);");
        shader.fragmentShader = fragment + shader.fragmentShader.replace("#include <map_fragment>",
          "#include <map_fragment>\n diffuseColor.rgb = activity(diffuseColor.rgb);");
      };
      wireLight(material, arc, portalLight);
      atlas.set(shared, material);
    }
    mesh.material = material;
  }
  // The ship's power and alarm scale the baked light on every room surface.
  const materials = [...atlas.values(), prints];
  return { time, portalLight, materials, dispose: () => {
    prints.dispose();
    atlas.forEach(material => material.dispose());
  } };
}
