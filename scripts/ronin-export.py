"""From the repository root, in Blender 5
blender -b --factory-startup outputs/level-kit/ronin-07.blend --python-exit-code 1 -P scripts/ronin-export.py

Export the fitted mannequin and wardrobe, independent of viewport
visibility and the preview pose. Bring across the game's original loop
samples without re-keying them or including the pilot's geometry.
"""
import json
from pathlib import Path
from struct import pack, unpack_from

import bpy
import numpy as np
from mathutils import Matrix

models = Path("public/3d-models")
rig = bpy.data.objects["HumanRig"]
bones = list(rig.data.bones)
by_name = {b.name: i for i, b in enumerate(bones)}
payload = bytearray()
views, accessors, nodes, meshes, images, textures = [], [], [], [], [], []
y_up = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))


def view(data):
    payload.extend(bytes(-len(payload) % 4))
    views.append(dict(buffer=0, byteOffset=len(payload), byteLength=len(data)))
    payload.extend(data)
    return len(views) - 1


def attribute(rows, fmt, kind, bounds=False):
    values = np.asarray(rows, dtype=fmt)
    item = dict(bufferView=view(values.tobytes()), count=len(values), type=kind,
                componentType={"f": 5126, "H": 5123, "B": 5121}[fmt])
    if bounds:
        item.update(min=values.min(0).tolist(), max=values.max(0).tolist())
    if fmt != "f" and kind != "SCALAR":
        item["normalized"] = True
    accessors.append(item)
    return len(accessors) - 1


def sleeve_delta(rows, bounds=False):
    # Each corrective affects only one elbow. Do not ship the zero
    # displacements of the opposite sleeve, hood and body.
    values = np.asarray(rows, dtype="f")
    changed = np.max(np.abs(values), axis=1) > 1e-5
    indices = np.flatnonzero(changed).astype("H")
    values[~changed] = 0
    if not len(indices):
        return attribute(values, "f", "VEC3", bounds)
    item = dict(count=len(values), type="VEC3", componentType=5126, sparse=dict(
        count=len(indices), indices=dict(bufferView=view(indices.tobytes()), componentType=5123),
        values=dict(bufferView=view(values[indices].tobytes()))))
    if bounds:
        item.update(min=values.min(0).tolist(), max=values.max(0).tolist())
    accessors.append(item)
    return len(accessors) - 1


# Root conversion only. The bone rolls in HumanRig already use the same
# local axes as the animation pack, including the hands and foot IK.
rests = {b.name: y_up @ rig.matrix_world @ b.matrix_local for b in bones}
for b in bones:
    rest = rests[b.name]
    local = rests[b.parent.name].inverted() @ rest if b.parent else rest
    xyz, q, _ = local.decompose()
    node = dict(name=b.name, translation=list(xyz), rotation=[q.x, q.y, q.z, q.w])
    if b.children:
        node["children"] = [by_name[k.name] for k in b.children]
    nodes.append(node)

root = by_name["mixamorig:Hips"]
roots = [root]
skin = dict(skeleton=root, joints=list(range(len(bones))),
            inverseBindMatrices=attribute([m.inverted().transposed() for m in rests.values()], "f", "MAT4"))


def influence(obj, v):
    pairs = sorted(((g.weight, by_name[obj.vertex_groups[g.group].name]) for g in v.groups
                    if g.weight and obj.vertex_groups[g.group].name in by_name), reverse=True)[:4]
    total = sum(w for w, _ in pairs)
    assert total > 0, (obj.name, v.index)
    pairs += [(0, 0)] * (4 - len(pairs))
    weights = [round(w * 255 / total) for w, _ in pairs]
    weights[0] += 255 - sum(weights)
    return [i if w else 0 for (_, i), w in zip(pairs, weights)], weights


def garment(obj):
    name, mesh = obj["ronin_part"], obj.data
    uv = mesh.uv_layers["Tailored"].data
    fit = mesh.shape_keys and next((key for key in mesh.shape_keys.key_blocks
                                    if key.name in ("WithoutHaori", "UnderHaori")), None)
    to_world = y_up @ obj.matrix_world
    normal = to_world.to_3x3().inverted().transposed()
    mesh.calc_loop_triangles()
    smooth = mesh.corner_normals if mesh.has_custom_normals else None
    seen, index = {}, []
    pos, normals, st, joints, weights, changes = [], [], [], [], [], []
    for tri in mesh.loop_triangles:
        for loop in tri.loops:
            i = mesh.loops[loop].vertex_index
            u, v = uv[loop].uv
            pair = tuple(round(min(1, max(0, k)) * 65535) for k in (u, 1-v))
            key = (i, pair)
            if key not in seen:
                seen[key] = len(pos)
                vertex = mesh.vertices[i]
                pos.append(to_world @ vertex.co)
                direction = smooth[loop].vector if smooth is not None else vertex.normal
                normals.append((normal @ direction).normalized())
                st.append(pair)
                j, w = influence(obj, vertex)
                joints.append(j)
                weights.append(w)
                if fit:
                    changes.append(to_world.to_3x3() @ (fit.data[i].co - vertex.co))
            index.append(seen[key])
    assert len(pos) < 65536
    attrs = dict(POSITION=attribute(pos, "f", "VEC3", True),
                 NORMAL=attribute(normals, "f", "VEC3"),
                 TEXCOORD_0=attribute(st, "H", "VEC2"),
                 JOINTS_0=attribute(joints, "B", "VEC4"),
                 WEIGHTS_0=attribute(weights, "B", "VEC4"))
    del accessors[attrs["JOINTS_0"]]["normalized"]
    if "GatherAO" in mesh.attributes:
        ao = mesh.attributes["GatherAO"].data
        attrs["COLOR_0"] = attribute([[round(255 * ao[i].value)] * 3 + [255] for i, _ in seen], "B", "VEC4")
    finish = obj.get("ronin_finish", "Linen")
    primitive = dict(attributes=attrs, indices=attribute(index, "H", "SCALAR"),
                     material={"Linen": 0, "Graphite": 1, "Shell": 2}[finish])
    part = dict(name=name, primitives=[primitive])
    if fit:
        primitive["targets"] = [dict(POSITION=attribute(changes, "f", "VEC3", True))]
        part.update(weights=[0], extras=dict(targetNames=[fit.name]))
    if name == "Haori" and mesh.shape_keys:
        names = ["FlexLeft", "FlexRight"]
        primitive["targets"] = []
        for target in names:
            key = mesh.shape_keys.key_blocks[target]
            bent = np.array(key.normals_vertex_get()).reshape(-1, 3)
            delta = [to_world.to_3x3() @ (key.data[i].co - mesh.vertices[i].co) for i, _ in seen]
            turned = np.asarray([bent[i] for i, _ in seen]) @ np.asarray(normal).T
            turned /= np.maximum(1e-8, np.linalg.norm(turned, axis=1, keepdims=True))
            primitive["targets"].append(dict(POSITION=sleeve_delta(delta, True),
                                             NORMAL=sleeve_delta(turned - np.asarray(normals))))
        part.update(weights=[0] * len(names), extras=dict(targetNames=names))
    roots.append(len(nodes))
    nodes.append(dict(name=name, mesh=len(meshes), skin=0))
    meshes.append(part)


for child in sorted(rig.children, key=lambda o: o.name):
    if child.get("ronin_part"):
        garment(child)

for key in ("Linen", "Finish", "Weave", "Graphite", "Glaze", "Shell", "Twill"):
    pixels = bpy.data.images["Ronin · " + key].packed_file.data
    assert pixels[8:12] == b"WEBP"
    textures.append(dict(extensions={"EXT_texture_webp": dict(source=len(images))}))
    images.append(dict(name=key, mimeType="image/webp", bufferView=view(pixels)))
canvas = dict(name="Ronin · canvas", doubleSided=True,
                pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicRoughnessTexture=dict(index=1)),
                emissiveFactor=[.055, .055, .062], emissiveTexture=dict(index=0), normalTexture=dict(index=2, scale=.73))
graphite = dict(name="Ronin · graphite and smoked glass",
                pbrMetallicRoughness=dict(baseColorTexture=dict(index=3), metallicRoughnessTexture=dict(index=4)))

# The stitched trim and the lining share the shell UVs. All panels are
# one skinned draw, with the same material in the wardrobe and in Play.
shell = dict(name="Ronin · cotton twill", doubleSided=True,
             pbrMetallicRoughness=dict(baseColorTexture=dict(index=5), metallicFactor=0, roughnessFactor=.89),
             normalTexture=dict(index=6, scale=.48),
             emissiveFactor=[.047, .047, .051], emissiveTexture=dict(index=5))

src = (models / "obrii/pilot.glb").read_bytes()
size, = unpack_from("<I", src, 12)
pilot = json.loads(src[20:20 + size])
binary = src[28 + size:]
copied = {}


def track(i):
    if i not in copied:
        a = pilot["accessors"][i].copy()
        old = pilot["bufferViews"][a["bufferView"]]
        off = old.get("byteOffset", 0)
        a["bufferView"] = view(binary[off:off + old["byteLength"]])
        if "byteStride" in old:
            views[-1]["byteStride"] = old["byteStride"]
        copied[i] = len(accessors)
        accessors.append(a)
    return copied[i]


animations = []
for clip in pilot["animations"]:
    channels, samplers = [], []
    for c in clip["channels"]:
        name = pilot["nodes"][c["target"]["node"]]["name"]
        if name in ("mixamorig:LeftLegBend", "mixamorig:RightLegBend"):
            continue  # Helper joints of the pilot's suit only.
        s = clip["samplers"][c["sampler"]]
        channels.append(dict(sampler=len(samplers), target=dict(node=by_name[name], path=c["target"]["path"])))
        samplers.append({**s, "input": track(s["input"]), "output": track(s["output"])})
    animations.append(dict(name=clip["name"], channels=channels, samplers=samplers))

payload.extend(bytes(-len(payload) % 4))
doc = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=roots)], nodes=nodes,
           buffers=[dict(byteLength=len(payload))], bufferViews=views, accessors=accessors,
           skins=[skin], meshes=meshes, materials=[canvas, graphite, shell], images=images, textures=textures,
           extensionsUsed=["EXT_texture_webp"], extensionsRequired=["EXT_texture_webp"], animations=animations)
header = json.dumps(doc, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
target = models / "ronin" / "human.glb"
target.parent.mkdir(exist_ok=True)
target.write_bytes(pack("<4sIII4s", b"glTF", 2, 28+len(payload)+len(header), len(header), b"JSON")
                   + header + pack("<I4s", len(payload), b"BIN\0") + payload)
print(target, target.stat().st_size, len(bones), "bones,", len(meshes), "meshes,", len(animations), "clips")
