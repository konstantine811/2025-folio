"""Run from the repo root with Blender 5
blender --background --factory-startup outputs/level-kit/arah-wardrobe.blend --python-exit-code 1 --python scripts/arah-wardrobe.py

Export bind-space wardrobe slots while preserving Obrii's actual portrait,
joint order, inverse bind matrices and animation data without re-sampling.
"""
import json
from pathlib import Path
from struct import pack, unpack_from

import bpy

models = Path("public/3d-models")
source = (models / "obrii/pilot.glb").read_bytes()
json_size, = unpack_from("<I", source, 12)
original = json.loads(source[20:20 + json_size])
binary = source[28 + json_size:]
payload = bytearray()
views, accessors, meshes = [], [], []


def view(data):
    payload.extend(bytes(-len(payload) % 4))
    views.append(dict(buffer=0, byteOffset=len(payload), byteLength=len(data)))
    payload.extend(data)
    return len(views) - 1


def accessor(rows, fmt, component, kind, normalized=False, bounds=False):
    item = dict(bufferView=view(b"".join(pack("<" + fmt, *row) for row in rows)),
                componentType=component, count=len(rows), type=kind)
    if normalized:
        item["normalized"] = True
    if bounds:
        item["min"] = list(map(min, zip(*rows)))
        item["max"] = list(map(max, zip(*rows)))
    accessors.append(item)
    return len(accessors) - 1


copied = {}


def copy_view(index):
    item = original["bufferViews"][index]
    start = item.get("byteOffset", 0)
    dest = view(binary[start:start + item["byteLength"]])
    if "byteStride" in item:
        views[dest]["byteStride"] = item["byteStride"]
    return dest


def copy_accessor(index):
    if index not in copied:
        item = original["accessors"][index].copy()
        item["bufferView"] = copy_view(item["bufferView"])
        copied[index] = len(accessors)
        accessors.append(item)
    return copied[index]


# Preserve only the skeleton and head. The helmet, ports and body of the
# ship model have no place in the field download.
src_nodes = original["nodes"]
skin = original["skins"][0]
joint_ids = {src_nodes[i]["name"]: j for j, i in enumerate(skin["joints"])}
portrait = next(i for i, n in enumerate(src_nodes) if n["name"] == "Portrait")
kept = sorted([*skin["joints"], portrait])
remap = {old: new for new, old in enumerate(kept)}
nodes = [src_nodes[i].copy() for i in kept]
for n in nodes:
    if "children" in n:
        n["children"] = [remap[i] for i in n["children"] if i in remap]
skin["joints"] = [remap[i] for i in skin["joints"]]
skin["skeleton"] = remap[skin["skeleton"]]
skin["inverseBindMatrices"] = copy_accessor(skin["inverseBindMatrices"])
roots = [skin["skeleton"]]
for clip in original["animations"]:
    for sampler in clip["samplers"]:
        for field in ("input", "output"):
            sampler[field] = copy_accessor(sampler[field])
    for channel in clip["channels"]:
        target = channel["target"]
        target["node"] = remap[target["node"]]

head = original["meshes"][src_nodes[portrait]["mesh"]]
prim = head["primitives"][0]
# Keep the original positions, UVs and neckline. Only the field portrait's
# topology changes where the solid whiskers give way to the cards.
portrait_mesh = bpy.data.objects["Portrait"].data
portrait_mesh.calc_loop_triangles()
assert len(portrait_mesh.vertices) == original["accessors"][prim["attributes"]["POSITION"]]["count"]
prim["indices"] = accessor([(i,) for tri in portrait_mesh.loop_triangles for i in tri.vertices],
                           "H", 5123, "SCALAR")
prim["attributes"] = {k: copy_accessor(i) for k, i in prim["attributes"].items()}
face = original["materials"][prim["material"]]
base_color = face["pbrMetallicRoughness"]["baseColorTexture"]
image = original["images"][original["textures"][base_color["index"]]["source"]]
image["bufferView"] = copy_view(image["bufferView"])
base_color["index"] = prim["material"] = nodes[remap[portrait]]["mesh"] = 0
meshes.append(head)
images, textures = [image], [dict(source=0)]
for name in ("Twill", "Surface", "Relief"):
    pixels = bpy.data.images["Arah • " + name].packed_file.data
    assert pixels[8:12] == b"WEBP"
    textures.append(dict(extensions={"EXT_texture_webp": dict(source=len(images))}))
    images.append(dict(bufferView=view(pixels), mimeType="image/webp", name=name))

# A small amount of sand bounce on the backlit side of the coat. Use the
# same albedo sampler so the weave remains visible in the pilot's shadow.
finish = dict(name="Arah • Field kit", doubleSided=True,
              normalTexture=dict(index=3, scale=.87),
              emissiveTexture=dict(index=1), emissiveFactor=[.085, .075, .065],
              pbrMetallicRoughness=dict(metallicRoughnessTexture=dict(index=2),
                                        baseColorTexture=dict(index=1)))


# A piece made from a separate model keeps its own colour, surface and relief
# maps. Its `arah_maps` property names them: "Arah • <name> Colour" and so on.
kits = {}


def kit(name):
    if name not in kits:
        index = []
        for part in ("Colour", "Surface", "Relief"):
            pixels = bpy.data.images[f"Arah • {name} {part}"].packed_file.data
            assert pixels[8:12] == b"WEBP"
            index.append(len(textures))
            textures.append(dict(extensions={"EXT_texture_webp": dict(source=len(images))}))
            images.append(dict(bufferView=view(pixels), mimeType="image/webp", name=f"{name} {part}"))
        kits[name] = 3 + len(kits), dict(
            name="Arah • " + name, doubleSided=True, normalTexture=dict(index=index[2]),
            pbrMetallicRoughness=dict(baseColorTexture=dict(index=index[0]),
                                      metallicRoughnessTexture=dict(index=index[1])))
    return kits[name][0]


def unorm(v, maximum=255):
    return round(max(0, min(1, v)) * maximum)


def influences(vertex, obj):
    pairs = sorted(((g.weight, joint_ids[obj.vertex_groups[g.group].name]) for g in vertex.groups
                    if g.weight > 0), reverse=True)[:4]
    total = sum(w for w, _ in pairs)
    assert total > 0, (obj.name, vertex.index)
    pairs.extend([(0, 0)] * (4 - len(pairs)))
    weights = [unorm(w / total) for w, _ in pairs]
    weights[0] += 255 - sum(weights)
    return tuple(j for _, j in pairs), tuple(weights)


def y_up(p):
    return p.x, p.z, -p.y


def export_facial_hair(obj):
    # One UV per vertex. Keep the silhouette strips first so the middle LOD
    # only changes the draw range of this same mesh.
    mesh = obj.data
    mesh.calc_loop_triangles()
    uv = mesh.uv_layers["Fiber"].data
    coords = [None] * len(mesh.vertices)
    for loop in mesh.loops:
        u, v = uv[loop.index].uv
        coords[loop.vertex_index] = (unorm(u, 65535), unorm(1 - v, 65535))
    attributes = dict(
        POSITION=accessor([y_up(v.co) for v in mesh.vertices], "3f", 5126, "VEC3", bounds=True),
        NORMAL=accessor([y_up(v.normal) for v in mesh.vertices], "3f", 5126, "VEC3"),
        TEXCOORD_0=accessor(coords, "2H", 5123, "VEC2", normalized=True),
        COLOR_0=accessor([tuple(unorm(c) for c in v.color) for v in mesh.color_attributes["Tint"].data],
                         "4B", 5121, "VEC4", normalized=True))
    indices = accessor([(i,) for tri in mesh.loop_triangles for i in tri.vertices], "H", 5123, "SCALAR")
    pixels = bpy.data.images["Arah • Fibers"].packed_file.data
    textures.append(dict(extensions={"EXT_texture_webp": dict(source=len(images))}))
    images.append(dict(bufferView=view(pixels), mimeType="image/webp", name="Fibers"))
    nodes[remap[portrait]].setdefault("children", []).append(len(nodes))
    nodes.append(dict(name="FacialHair", mesh=len(meshes), extras=dict(silhouette=obj["silhouette"])))
    meshes.append(dict(primitives=[dict(attributes=attributes, indices=indices, material=2)]))
    return dict(name="Arah • Facial hair", doubleSided=True, alphaMode="BLEND",
                pbrMetallicRoughness=dict(baseColorTexture=dict(index=len(textures) - 1),
                                         metallicFactor=0, roughnessFactor=.85))


def export_part(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    colors = mesh.color_attributes["Wear"].data
    uv = mesh.uv_layers["Tailored"].data
    existing, indices = {}, []
    pos, normal, texcoord, tint, joints, weights = [], [], [], [], [], []
    # Split only at UV seams, hard edges or changes of material.
    for tri in mesh.loop_triangles:
        for loop in tri.loops:
            vi = mesh.loops[loop].vertex_index
            vertex = mesh.vertices[vi]
            n = y_up(mesh.corner_normals[loop].vector)
            u, v = uv[loop].uv
            st = unorm(u, 65535), unorm(1 - v, 65535)
            color = tuple(unorm(c) for c in colors[loop].color)
            key = vi, n, st, color
            if key not in existing:
                existing[key] = len(pos)
                pos.append(y_up(vertex.co))
                normal.append(n)
                texcoord.append(st)
                tint.append(color)
                j, w = influences(vertex, obj)
                joints.append(j)
                weights.append(w)
            indices.append((existing[key],))
    attributes = dict(
        POSITION=accessor(pos, "3f", 5126, "VEC3", bounds=True),
        NORMAL=accessor(normal, "3f", 5126, "VEC3"),
        TEXCOORD_0=accessor(texcoord, "2H", 5123, "VEC2", normalized=True),
        COLOR_0=accessor(tint, "4B", 5121, "VEC4", normalized=True),
        JOINTS_0=accessor(joints, "4B", 5121, "VEC4"),
        WEIGHTS_0=accessor(weights, "4B", 5121, "VEC4", normalized=True))
    idx = accessor(indices, "H", 5123, "SCALAR")
    name = obj["arah_slot"]
    roots.append(len(nodes))
    nodes.append(dict(name=name, mesh=len(meshes), skin=0))
    material = kit(obj["arah_maps"]) if "arah_maps" in obj else 1
    meshes.append(dict(name=name, primitives=[dict(indices=idx, material=material, attributes=attributes)]))
    print(name, len(pos), "vertices,", len(indices)//3, "triangles")


slots = {"Tunic", "Sleeves", "Trousers", "Gloves", "Boots", "Hood", "Scarf",
         "Harness", "Belt", "Bracers", "Greaves", "Drape"}
wardrobe = [ob for ob in bpy.context.scene.objects if "arah_slot" in ob]
assert len(wardrobe) == len(slots) and {ob["arah_slot"] for ob in wardrobe} == slots, "Unexpected ARAH wardrobe"
for item in sorted(wardrobe, key=lambda ob: ob["arah_slot"]):
    export_part(item)
hair = export_facial_hair(bpy.data.objects["FacialHair"])
payload.extend(bytes(-len(payload) % 4))
gltf = dict(asset=dict(version="2.0", generator="Obrii • Arah wardrobe"), scene=0, scenes=[dict(nodes=roots)],
            skins=[skin], nodes=nodes, meshes=meshes, images=images, textures=textures, materials=[face, finish, hair, *(m for _, m in kits.values())],
            extensionsUsed=["EXT_texture_webp"], extensionsRequired=["EXT_texture_webp"],
            animations=original["animations"], accessors=accessors, bufferViews=views, buffers=[dict(byteLength=len(payload))])
header = json.dumps(gltf, ensure_ascii=False, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
data = pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(payload), len(header), b"JSON")
data += header + pack("<I4s", len(payload), b"BIN\x00") + payload
(models / "arah/pilot.glb").write_bytes(data)
print("Arah pilot", len(data), "bytes")
