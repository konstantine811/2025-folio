// Offline only. Download a BlenderKit model's glTF with the key in .env.local
// (BLENDERKIT_API_KEY, from the BlenderKit add-on) and re-export it for the web
// through Blender: no Draco, WebP textures capped at --tex px, origin at the
// bottom centre (or --centre for hand-held props: origin on the bounds centre).
//
//   node scripts/blenderkit-fetch.mjs <asset_base_id> <out.glb> [--tex 1024] [--centre]
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [baseId, out, ...flags] = process.argv.slice(2);
if (!baseId || !out) throw Error("usage: blenderkit-fetch.mjs <asset_base_id> <out.glb> [--tex 1024] [--centre]");
const tex = Number(flags[flags.indexOf("--tex") + 1]) || 1024;
const centre = flags.includes("--centre");
const key = readFileSync(".env.local", "utf8").match(/^BLENDERKIT_API_KEY=(.+)$/m)?.[1].trim();
if (!key) throw Error("BLENDERKIT_API_KEY is missing from .env.local");
const headers = { Authorization: `Bearer ${key}` };

const search = await (await fetch(`https://www.blenderkit.com/api/v1/search/?query=asset_base_id:${baseId}+asset_type:model`, { headers })).json();
const asset = search.results?.[0];
if (!asset) throw Error("No such asset: " + baseId);
const file = asset.files.find(f => f.fileType === "gltf");
if (!file) throw Error(`${asset.name} has no glTF file; export it from the .blend instead`);
const link = await (await fetch(`${file.downloadUrl}?scene_uuid=${crypto.randomUUID()}`, { headers })).json();
if (!link.filePath) throw Error("Download refused: " + JSON.stringify(link));
const dir = mkdtempSync(join(tmpdir(), "blenderkit-"));
const source = join(dir, "source.glb");
writeFileSync(source, Buffer.from(await (await fetch(link.filePath)).arrayBuffer()));

const script = join(dir, "export.py");
writeFileSync(script, `
import bpy, mathutils
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=${JSON.stringify(source)})
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
points = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
lo = mathutils.Vector([min(p[i] for p in points) for i in range(3)])
hi = mathutils.Vector([max(p[i] for p in points) for i in range(3)])
mid = (lo + hi) / 2
if not ${centre ? "True" : "False"}: mid.z = lo.z
for o in meshes: o.data.transform(mathutils.Matrix.Translation(-mid))
for image in bpy.data.images:
    w, h = image.size
    if max(w, h) > ${tex}:
        s = ${tex} / max(w, h)
        image.scale(max(1, int(w * s)), max(1, int(h * s)))
bpy.ops.export_scene.gltf(filepath=${JSON.stringify(resolve(out))}, export_format='GLB',
    export_draco_mesh_compression_enable=False, export_image_format='WEBP', export_apply=True)
print("SIZE", *(round(v, 3) for v in (hi - lo)))
`);
const log = execFileSync("/Applications/Blender.app/Contents/MacOS/Blender", ["-b", "--factory-startup", "--python", script], { encoding: "utf8" });
console.log(`${asset.name} by ${asset.author.fullName} (${asset.license}) → ${out}`, log.match(/^SIZE.*$/m)?.[0] ?? "");
