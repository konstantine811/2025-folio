// Finish of the materials Blender exported for the post. Usage: node scripts/redwall-post.mjs <out dir>
import { readFileSync } from "node:fs";
import { readGlb, writeGlb } from "./glb-pack.mjs";
const LOOK = { // colour, roughness, metalness, glow
  concrete: [[.68, .8, .92], .95, 0], inner: [[.55, .55, .55], .95, 0], plaster: [[.95, .95, .95], .95, 0], room: [[.5, .5, .47], .95, 0], floor: [[1, 1, 1], .8, 0], plate: [[.9, .9, .9], .6, .4],
  roof: [[.6, .62, .65], .6, .4], red: [[.95, .55, .5], .75, .1], boards: [[.5, .5, .5], .85, 0], shutter: [[.6, .65, .7], .6, .3], steel: [[.075, .08, .088], .65, .4],
  snow: [[.82, .87, .93], .95, 0], dark: [[.02, .021, .024], .7, .2], glass: [[.5, .25, .07], .5, 0, [1, .44, .1]], warm: [[.5, .18, .06], .5, 0, [1, .26, .07]],
};
for (const name of ["post-shell", "post-trim"]) {
  const file = `${process.argv[2]}/${name}.glb`, { doc, views } = readGlb(file);
  for (const m of doc.materials) {
    const [colour, rough, metal, glow] = LOOK[m.name];
    Object.assign(m.pbrMetallicRoughness ??= {}, { baseColorFactor: [...colour, 1], roughnessFactor: rough, metallicFactor: metal });
    if (glow) { m.emissiveFactor = glow; (m.extensions ??= {}).KHR_materials_emissive_strength = { emissiveStrength: 1.5 }; doc.extensionsUsed = [...new Set([...(doc.extensionsUsed ?? []), "KHR_materials_emissive_strength"])]; }
    m.doubleSided = false;
  }
  writeGlb(file, doc, views);
  console.log(name, (readFileSync(file).length / 1024).toFixed(0), "KB");
}
