"""Shrinks Poly Haven models (CC0, glTF, 1K) for the rooms of the post.
  Blender -b --factory-startup --python scripts/redwall-props.py -- <dir with <id>/m.gltf> <out dir> [id…]"""
import bpy, sys, os
src, out, *ids = sys.argv[sys.argv.index("--") + 1:]
for id in ids or sorted(os.listdir(src)):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f"{src}/{id}/m.gltf")
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]; count = lambda: sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons)
    before = count(); ratio = min(1, 5000 / before)
    for o in meshes:
        if ratio < 1: m = o.modifiers.new("d", "DECIMATE"); m.ratio = ratio
    # One mesh a thing, and only the maps every scene can show.
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]; bpy.ops.object.make_single_user(object=True, obdata=True); bpy.ops.object.convert(target="MESH")
    if len(meshes) > 1: bpy.ops.object.join()
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM"); bpy.ops.object.transform_apply()
    o = bpy.context.view_layer.objects.active
    if max(o.dimensions) > 4: o.scale = (.1, .1, .1); bpy.ops.object.transform_apply()      # some are drawn in decimetres
    for o in list(bpy.data.objects):
        if o != bpy.context.view_layer.objects.active: bpy.data.objects.remove(o)
    for m in bpy.data.materials:
        for b in [n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"] if m.use_nodes else []:
            for i in b.inputs:
                if i.is_linked and i.name not in ("Base Color", "Roughness", "Metallic", "Normal", "Alpha"): m.node_tree.links.remove(i.links[0])
            b.inputs["Transmission Weight"].default_value = 0
    for i in bpy.data.images:
        if i.size[0] > 512: i.scale(512, 512)
    bpy.ops.export_scene.gltf(filepath=f"{out}/{id.lower()}.glb", export_format="GLB", export_apply=True, export_image_format="WEBP", export_image_quality=80)
    print("PROP", id, before, round(before * ratio), os.path.getsize(f"{out}/{id.lower()}.glb") // 1024, "KB")
