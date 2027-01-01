import { RepeatWrapping, TextureLoader, type Texture } from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { abs, attribute, color, float, mix, normalLocal, normalView, normalWorld, positionLocal, positionView,
  pow, smoothstep, texture, vec2, vec3 } from "three/tsl";
import type { RockSettings } from "./rocks";

const palettes = {
  desert: ["#51403a", "#ac7956", "#dba365"],
  winter: ["#283242", "#6a7988", "#f4faff"],
  forest: ["#414039", "#85847b", "#77864a"],
  basalt: ["#22202a", "#575766", "#999599"],
  ice: ["#12354e", "#5da7bd", "#d9f7ff"],
};

let tile: Texture;
const materials = new Map<string, MeshStandardNodeMaterial>();

export function rockMaterial(biome: RockSettings["biome"], cliff = false, painted = false) {
  const wall = cliff && biome === "winter";
  const key = painted ? "sandstone" : wall ? "frozen-wall" : biome;
  const cached = materials.get(key);
  if (cached) return cached;
  if (painted) {
    const mat = new MeshStandardNodeMaterial({ roughness: 1, flatShading: true });
    const slope = normalWorld.y.add(normalWorld.x.mul(.28));
    const facet = mix(color("#433345"), color("#955551"), smoothstep(-.05, .02, slope));
    mat.colorNode = mix(facet, color("#ff9852"), smoothstep(.53, .62, slope)).mul(attribute("tone", "float"));
    materials.set(key, mat);
    return mat;
  }
  if (!tile) {
    tile = new TextureLoader().load("/textures/rock-strata.webp");
    tile.wrapS = tile.wrapT = RepeatWrapping;
    tile.anisotropy = 4;
  }
  const [dark, light, coat] = palettes[biome].map(hex => color(hex));
  const mat = new MeshStandardNodeMaterial({ roughness: .94 });
  // Project the same packed height / deposits / cracks tile from three axes.
  // Local projection stays attached to moving pieces. Snow follows gravity.
  const w = pow(abs(normalLocal), vec3(5));
  const p = positionLocal.mul(wall ? vec3(.19,.064,.19) : vec3(.24));
  const rock = texture(tile, p.zy).rgb.mul(w.x)
    .add(texture(tile, p.xz).rgb.mul(w.y))
    .add(texture(tile, p.xy).rgb.mul(w.z))
    .div(w.x.add(w.y).add(w.z));
  const detail = texture(tile, p.xz.add(p.y.mul(.62)).mul(3.75)).rgb;
  const tone = attribute("tone", "float");
  const coverage = attribute("coat", "float");
  const patch = rock.g.sub(.5).mul(biome === "forest" ? 1.8 : .95).add(detail.g.sub(.5).mul(.55));
  const threshold = normalWorld.y.add(patch).add(coverage.mul(1.45));
  const cover = smoothstep(1.22, biome === "winter" ? 1.41 : 1.82, threshold)
    .mul(smoothstep(0, .16, coverage)).mul(biome === "desert" ? .48 : 1);
  const vein = rock.b.mul(detail.b.mul(.4).add(.6));
  const stratum = smoothstep(.16, .86, rock.g.mul(.59).add(rock.r.mul(.41)));
  const base = mix(dark, light, stratum).mul(vein.mul(.83).add(.17))
    .mul(rock.r.mul(1.25).add(.38)).mul(detail.r.add(.5));
  const deposit = coat.mul(detail.g.sub(.5).mul(biome === "winter" ? .15 : .86).add(1));
  mat.colorNode = mix(base, deposit, cover).mul(tone);
  if (wall) {
    const bands = texture(tile, p.xz.mul(1.6).add(p.y.mul(.041))).r;
    const slate = mix(color("#394556"), color("#788896"), bands.mul(.5).add(rock.r.mul(.48)));
    const ledge = smoothstep(1.22, 1.65, threshold).mul(smoothstep(0, .16, coverage));
    mat.colorNode = mix(mix(slate, base, .27), deposit, ledge).mul(tone);
  }
  if (biome === "ice") {
    const sheet = texture(tile, p.xz.mul(.39).add(p.y.mul(.18))).g;
    const bands = texture(tile, vec2(p.x.add(p.z),p.y).mul(vec2(.43,2.8)).add(sheet.mul(.31))).r;
    const frost = sheet.mul(.72).add(bands.mul(.29)).add(rock.g.mul(.14)).sub(.08);
    const ice = mix(dark, color("#73d1e3"), frost).mul(rock.b.mul(.27).add(.79));
    mat.colorNode = mix(ice, coat, cover).mul(tone);
    mat.emissiveNode = ice.mul(.32);
    mat.roughness = .26;
  }

  // Perturb the view normal with the screen gradient of the blended relief,
  // reusing the samples above. Snow fills fine fissures on upward faces.
  const height = rock.r.add(detail.r.mul(.3)).add(vein.mul(.28))
    .mul(mix(float(wall || biome === "ice" ? .009 : .022), float(biome === "winter" ? .002 : .013), cover));
  const dx = positionView.dFdx(), dy = positionView.dFdy();
  const a = dy.cross(normalView), b = normalView.cross(dx);
  const det = dx.dot(a);
  const grad = a.mul(height.dFdx()).add(b.mul(height.dFdy())).mul(det.sign());
  mat.normalNode = normalView.mul(abs(det)).sub(grad).normalize();
  materials.set(key, mat);
  return mat;
}
