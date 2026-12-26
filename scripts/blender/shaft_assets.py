# Rock scans and the hanged workers of the lift shaft, one small glb.
# Run through scripts/level-kit-shaft-assets.mjs.
import bpy, bmesh, math, sys
from mathutils import Matrix, Vector
source, body, out = sys.argv[sys.argv.index("--") + 1:]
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

# A plain human body in a loose shirt and trousers, hands and feet bare. The
# head is a nobody: the portrait and helmet of the pilot are left out.
SKIN, HAIR, HEMP = (.40, .345, .30), (.045, .038, .032), (.30, .25, .17)
LIMB = lambda *names: {"mixamorig:" + side + n for side in ("Left", "Right") for n in names}
TORSO = {"mixamorig:" + n for n in ("Hips", "Spine", "Spine1", "Spine2")} | LIMB("Shoulder")
SMOOTH = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))

def cloth(skin, bones, region, colour, gap, relax, folds, seed):
    """A garment: the skin under it, relaxed until no muscle shows, then hung loose."""
    bm = bmesh.new(); bm.from_mesh(skin)
    tag = bm.verts.layers.int["bone"]
    rest = bm.verts.layers.float_vector["rest"]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(region(bones[v[tag]], v[rest]) for v in f.verts)], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    for _ in range(relax):
        bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if not v.is_boundary], factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    moves = []
    for v in bm.verts:
        p = v.co
        crease = math.sin(p.z * 34 + math.sin(p.x * 21 + seed) * 2.2 + p.y * 13) * folds
        sag = math.sin(math.atan2(p.y, p.x) * 5 + seed) * folds * .8
        moves.append(v.normal * (gap(v[rest]) + crease + sag))
    for v, m in zip(bm.verts, moves): v.co += m
    # Torn hems.
    for v in bm.verts:
        if v.is_boundary: v.co.z += .022 * math.sin(v.index * 2.399 + seed)
    return solid(bm, colour)

def nobody(hair):
    """A head in its own frame: chin forward on -Y, neck at the origin."""
    skull = lambda u, v: Vector((math.sin(v) * math.sin(u), -math.sin(v) * math.cos(u), math.cos(v)))
    def shape(n):
        x, y, z = n.x * .076, n.y * .096, n.z * .118
        front, low = max(0, -n.y), max(0, -n.z)
        x *= 1 - .36 * low ** 1.3 * front - .10 * low
        y = y * (1 - .16 * low) + (.032 * low if n.y > 0 else -.010 * low)
        bump = lambda cx, cz, w, h: math.exp(-(((x - cx) / w) ** 2 + ((z - cz) / h) ** 2)) * SMOOTH(.35, .8, front)
        y -= .026 * bump(0, -.012, .012, .017) + .013 * bump(0, .012, .009, .022) + .009 * bump(0, .036, .05, .010)
        y -= .010 * bump(0, -.050, .022, .008) + .012 * bump(0, -.088, .022, .014)
        y += .015 * (bump(.030, .017, .015, .011) + bump(-.030, .017, .015, .011)) + .008 * (bump(.044, -.040, .017, .02) + bump(-.044, -.040, .017, .02))
        return Vector((x, y - .022, z + .118))
    def ball(warp, nu, nv, where=lambda n: True):
        bm = bmesh.new()
        rows = [[bm.verts.new(warp(skull(k * math.tau / nu, .02 + (math.pi - .04) * j / nv))) for k in range(nu)] for j in range(nv + 1)]
        for j in range(nv):
            for k in range(nu):
                n = skull((k + .5) * math.tau / nu, math.pi * (j + .5) / nv)
                if where(n): bm.faces.new((rows[j][k], rows[j][(k + 1) % nu], rows[j + 1][(k + 1) % nu], rows[j + 1][k]))
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        return bm
    parts = [solid(ball(shape, 40, 30), SKIN)]
    for s in (-1, 1):
        ear = ball(lambda n: Vector((s * (.075 + .010 * n.x * s + .010 * max(0, n.y)), -.010 + .017 * n.y, .108 + .030 * n.z)), 10, 8)
        parts.append(solid(ear, SKIN))
    # Hair down to the ears, hanging forward over the brow in strands.
    def lock(n):
        u = math.atan2(n.x, -n.y)
        return shape(n) + Vector((n.x, n.y, n.z * .8)) * (.010 + .004 * math.sin(u * 17) + .004 * math.sin(u * 7 + n.z * 5))
    parts.append(solid(ball(lock, 44, 26, lambda n: n.z > (.40 if n.y < -.35 else -.05 - .35 * (n.y > .2)) + .10 * math.sin(math.atan2(n.x, -n.y) * 9)), HAIR))
    bm = bmesh.new()
    for i in range(hair):
        u = -1.5 + 3 * (i + .5) / hair + .09 * math.sin(i * 7.1)
        root = lock(skull(u, 1.02 + .10 * math.sin(i * 3.7))); long = .055 + .045 * abs(math.sin(i * 1.93))
        tip = root + Vector((math.sin(u) * .012, -.012 - .5 * long, -long * .8))
        w = Vector((math.cos(u), math.sin(u), 0)) * .009
        bm.faces.new([bm.verts.new(p) for p in (root - w + Vector((0, 0, .012)), root + w + Vector((0, 0, .012)), tip + w * .15, tip - w * .15)])
    parts.append(solid(bm, HAIR))
    return parts

def worker(name, aims, nod, wrist, shirt, pants, sleeve, leg, hair, seed):
    items = bring(body)
    rig = next(o for o in items if o.type == "ARMATURE")
    rig.animation_data_clear()
    B = lambda n: rig.pose.bones["mixamorig:" + n]
    for b in rig.pose.bones: b.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    skin = next(o for o in items if o.type == "MESH" and o.name.startswith("ObriiPilot"))
    still = [skin.matrix_world @ v.co for v in skin.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices]
    # The rest pose faces +Y with its left at -X. Aims are written facing -Y.
    world = rig.matrix_world.to_3x3().normalized()
    def aim(bone, child, to):
        b, c = B(bone), B(child)
        now = (world @ (c.head - b.head)).normalized()
        turn = world.inverted() @ now.rotation_difference(Vector((-to[0], -to[1], to[2])).normalized()).to_matrix() @ world
        b.matrix = Matrix.Translation(b.head) @ turn.to_4x4() @ Matrix.Translation(-b.head) @ b.matrix
        bpy.context.view_layer.update()
    for a in aims: aim(*a)
    # Slack fingers.
    for s in ("Left", "Right"):
        for f in ("Index", "Middle", "Ring", "Pinky"):
            for j, k in ((1, .30), (2, .55), (3, .40)):
                B(f"{s}Hand{f}{j}").rotation_mode = "XYZ"; B(f"{s}Hand{f}{j}").rotation_euler.x = k * (.25 if wrist and s == "Left" else 1)
    bpy.context.view_layer.update()
    at = lambda n: rig.matrix_world @ B(n).head
    mesh = bpy.data.meshes.new_from_object(skin.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mesh.transform(skin.matrix_world); mesh.materials.clear()
    bones = [g.name for g in skin.vertex_groups]
    bm = bmesh.new(); bm.from_mesh(mesh)
    tag, rest, weights = bm.verts.layers.int.new("bone"), bm.verts.layers.float_vector.new("rest"), bm.verts.layers.deform.active
    for v, p in zip(bm.verts, still):
        w = v[weights]
        v[tag] = max(w.keys(), key=lambda k: w[k]) if w else 0
        v[rest] = p
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(mesh)
    arms, hips = LIMB("Arm", "ForeArm"), LIMB("UpLeg", "Leg", "LegBend")
    top = lambda b, p: (b in TORSO and p.z < 1.555 or b in LIMB("UpLeg") or b in arms and abs(p.x) < sleeve) and p.z > .93
    low = lambda b, p: (b in hips or b in TORSO) and leg < p.z < 1.10
    parts = [cloth(mesh, bones, top, shirt, lambda p: .013 + .020 * SMOOTH(1.25, .95, p.z) + .014 * SMOOTH(.22, .5, abs(p.x)) + .012 * SMOOTH(1.38, 1.48, p.z), 14, .0065, seed),
             cloth(mesh, bones, low, pants, lambda p: .010 + .026 * SMOOTH(.8, .2, p.z), 10, .006, seed + 2)]
    # Only the skin that still shows.
    shown = bmesh.new(); shown.from_mesh(mesh)
    tag, rest = shown.verts.layers.int["bone"], shown.verts.layers.float_vector["rest"]
    inner = lambda v: (top(bones[v[tag]], v[rest]) and v[rest].z < 1.50 and abs(v[rest].x) < sleeve - .05) or (low(bones[v[tag]], v[rest]) and v[rest].z > leg + .06)
    bmesh.ops.delete(shown, geom=[f for f in shown.faces if all(inner(v) for v in f.verts) or min(v[rest].z for v in f.verts) > 1.665], context="FACES")
    bmesh.ops.delete(shown, geom=[v for v in shown.verts if not v.link_faces], context="VERTS")
    parts.append(solid(shown, SKIN))
    # The head drops on the chest, away from the knot.
    neck, base = at("Neck"), at("Head")
    down = Vector((-nod[0], -nod[1], nod[2])).normalized()
    q = Vector((0, 0, 1)).rotation_difference(down) @ Matrix.Rotation(math.pi + nod[3], 3, "Z").to_quaternion()
    for part in nobody(hair):
        part.data.transform(Matrix.Translation(base + down * -.012) @ q.to_matrix().to_4x4())
        parts.append(part)
    if wrist:
        hand = at("LeftHand"); knot = hand + Vector((0, .034, .015)); loop, r = Vector((0, 0, 1)), .036
    else:
        # The loop sits under the jaw and rises to the knot behind the ear.
        back = Vector((nod[0], nod[1], 0)).normalized()
        middle = neck.lerp(base, .62); r = .069
        loop = (down + back * -.55).normalized(); knot = middle + back * (r + .012) + Vector((0, 0, .055)); hand = middle
    u = loop.orthogonal().normalized(); w = loop.cross(u)
    for turn in range(3 if wrist else 2):
        bm = bmesh.new(); mid = hand + loop * .019 * turn
        ring = [[bm.verts.new(mid + (u * math.cos(a) + w * math.sin(a)) * (r + .012 * math.cos(t)) + loop * .012 * math.sin(t)) for t in [j * math.tau / 5 for j in range(5)]] for a in [k * math.tau / 16 for k in range(16)]]
        for k in range(16):
            for j in range(5): bm.faces.new((ring[k][j], ring[(k + 1) % 16][j], ring[(k + 1) % 16][(j + 1) % 5], ring[k][(j + 1) % 5]))
        parts.append(solid(bm, HEMP))
    bm = bmesh.new()
    for i in range(1 if wrist else 5):
        bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=.027, matrix=Matrix.Translation(knot + Vector((0, 0, -.025 * i))))
    parts.append(solid(bm, HEMP))
    figure = join(parts, name)
    figure.data.transform(Matrix.Translation(-knot))
    # The shader stretches whatever is above zero. Rope goes past the head
    # first, and only then does the origin come: no part of the body is above it.
    reach = max(v.co.z for v in figure.data.vertices) + .05
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, segments=5, radius1=.019, radius2=.019, depth=reach, matrix=Matrix.Translation((0, 0, reach / 2)))
    figure = join([figure, solid(bm, HEMP)], name)
    figure.data.transform(Matrix.Translation((0, 0, -reach)))
    thin(figure, 5200)
    # Unit rope above.
    bm = bmesh.new()
    ring = lambda z: [bm.verts.new((.019 * math.cos(a), .019 * math.sin(a), z)) for a in [j * math.tau / 5 for j in range(5)]]
    u, w = ring(.0002), ring(1)
    for j in range(5): bm.faces.new((u[j], u[(j + 1) % 5], w[(j + 1) % 5], w[j]))
    figure = join([figure, solid(bm, HEMP)], name)
    for o in items: bpy.data.objects.remove(o, do_unlink=True)
    keep.append(figure)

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
leg = lambda s, knee, out: [(s + "UpLeg", s + "Leg", (out, -knee * .5, -1)), (s + "Leg", s + "Foot", (out * .5, knee, -1)), (s + "Foot", s + "ToeBase", (out, -.55, -1))]
arm = lambda s, out, fwd: [(s + "Arm", s + "ForeArm", (out, -fwd * .3, -1)), (s + "ForeArm", s + "Hand", (out * .35, -fwd, -1)), (s + "Hand", s + "HandMiddle1", (out * .1, -fwd * .7, -1))]
GREY, KHAKI, NAVY, BROWN = (.46, .44, .39), (.23, .21, .165), (.12, .15, .175), (.20, .15, .11)
worker("hanged", [("Spine", "Spine1", (0, .03, 1)), *leg(L, .08, .10), *leg(R, .24, -.09), *arm(L, .30, .14), *arm(R, -.24, .22), ("Neck", "Head", (.22, -.42, 1))],
    (.42, -.95, 1, .25), False, GREY, KHAKI, .42, .24, 13, 1)
worker("slumped", [("Spine", "Spine1", (.02, .05, 1)), *leg(L, .30, .07), *leg(R, .06, -.12), *arm(L, .36, .08), *arm(R, -.30, .30), ("Neck", "Head", (-.26, -.34, 1))],
    (-.62, -.74, 1, -.3), False, NAVY, BROWN, .58, .34, 17, 4)
worker("caught", [("Spine", "Spine1", (-.12, .02, 1)), ("Spine1", "Spine2", (-.2, 0, 1)), *leg(L, .16, .14), *leg(R, .46, -.04), (L + "Shoulder", L + "Arm", (.55, 0, 1)),
    (L + "Arm", L + "ForeArm", (.16, -.03, 1)), (L + "ForeArm", L + "Hand", (-.05, 0, 1)), (L + "Hand", L + "HandMiddle1", (.1, -.3, 1)), *arm(R, -.34, .1), ("Neck", "Head", (-.5, -.3, 1))],
    (-.6, -.7, 1, -.2), True, GREY, NAVY, .40, .20, 13, 7)

bpy.ops.object.select_all(action="DESELECT")
for o in keep: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_tangents=False,
    export_image_format="WEBP", export_image_quality=80, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False, export_skins=False)
for o in keep: print("MESH", o.name, len(o.data.polygons), [round(v, 2) for v in o.dimensions])
