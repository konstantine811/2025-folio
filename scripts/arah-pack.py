"""Prepare the ARAH pilot's backpack from the BlenderKit model "Adventure Survival Backpack"
by ali alipour (royalty free, asset_base_id 42ac54f6-5e29-455d-b608-72e7968f3bdb). The asset
has no glTF, so download its .blend with the BlenderKit add-on, then from the repo root (Blender 5):
blender -b --factory-startup <backpack.blend> --python-exit-code 1 --python scripts/arah-pack.py -- <bag.glb> [<preview.png>]

Writes <bag.glb>, a working file outside the repo: one mesh, about 9000 triangles, 1024 px maps,
without the axe, the frying pan and the shoulder straps of the source. The origin is the middle
of the panel that lies on the back, at the top of the bag; the pockets face -Y.
Run scripts/arah-pack-straps.py next: it seats the bag on the pilot and fits new straps.
"""
import math
import os
import subprocess
import sys
import tempfile
import bmesh
import bpy
import numpy as np
from mathutils import Matrix

TRIANGLES = 9000
SIZE = 1024
DROP = ("Axe", "Frying pan")
args = sys.argv[sys.argv.index("--") + 1:]

dg = bpy.context.evaluated_depsgraph_get()
parts = [o for o in bpy.context.scene.objects
         if o.type == "MESH" and o.data.polygons and not o.name.startswith(DROP)]
source = parts[0].data.materials[0]
maps = {}
for node in source.node_tree.nodes:
    if node.type == "TEX_IMAGE" and node.image:
        for key in ("BaseColor", "Roughness", "Metallic", "Normal"):
            if key in node.image.name: maps[key] = node.image

# Bake the posed rig into plain meshes, then join them.
made = []
for ob in parts:
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    mesh.transform(ob.evaluated_get(dg).matrix_world)
    copy = bpy.data.objects.new("part", mesh)
    bpy.context.scene.collection.objects.link(copy)
    made.append((ob.name, copy))
bag = next(c for n, c in made if n.startswith("Backpack."))
for ob in list(bpy.data.objects):
    if all(ob is not c for _, c in made): bpy.data.objects.remove(ob)
bpy.ops.object.select_all(action="DESELECT")
for _, c in made: c.select_set(True)
bpy.context.view_layer.objects.active = bag
bpy.ops.object.join()
mesh = bag.data
co = np.array([v.co for v in mesh.vertices])
top, middle = co[:, 2].max(), (co[:, 0].min() + co[:, 0].max()) / 2
# The panel that lies on the back: the bag between the two shoulder straps.
between = co[(np.abs(co[:, 0] - middle) < .07) & (co[:, 2] > top - .45) & (co[:, 2] < top - .12)]
panel = between[:, 1].max()
# The source straps are shaped for a slim body and would sink into the pilot's
# torso. Cut them off at the panel: scripts/arah-pack-straps.py fits new ones.
bm = bmesh.new(); bm.from_mesh(mesh)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > panel + .012], context="VERTS")
bm.to_mesh(mesh); bm.free()
mesh.transform(Matrix.Translation((-middle, -panel, -top)))
mesh.calc_loop_triangles()
mod = bag.modifiers.new("d", "DECIMATE")
mod.ratio = min(1, TRIANGLES / len(mesh.loop_triangles))
bpy.ops.object.modifier_apply(modifier="d")
for poly in mesh.polygons: poly.use_smooth = True

def small(image, name, colour):
    # The source maps are packed 4096 px UDIM tiles. Write the first tile out and
    # let macOS `sips` reduce it: the exporter then reads an ordinary image file.
    path = os.path.join(tempfile.mkdtemp(), name + ".jpg")
    with open(path, "wb") as file: file.write(image.packed_files[0].packed_file.data)
    subprocess.run(["sips", "-Z", str(SIZE), path], check=True, capture_output=True)
    out = bpy.data.images.load(path)
    out.name = name
    out.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    return out

mat = bpy.data.materials.new("Arah • pack")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
def tex(key, colour=False):
    n = nt.nodes.new("ShaderNodeTexImage"); n.image = small(maps[key], "Pack " + key, colour); return n
nt.links.new(tex("BaseColor", True).outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(tex("Roughness").outputs["Color"], bsdf.inputs["Roughness"])
nt.links.new(tex("Metallic").outputs["Color"], bsdf.inputs["Metallic"])
bump = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(tex("Normal").outputs["Color"], bump.inputs["Color"])
nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
mesh.materials.clear(); mesh.materials.append(mat)
for image in maps.values(): bpy.data.images.remove(image)
bag.name = mesh.name = "FieldPack"
mesh.calc_loop_triangles()
print("pack", len(mesh.loop_triangles), "triangles",
      [(round(min(v.co[i] for v in mesh.vertices), 3), round(max(v.co[i] for v in mesh.vertices), 3)) for i in range(3)])
bpy.ops.export_scene.gltf(filepath=args[0], export_format="GLB",
                          export_draco_mesh_compression_enable=False, export_image_format="WEBP",
                          export_image_quality=92, export_apply=True)

if len(args) > 1:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x, sc.render.resolution_y = 1500, 600
    sc.world = bpy.data.worlds.new("w"); sc.world.color = (.5, .5, .5)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = 2.4
    for i, turn in enumerate((0, 90, 180)):
        copy = bag.copy(); sc.collection.objects.link(copy)
        copy.matrix_world = Matrix.Translation(((i - 1) * .75, 0, 0)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    bag.hide_render = True
    cam.location = (0, -4, -.4); cam.rotation_euler = (math.pi / 2, 0, 0)
    sc.render.filepath = args[1]; bpy.ops.render.render(write_still=True)
