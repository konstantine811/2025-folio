"""Blender 5, from the repository root:
blender -b --factory-startup outputs/level-kit/viter.blend --python-exit-code 1 -P scripts/viter-export.py

Export the Scout layers, then bind the fitted Tripo wardrobe and body.
Requires Node with the project dependencies and cwebp on PATH.
Keep the original Mixamo samples (including the fingers) and bind matrices.
"""
import json
import math
import subprocess
import tempfile
from pathlib import Path
from struct import pack, unpack_from

import bpy
import numpy as np
from mathutils import Euler, Matrix
from mathutils.kdtree import KDTree

models = Path("public/3d-models")
source = (models / "ronin/human.glb").read_bytes()
size, = unpack_from("<I", source, 12)
rig = json.loads(source[20:20+size])
binary = memoryview(source)[28+size:]
skin = rig["skins"][0]
bones = {rig["nodes"][i]["name"]: j for j, i in enumerate(skin["joints"])}
nodes = rig["nodes"][:len(bones)]
assert skin["joints"] == list(range(len(nodes)))
roots = [skin["skeleton"]]
payload, views, attributes, meshes = bytearray(), [], [], []
copied = {}


def write(data, attr):
    payload.extend(bytes(-len(payload) % 4))
    attr.update(bufferView=len(views))
    views.append(dict(buffer=0, byteOffset=len(payload), byteLength=len(data)))
    payload.extend(data)
    attributes.append(attr)
    return len(attributes)-1


def keep(i):
    if i not in copied:
        attr = rig["accessors"][i].copy()
        view = rig["bufferViews"][attr["bufferView"]]
        start = view.get("byteOffset", 0)
        copied[i] = write(binary[start:start+view["byteLength"]], attr)
    return copied[i]


skin["inverseBindMatrices"] = keep(skin["inverseBindMatrices"])
for clip in rig["animations"]:
    for sampler in clip["samplers"]:
        for name in ("input", "output"):
            sampler[name] = keep(sampler[name])


def stream(values, fmt, kind, bounds=False, unit=False):
    rows = np.array(values, dtype=fmt)
    attr = dict(componentType={"f": 5126, "H": 5123, "B": 5121}[fmt], count=len(rows), type=kind)
    if bounds:
        attr.update(min=rows.min(0).tolist(), max=rows.max(0).tolist())
    if unit:
        attr.update(normalized=True)
    return write(rows.tobytes(), attr)


def weights(obj, vertex, height):
    pairs = sorted(((g.weight, bones[obj.vertex_groups[g.group].name]) for g in vertex.groups
                    if g.weight and obj.vertex_groups[g.group].name in bones), reverse=True)[:4]
    assert pairs, (obj.name, vertex.index)
    # Match the Tripo waistband when combining clothes from the two outfits.
    if obj["surface"] in ("FieldLegs", "Suit", "FieldBelt"):
        pull = min(1., max(0., (height - .99) / .055), max(0., (1.25 - height) / .08))
        if obj["surface"] == "FieldBelt":
            pull = 1.
        if pull:
            w = {index: value * (1 - pull) for value, index in pairs}
            for bone, value in (("Hips", .61), ("Spine", .39)):
                i = bones["mixamorig:" + bone]
                w[i] = w.get(i, 0) + pull * value
            pairs = sorted(((v, i) for i, v in w.items() if v), reverse=True)[:4]
    pairs += [(0, 0)] * (4-len(pairs))
    total = sum(w for w, _ in pairs)
    quantized = [round(w / total * 255) for w, _ in pairs]
    quantized[0] += 255 - sum(quantized)
    return tuple(j for _, j in pairs), tuple(quantized)


y_up = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
# The handmade Scout outfit and the four leather blade loops are still
# used. The Tripo meshes supply the body and the rest of the wardrobe.
surfaces = ("Cuffs", "FieldBelt", "FieldLegs", "Suit", "Vest", "Keepers")
materials = [dict(name="Paint", doubleSided=True,
                  pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=1))]


def on_strap(point):
    x, y, z = point
    return (.032 < abs(x) < .155 and z < -.357 and
            min(abs(y - 1.246), abs(y - 1.384)) < .0145)


for name in surfaces:
    surface = "Pack" if name == "Keepers" else name
    table, index = {}, []
    for obj in sorted(bpy.context.scene.objects, key=lambda o: o.name):
        if obj.get("surface") != surface:
            continue
        mesh = obj.data
        mesh.calc_loop_triangles()
        colors = mesh.color_attributes["Paint"].data
        m = y_up @ obj.matrix_world
        normal = m.to_3x3().inverted().transposed()
        points = []
        for v in mesh.vertices:
            point = tuple(m @ v.co)
            points.append((point, *weights(obj, v, point[1])))
        for tri in mesh.loop_triangles:
            if name == "Keepers" and not all(on_strap(points[v][0]) for v in tri.vertices):
                continue
            flat = tuple((normal @ tri.normal).normalized())
            if not any(flat):
                continue
            for v, loop in zip(tri.vertices, tri.loops):
                rgb = tuple(round(x*65535) for x in colors[loop].color[:3]) + (65535,)
                n = flat
                if mesh.polygons[tri.polygon_index].use_smooth:
                    vertex_normal = mesh.corner_normals[loop].vector if mesh.has_custom_normals else mesh.vertices[v].normal
                    if vertex_normal.length_squared:
                        n = tuple((normal @ vertex_normal).normalized())
                key = (*points[v], n, rgb)
                index.append(table.setdefault(key, len(table)))
    assert 0 < len(table) < 65536, name
    positions, joints, amounts, normals, colors = zip(*table)
    attrs = dict(POSITION=stream(positions, "f", "VEC3", bounds=True),
                 JOINTS_0=stream(joints, "B", "VEC4"),
                 WEIGHTS_0=stream(amounts, "B", "VEC4", unit=True),
                 NORMAL=stream(normals, "f", "VEC3"),
                 COLOR_0=stream(colors, "H", "VEC4", unit=True))
    roots.append(len(nodes))
    nodes.append(dict(name=name, mesh=len(meshes), skin=0))
    meshes.append(dict(name=name, primitives=[dict(attributes=attrs, indices=stream(index, "H", "SCALAR"), material=0)]))
    print(name, len(index)//3, "triangles")

payload.extend(bytes(-len(payload) % 4))
doc = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=roots)], nodes=nodes,
           skins=[skin], animations=rig["animations"], materials=materials, meshes=meshes,
           accessors=attributes, bufferViews=views, buffers=[dict(byteLength=len(payload))])
header = json.dumps(doc, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
out = models / "viter" / "viter.glb"
out.parent.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as temp:
    base = Path(temp) / "scout.glb"
    base.write_bytes(pack("<4sIII4s", b"glTF", 2, 28+len(header)+len(payload), len(header), b"JSON")
                     + header + pack("<I4s", len(payload), b"BIN\0") + payload)
    subprocess.run(["node", "scripts/viter-tripo-export.mjs", str(base), str(out)], check=True)

# Supply an editable copy of exactly what Play loads, including the hidden
# alternative pieces and actions. Leave the high-resolution originals intact.
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(out.resolve()), merge_vertices=False)
scene = bpy.context.scene
armature = next(o for o in scene.objects if o.type == "ARMATURE")
for action in bpy.data.actions:
    action.use_fake_user = True
idle = bpy.data.actions["Idle"]
armature.animation_data.action = idle
armature.animation_data.action_slot = idle.slots[0]
scene.frame_start, scene.frame_end = map(round, idle.frame_range)
scene.frame_set(scene.frame_start)
bpy.ops.object.select_all(action="DESELECT")
armature.name = "ViterRig"
armature.select_set(True)
bpy.context.view_layer.objects.active = armature

# Mirror the nine game slots. Zero removes the item, one selects Traveller,
# and two selects Scout where a second model exists.
slots = {"head": 1, "neck": 1, "body": 2, "hands": 2, "waist": 2, "hip": 1, "back": 1, "legs": 2, "feet": 1}
for slot, limit in slots.items():
    armature[slot] = 1
    hint = "0 — зняти, 1 — Мандрівник" + (", 2 — Розвідник" if limit == 2 else "")
    armature.id_properties_ui(slot).update(min=0, max=limit, default=1, description=hint)


def drive(obj, path, expr):
    driver = obj.driver_add(path).driver
    for slot in slots:
        if slot not in expr:
            continue
        var = driver.variables.new()
        var.name = slot
        var.type = "SINGLE_PROP"
        var.targets[0].id = armature
        var.targets[0].data_path = f'["{slot}"]'
    driver.expression = expr


visible = {
    "Headset": "head", "Scarf": "neck", "Tunic": "body == 1", "Vest": "body == 2",
    "Arms": "body != 2", "Torso": "body != 2", "Suit": "body == 2", "UpperArms": "body == 0",
    "Guards": "hands", "Cuffs": "hands == 2", "Palms": "hands == 0",
    "Belt": "waist == 1", "FieldBelt": "waist == 2",
    "Mantle": "hip", "Pack": "back", "Keepers": "back", "ShoulderStraps": "back", "Trousers": "legs == 1",
    "FieldLegs": "legs == 2", "BareLegs": "legs == 0", "Boots": "feet", "Feet": "feet == 0",
}
for obj in scene.objects:
    condition = visible.get(obj.name.removesuffix("Lining"))
    if condition:
        for prop in ("hide_viewport", "hide_render"):
            drive(obj, prop, f"not ({condition})")

pack_keys = {"WithoutCape": "hip == 0 and body != 0", "WithoutOuterwear": "hip == 0 and body == 0",
             "CapeOnly": "hip == 1 and body == 0"}
shoulders = {"TunicOnly": "body == 1 and hip == 0", "CapeOnly": "body == 0 and hip == 1",
             "BodyOnly": "body == 0 and hip == 0", "Vest": "body == 2 and hip == 1",
             "VestOnly": "body == 2 and hip == 0"}
fabric = {"Unbelted": "waist == 0", "SingleLayer": "waist != 0 and (body != 1 or legs != 1)"}
for name, rules in {
    "Tunic": fabric, "TunicLining": fabric, "Trousers": fabric, "TrousersLining": fabric,
    "Pack": {**pack_keys, "WithoutScarf": "neck == 0"}, "Keepers": pack_keys,
    "FieldLegs": {"Cinched": "waist == 1"},
    "Vest": {"Tucked": "body == 2 and hands != 0"},
    "Belt": {"TunicOnly": "body == 1 and legs == 0", "TrousersOnly": "body != 1 and legs == 1",
             "BodyOnly": "body != 1 and legs == 0"},
    "Mantle": {"BodyOnly": "body == 0"},
    "ShoulderStraps": shoulders,
    "Scarf": {**shoulders, "Loose": "0 if back else (1 if body else 0.22)"},
}.items():
    for key, expression in rules.items():
        drive(scene.objects[name].data.shape_keys.key_blocks[key], "value", expression)

# Blender omits custom glTF VEC2 point attributes. Match by position since
# the importer can reorder vertices when merging UV seams.
game = out.read_bytes()
size, = unpack_from("<I", game, 12)
data = json.loads(game[20:20+size])
hair = bpy.data.objects["Hair"].data
attrs = next(m for m in data["meshes"] if m["name"] == "Hair")["primitives"][0]["attributes"]


def array(name, dtype, dim):
    attr = data["accessors"][attrs[name]]
    view = data["bufferViews"][attr["bufferView"]]
    return np.frombuffer(game, dtype, attr["count"] * dim, 28 + size + view["byteOffset"]).reshape(-1, dim)


points = array("POSITION", "<f4", 3)
guide = KDTree(len(points))
for i, (x, y, z) in enumerate(points):
    guide.insert((x, -z, y), i)
guide.balance()
hits = [guide.find(v.co) for v in hair.vertices]
assert max(d for _, _, d in hits) < .00001
values = array("_LOCK", "<u2", 2)[[i for _, i, _ in hits]]
hair.attributes.new("Lock", "INT", "POINT").data.foreach_set("value", values[:, 0].astype(np.int32))
hair.attributes.new("Bend", "FLOAT", "POINT").data.foreach_set("value", values[:, 1].astype(np.float32) / 65535)
for image in bpy.data.images:
    if image.source == "FILE" and not image.packed_file:
        image.pack()
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type != "VIEW_3D":
            continue
        view = area.spaces.active
        view.overlay.show_overlays = False
        view.shading.type = "MATERIAL"
        view.shading.studiolight_background_alpha = 0
        view.shading.studiolight_intensity = .92
        view.region_3d.view_rotation = Euler((math.pi/2, 0, -.31)).to_quaternion()
        view.region_3d.view_location = (0, 0, .95)
        view.region_3d.view_distance = 2.8
        view.region_3d.view_perspective = "ORTHO"
scene.view_settings.view_transform = "Standard"
file = str(Path("outputs/level-kit/viter-tripo/viter-play.blend").resolve())
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=file, compress=True)
bpy.ops.wm.open_mainfile(filepath=file)
assert len(bpy.data.actions) == 6 and len(bpy.data.armatures[0].bones) == 65
assert [tuple(i.size) for i in bpy.data.images if i.packed_file] == [(2048, 2048)] * 3
assert len(bpy.data.objects["Scarf"].data.shape_keys.key_blocks) == 7
assert len(bpy.data.objects["ShoulderStraps"].data.shape_keys.key_blocks) == 6
rig = bpy.data.objects["ViterRig"]
assert rig.animation_data.action.name == "Idle"
assert bpy.data.objects["Vest"].hide_viewport and not bpy.data.objects["Tunic"].hide_viewport
assert bpy.data.objects["Palms"].hide_viewport and not bpy.data.objects["Guards"].hide_viewport
rig["body"] = 0
rig.update_tag()
bpy.context.view_layer.update()
assert bpy.data.objects["Mantle"].data.shape_keys.key_blocks["BodyOnly"].value == 1
for name in ("Scarf", "ShoulderStraps", "Pack", "Keepers"):
    assert bpy.data.objects[name].data.shape_keys.key_blocks["CapeOnly"].value == 1
for slot in slots:
    rig[slot] = 0
rig.update_tag()
bpy.context.view_layer.update()
assert not bpy.data.objects["BareLegs"].hide_viewport and bpy.data.objects["TunicLining"].hide_viewport
assert not bpy.data.objects["Palms"].hide_viewport and bpy.data.objects["Guards"].hide_viewport
assert bpy.data.objects["Scarf"].data.shape_keys.key_blocks["BodyOnly"].value == 1
assert abs(bpy.data.objects["Scarf"].data.shape_keys.key_blocks["Loose"].value - .22) < 1e-6
assert bpy.data.objects["ShoulderStraps"].hide_viewport
for name in ("Tunic", "TunicLining", "Trousers", "TrousersLining"):
    assert bpy.data.objects[name].data.shape_keys.key_blocks["Unbelted"].value == 1
print("Reopened and checked wardrobe", file)
