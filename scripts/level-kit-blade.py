# Offline only. Fit a downloaded sword to the Level Kit grip and re-export it for
# the web: +Z towards the tip, the middle of the handle at the origin, the
# cutting edge on -Y, one mesh, no Draco, WebP textures.
#
#   Blender -b --factory-startup --python scripts/level-kit-blade.py -- <flat|medieval|uruk> <in.glb> <out.glb>
import bpy, sys
from mathutils import Matrix, Vector

# length: metres in the hand, before any stretch. handle: the mesh that is only the handle, or the
# share of the length it takes along the longest axis. edge: the glTF axis of the cutting side.
SWORDS = {
    "flat": {"length": 1.24, "handle": "blade.001", "edge": (-1, 0, 0), "tex": 1024},
    # Made for one hand: the wrap is stretched until both hands fit on it.
    "medieval": {"length": 1.12, "handle": "warp_low", "edge": (-1, 0, 0), "tex": 1024, "stretch": 1.5, "glow": .12},
    # The tip points to -X. The hook at the tip is on the back of the blade.
    "uruk": {"length": .82, "handle": (.82, .98), "edge": (0, 0, 1), "tex": 1024, "tip": -1},
}
kind, source, out = sys.argv[sys.argv.index("--") + 1:]
spec = SWORDS[kind]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
# Blender (x, y, z) is glTF (x, z, -y).
to_gltf = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
for o in meshes:
    o.data = o.data.copy()
    o.data.transform(to_gltf @ o.matrix_world)
for o in meshes:
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
points = [v.co.copy() for o in meshes for v in o.data.vertices]
lo = Vector([min(p[i] for p in points) for i in range(3)])
hi = Vector([max(p[i] for p in points) for i in range(3)])
size = hi - lo
long = max(range(3), key=lambda i: size[i])
print("BOUNDS", [round(v, 3) for v in lo], [round(v, 3) for v in hi])
if isinstance(spec["handle"], str):
    wood = [v.co.copy() for o in meshes if o.name == spec["handle"] for v in o.data.vertices]
else:
    a, b = (lo[long] + size[long] * k for k in spec["handle"])
    wood = [p for p in points if a <= p[long] <= b]
near, far = min(p[long] for p in wood), max(p[long] for p in wood)
def middle(a, b):
    part = [p for p in wood if near + (far - near) * a <= p[long] <= near + (far - near) * b]
    return Vector([(min(p[i] for p in part) + max(p[i] for p in part)) / 2 for i in range(3)])
low, high = middle(.05, .3), middle(.7, .95)
z = (high - low).normalized() * spec.get("tip", 1)
edge = Vector(spec["edge"])
y = -(edge - z * edge.dot(z)).normalized()
x = y.cross(z)
centre = (middle(0, .1) + middle(.9, 1)) / 2
turn = Matrix((x, y, z)).to_4x4()
reach = [(turn @ (p - centre)).z for p in points]
scale = spec["length"] / (max(reach) - min(reach))
fit = Matrix.Scale(scale, 4) @ turn @ Matrix.Translation(-centre)
for o in meshes: o.data.transform(to_gltf.inverted() @ fit)
if "stretch" in spec:
    grip = next(o for o in meshes if o.name == spec["handle"])
    half = max(abs((to_gltf @ v.co).z) for v in grip.data.vertices)
    for o in meshes:
        for v in o.data.vertices:
            p = to_gltf @ v.co
            p.z = p.z * spec["stretch"] if o is grip else p.z + half * (spec["stretch"] - 1) * (1 if p.z > 0 else -1)
            v.co = to_gltf.inverted() @ p
bpy.ops.object.select_all(action="DESELECT")
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
sword = bpy.context.view_layer.objects.active
sword.name = sword.data.name = kind + "-sword"
# The parts share one set of textures under different material names.
for poly in sword.data.polygons: poly.material_index = 0
while len(sword.data.materials) > 1: sword.data.materials.pop(index=len(sword.data.materials) - 1)
if "glow" in spec:
    shader = next(n for n in sword.data.materials[0].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    print("GLOW", shader.inputs["Emission Strength"].default_value, "->", spec["glow"])
    shader.inputs["Emission Strength"].default_value = spec["glow"]
for image in bpy.data.images:
    w, h = image.size
    if max(w, h) > spec["tex"]:
        s = spec["tex"] / max(w, h)
        image.scale(max(1, int(w * s)), max(1, int(h * s)))
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_draco_mesh_compression_enable=False,
    export_image_format="WEBP", export_apply=True)
done = [to_gltf @ v.co for v in sword.data.vertices]
for a in range(-6, 24):
    part = [p for p in done if a * .05 <= p.z < a * .05 + .05]
    if part: print("AT", round(a * .05, 2), "x", round(min(p.x for p in part), 3), round(max(p.x for p in part), 3), "y", round(min(p.y for p in part), 3), round(max(p.y for p in part), 3))
print("TIP", round(max(p.z for p in done), 3), "BUTT", round(min(p.z for p in done), 3))
