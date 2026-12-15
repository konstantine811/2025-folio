"""Pack the web deck's three material sheets into a copy of the original Blender model."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy

root = Path(__file__).resolve().parents[2]
folder = root / "outputs/obrii/three"
source = folder / "Obrii-03-Glazing.blend"
target = folder / "Obrii-03-Guide.blend"
if not bpy.app.background or Path(bpy.data.filepath) != source:
    raise RuntimeError("Run Blender in background mode with Obrii-03-Glazing.blend")

glb = (root / "public/3d-models/obrii/deck.glb").read_bytes()
end = 20 + int.from_bytes(glb[12:16], "little")
doc = json.loads(glb[20:end])
primary = doc["asset"]["extras"]["primary"]
prefixes = ["OBRII    •    paint", "Crew deck • Botany", "Crew deck   •   Enamel"]
packed = {}
with TemporaryDirectory() as tmp:
    for index, (prefix, image) in enumerate(zip(prefixes, doc["images"], strict=True)):
        original, = (i for i in bpy.data.images if i.name.startswith(prefix))
        name = original.name
        view = doc["bufferViews"][image["bufferView"]]
        start = end + 8 + view["byteOffset"]
        packed[name] = glb[start:start + view["byteLength"]]
        ext = "png" if image["mimeType"] == "image/png" else "jpg"
        path = Path(tmp) / f"Obrii-folio-{index}.{ext}"
        path.write_bytes(packed[name])
        replacement = bpy.data.images.load(str(path), check_existing=False)
        assert tuple(original.size) == tuple(replacement.size)
        replacement.colorspace_settings.name = original.colorspace_settings.name
        replacement.alpha_mode = original.alpha_mode
        replacement.pack()
        replacement.filepath_raw = "//" + path.name
        original.user_remap(replacement)
        bpy.data.images.remove(original)
        replacement.name = name

# Use warm cabin lamps and soft reflected daylight on the gallery metal.
# Blue accents live in the painted details and control panels.
for lamp in bpy.data.lights:
    r, g, b = lamp.color
    if r > b:
        lamp.color = (1.0, .88, .67)
    elif b > 1.6 * r:
        lamp.color = (.72, .88, .84)
    else:
        lamp.color = (.91, .94, .89)

# Match the bridge in the web scene. In Blender +Y points toward the bow.
retired = [o for o in bpy.context.scene.objects if o.get("Web zone") == "Surveyors"]
assert len(retired) == 2
for obj in retired:
    bpy.data.objects.remove(obj, do_unlink=True)
before = set(bpy.context.scene.objects)
bpy.ops.import_scene.gltf(filepath=str(root / "public/3d-models/obrii/pik.glb"))
guide = set(bpy.context.scene.objects) - before
rig, = (o for o in guide if o.type == "ARMATURE")
rig.name = "PIK • rig"
group = bpy.data.objects.new("PIK • bridge", None)
bpy.context.scene.collection.objects.link(group)
for obj in guide:
    if obj.parent is None:
        obj.parent = group
group.location = (2.54, 48.39, 0)
group.rotation_euler.z = -1.1
bpy.context.view_layer.update()
bpy.context.scene["Portfolio accent"] = primary
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True, relative_remap=False)
bpy.ops.wm.open_mainfile(filepath=str(target), load_ui=False)
for name, payload in packed.items():
    assert bpy.data.images[name].packed_file.data == payload, name
assert all(i.packed_file for i in bpy.data.images if i.source == "FILE")
assert len(bpy.data.objects["PIK • rig"].data.bones) == 10
assert not any(o.get("Web zone") == "Surveyors" for o in bpy.context.scene.objects)
print("Verified packed portfolio materials", primary, len(packed), "lights", len(bpy.data.lights))
