# Rock scans and the hanged workers of the lift shaft, one small glb.
# Run through scripts/level-kit-shaft-assets.mjs.
import bpy, bmesh, math, sys
from mathutils import Matrix, Vector
source, pilot, out = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)

def bring(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]

def only(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o

def thin(o, triangles):
    only(o)
    o.data.calc_loop_triangles()
    m = o.modifiers.new("thin", "DECIMATE")
    m.ratio = min(1, triangles / len(o.data.loop_triangles))
    bpy.ops.object.modifier_apply(modifier=m.name)
    for p in o.data.polygons: p.use_smooth = True

def join(items, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in items: o.select_set(True)
    bpy.context.view_layer.objects.active = items[0]
    bpy.ops.object.join()
    items[0].name = items[0].data.name = name
    return items[0]

def centre(o, size):
    """Origin in the middle, the longest side `size` metres."""
    v = [o.matrix_world @ p.co for p in o.data.vertices]
    lo = Vector([min(p[i] for p in v) for i in range(3)]); hi = Vector([max(p[i] for p in v) for i in range(3)])
    k = size / max(hi - lo)
    o.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(-(lo + hi) / 2) @ o.matrix_world)
    o.matrix_world = Matrix.Identity(4)

keep = []
for folder, name, size, near, far in [("namaqualand_cliff_01", "blocks", 1, 9000, 1500), ("mountainside", "crag", 1, 9000, 1500)]:
    rock = join([o for o in bring(f"{source}/{folder}/{folder}.gltf") if o.type == "MESH"], name)
    centre(rock, size)
    thin(rock, near)
    low = rock.copy(); low.data = rock.data.copy()
    bpy.context.collection.objects.link(low)
    low.name = low.data.name = name + "_far"
    thin(low, far)
    keep += [rock, low]
for image in bpy.data.images:
    limit = 1024 if "nor" in image.name else 1536
    if max(image.size) > limit: image.scale(limit, limit)
for m in bpy.data.materials:
    # Colour and relief are all the unlit stone reads.
    bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    for socket in ("Roughness", "Metallic"):
        for link in list(bsdf.inputs[socket].links): m.node_tree.links.remove(link)

# Clothes only. The portrait stays with the player and a sack covers the head.
CLOTH = {"Boots": (.10, .085, .07), "Trousers": (.17, .16, .14), "Greaves": (.24, .22, .18), "Tunic": (.27, .24, .19), "Sleeves": (.25, .225, .18),
         "Gloves": (.12, .10, .085), "Bracers": (.15, .13, .10), "Belt": (.09, .075, .06), "Harness": (.11, .09, .07), "Drape": (.19, .175, .15)}
HEMP, SACK = (.23, .19, .13), (.33, .29, .21)

def worker(name, aims, tilt, wrist):
    items = bring(pilot)
    rig = next(o for o in items if o.type == "ARMATURE")
    rig.animation_data_clear()
    B = lambda n: rig.pose.bones["mixamorig:" + n]
    for b in rig.pose.bones: b.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    # The rest pose faces +Y with its left at -X. Aims are written facing -Y.
    world = rig.matrix_world.to_3x3().normalized()
    def aim(bone, child, to):
        b, c = B(bone), B(child)
        now = (world @ (c.head - b.head)).normalized()
        turn = world.inverted() @ now.rotation_difference(Vector((-to[0], -to[1], to[2])).normalized()).to_matrix() @ world
        b.matrix = Matrix.Translation(b.head) @ turn.to_4x4() @ Matrix.Translation(-b.head) @ b.matrix
        bpy.context.view_layer.update()
    for a in aims: aim(*a)
    neck = rig.matrix_world @ B("Neck").head
    head = rig.matrix_world @ B("HeadTop_End").head
    grip = rig.matrix_world @ B("LeftHandMiddle1").head
    parts = []
    depth = bpy.context.evaluated_depsgraph_get()
    for o in items:
        if o.type != "MESH" or o.name.split(".")[0] not in CLOTH: continue
        mesh = bpy.data.meshes.new_from_object(o.evaluated_get(depth))
        mesh.transform(o.matrix_world)
        mesh.materials.clear()
        part = bpy.data.objects.new("part", mesh)
        bpy.context.collection.objects.link(part)
        paint(part, CLOTH[o.name.split(".")[0]])
        parts.append(part)
    # The sack: a slack bag gathered at the neck.
    axis = Vector((-tilt[0], -tilt[1], tilt[2])).normalized()
    bm = bmesh.new()
    rings = [(-.06, .078), (-.02, .060), (.03, .085), (.09, .112), (.16, .121), (.22, .108), (.265, .066), (.28, .012)]
    q = Vector((0, 0, 1)).rotation_difference(axis)
    loops = [[bm.verts.new(neck + q @ Vector((r * (1 + .07 * math.sin(5 * a + i)) * math.cos(a), r * (1.08 + .06 * math.cos(4 * a + i * 2)) * math.sin(a), z)))
              for a in [k * math.tau / 14 for k in range(14)]] for i, (z, r) in enumerate(rings)]
    for u, v in zip(loops, loops[1:]):
        for k in range(14): bm.faces.new((u[k], u[(k + 1) % 14], v[(k + 1) % 14], v[k]))
    parts.append(solid(bm, SACK))
    knot = grip if wrist else neck + axis * -.01 + Vector((0, -.07, 0))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=.032, matrix=Matrix.Translation(knot))
    parts.append(solid(bm, HEMP))
    if not wrist:
        bm = bmesh.new()
        noose = [[bm.verts.new(neck + q @ Vector(((.076 + .016 * math.cos(t)) * math.cos(a), (.082 + .016 * math.cos(t)) * math.sin(a), -.018 + .016 * math.sin(t))))
                  for t in [j * math.tau / 5 for j in range(5)]] for a in [k * math.tau / 14 for k in range(14)]]
        for k in range(14):
            for j in range(5): bm.faces.new((noose[k][j], noose[(k + 1) % 14][j], noose[(k + 1) % 14][(j + 1) % 5], noose[k][(j + 1) % 5]))
        parts.append(solid(bm, HEMP))
    body = join(parts, name)
    # Knot at the origin, life size.
    v = [p.co for p in body.data.vertices]
    k = 1.78 / (max(max(p.z for p in v), head.z) - min(p.z for p in v)) if not wrist else 1.12
    body.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(-knot))
    thin(body, 3200)
    # Unit rope above the knot. The shader stretches whatever is above zero.
    bm = bmesh.new()
    ring = lambda z: [bm.verts.new((.021 * math.cos(a), .021 * math.sin(a), z)) for a in [j * math.tau / 5 for j in range(5)]]
    u, w = ring(.002), ring(1)
    for j in range(5): bm.faces.new((u[j], u[(j + 1) % 5], w[(j + 1) % 5], w[j]))
    body = join([body, solid(bm, HEMP)], name)
    for o in items: bpy.data.objects.remove(o, do_unlink=True)
    keep.append(body)

def paint(o, colour):
    while o.data.color_attributes: o.data.color_attributes.remove(o.data.color_attributes[0])
    while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
    a = o.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    for d in a.data: d.color = (*colour, 1)
    o.data.color_attributes.active_color_index = 0
    o.data.color_attributes.render_color_index = 0

def solid(bm, colour):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("part"); bm.to_mesh(mesh); bm.free()
    o = bpy.data.objects.new("part", mesh)
    bpy.context.collection.objects.link(o)
    for p in mesh.polygons: p.use_smooth = True
    paint(o, colour)
    return o

L, R = "Left", "Right"
legs = lambda s, knee, out: [(s + "UpLeg", s + "Leg", (out, -knee * .5, -1)), (s + "Leg", s + "Foot", (out * .6, knee, -1)), (s + "Foot", s + "ToeBase", (out, -.42, -1))]
arm = lambda s, out, fwd: [(s + "Arm", s + "ForeArm", (out, fwd * .2, -1)), (s + "ForeArm", s + "Hand", (out * .3, -fwd, -1)), (s + "Hand", s + "HandMiddle1", (0, -fwd * .6, -1))]
side = 1
worker("hanged", [("Spine", "Spine1", (0, .03, 1)), *legs(L, .10, .05), *legs(R, .24, -.03), *arm(L, .2, .12), *arm(R, -.17, .2), ("Neck", "Head", (.35, -.42, 1))], (.42, -.5, 1), False)
worker("caught", [("Spine", "Spine1", (-.12, .02, 1)), ("Spine1", "Spine2", (-.2, 0, 1)), *legs(L, .16, .12), *legs(R, .42, .02), (L + "Shoulder", L + "Arm", (.55, 0, 1)),
    (L + "Arm", L + "ForeArm", (.16, -.03, 1)), (L + "ForeArm", L + "Hand", (-.05, 0, 1)), (L + "Hand", L + "HandMiddle1", (0, 0, 1)), *arm(R, -.24, .1), ("Neck", "Head", (-.5, -.3, 1))], (-.6, -.4, 1), True)

bpy.ops.object.select_all(action="DESELECT")
for o in keep: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_tangents=False,
    export_image_format="WEBP", export_image_quality=80, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False, export_skins=False)
for o in keep: print("MESH", o.name, len(o.data.polygons), [round(v, 2) for v in o.dimensions])
