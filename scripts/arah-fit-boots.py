"""Fit the BlenderKit model "Military Boots" by Nyma (royalty free, asset_base_id
a289ad78-ac4d-4abd-91c0-01249f13a351) onto the ARAH pilot in place of the Boots slot.
Fetch it with scripts/blenderkit-fetch.mjs, then from the repo root with Blender 5 and cwebp:
blender -b --factory-startup <wardrobe.blend> --python-exit-code 1 --python scripts/arah-fit-boots.py -- <boots.glb> <out.blend> <tmp dir>

The result was saved as outputs/level-kit/arah-wardrobe.blend; run scripts/arah-wardrobe.py after it.
"""
import bpy, sys, math, subprocess, os
import numpy as np
from mathutils import Matrix, Vector

glb, out, tmp = sys.argv[sys.argv.index("--") + 1:][:3]
TRIS = 3000          # per boot
ANKLE_LOW, ANKLE_HIGH = .075, .17
old = bpy.data.objects["Boots"]
arm = old.parent
world = old.matrix_world.copy()
bones = {b.name: b for b in arm.data.bones}
def joint(name, tail=False):
    b = bones["mixamorig:" + name]
    return arm.matrix_world @ (b.tail_local if tail else b.head_local)

bpy.ops.object.select_all(action="DESELECT")
bpy.ops.import_scene.gltf(filepath=glb)
imported = list(bpy.context.selected_objects)
boots = [o for o in imported if o.type == "MESH"]
extras = [o for o in imported if o.type != "MESH"]
images = {}
for node in boots[0].data.materials[0].node_tree.nodes:
    if node.type == "TEX_IMAGE":
        images[node.image.name] = node.image

for ob in boots:
    side = "Right" if ob.matrix_world.translation.x + sum(v.co.x for v in ob.data.vertices) < 0 else "Left"
    mesh = ob.data
    mesh.transform(ob.matrix_world)
    ob.parent = None
    ob.matrix_world = Matrix()
    P = np.array([v.co for v in mesh.vertices])
    side = "Right" if P[:, 0].mean() < 0 else "Left"
    sole = P[P[:, 2] < .03][:, :2]
    centre = sole.mean(0)
    axis = np.linalg.eigh(np.cov((sole - centre).T))[1][:, 1]
    if axis[1] > 0: axis = -axis                      # toes point to -Y
    length = np.ptp((sole - centre) @ axis)
    ankle, knee, toe = joint(side + "Foot"), joint(side + "Leg"), joint(side + "ToeBase", True)
    aim = np.array([toe.x - ankle.x, toe.y - ankle.y]); aim /= np.linalg.norm(aim)
    turn = math.atan2(aim[1], aim[0]) - math.atan2(axis[1], axis[0])
    # Toe tip a little past the last toe joint, heel a natural distance behind the ankle.
    scale = 1.13
    top = P[P[:, 2] > .24][:, :2]
    shaft = (top.min(0) + top.max(0)) / 2
    c, s = math.cos(turn), math.sin(turn)
    R = np.array([[c, -s], [s, c]])
    Q = P.copy()
    Q[:, :2] = (P[:, :2] - shaft) @ R.T * scale + np.array([ankle.x, ankle.y])
    Q[:, 2] = (P[:, 2] - P[:, 2].min()) * scale - .003
    # Lean the shaft along the shin so the leg stays inside it.
    lean = np.array([knee.x - ankle.x, knee.y - ankle.y]) / (knee.z - ankle.z)
    Q[:, :2] += np.outer(np.clip(Q[:, 2] - ankle.z, 0, None), lean)
    mesh.vertices.foreach_set("co", Q.ravel())
    mesh.update()
    print(side, "scale", scale, "turn", math.degrees(turn), "len", length * scale,
          "bbox", Q.min(0).round(3), Q.max(0).round(3))
    ob["side"] = side

# The sock of the greaves goes into the boot: widen the shaft around the shin
# until the sock is inside. One smooth radial field keeps the lining behind the leather.
from mathutils.bvhtree import BVHTree
greaves = bpy.data.objects["Greaves"]
gm = greaves.matrix_world
tree = BVHTree.FromPolygons([gm @ v.co for v in greaves.data.vertices], [p.vertices[:] for p in greaves.data.polygons])
NA, Z0, DZ, NZ = 32, .09, .02, 14
for ob in boots:
    side = ob["side"]
    ankle, knee = joint(side + "Foot"), joint(side + "Leg")
    def axis_at(z):
        t = max(0, (z - ankle.z) / (knee.z - ankle.z))
        return Vector((ankle.x + (knee.x - ankle.x) * t, ankle.y + (knee.y - ankle.y) * t, z))
    need = np.ones((NZ, NA))
    polar = []
    for v in ob.data.vertices:
        o = axis_at(v.co.z)
        d = Vector((v.co.x - o.x, v.co.y - o.y, 0)); r = d.length
        ang = math.atan2(d.y, d.x) % math.tau
        polar.append((o, r, ang))
        iz, ia = int((v.co.z - Z0) / DZ), int(ang / math.tau * NA) % NA
        if v.co.z < Z0 or iz >= NZ or r < .02: continue
        hit = tree.ray_cast(o, d / r, .2)
        if hit[0] is not None and (hit[0] - o).length < .075:      # the sock, not the outer wraps
            need[iz, ia] = max(need[iz, ia], ((hit[0] - o).length + .005) / r)
    need = np.minimum(need, 1.35)
    for _ in range(2):                                             # widen, then soften the field
        need = np.maximum(need, np.maximum(np.roll(need, 1, 1), np.roll(need, -1, 1)))
    for _ in range(3):
        need = (np.roll(need, 1, 1) + 2 * need + np.roll(need, -1, 1)) / 4
        need[1:-1] = (need[:-2] + 2 * need[1:-1] + need[2:]) / 4
    print(side, "shaft widening up to", round(float(need.max()), 3))
    for v, (o, r, ang) in zip(ob.data.vertices, polar):
        fz = min(NZ - 1.001, max(0, (v.co.z - Z0) / DZ - .5)); fa = ang / math.tau * NA - .5
        z0, a0 = int(fz), math.floor(fa); tz, ta = fz - z0, fa - a0
        k = ((need[z0, a0 % NA] * (1 - ta) + need[z0, (a0 + 1) % NA] * ta) * (1 - tz)
             + (need[z0 + 1, a0 % NA] * (1 - ta) + need[z0 + 1, (a0 + 1) % NA] * ta) * tz)
        k = 1 + (k - 1) * min(1, max(0, (v.co.z - Z0) / .04))
        v.co.x, v.co.y = o.x + (v.co.x - o.x) * k, o.y + (v.co.y - o.y) * k

for ob in boots:
    mod = ob.modifiers.new("d", "DECIMATE")
    ob.data.calc_loop_triangles()
    mod.ratio = TRIS / len(ob.data.loop_triangles)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier="d")
    ob.data.materials.clear()

# Where the sock is still wider than the leather, tuck it in. Only the sock's
# own island moves, the wraps keep their shape.
gmesh = greaves.data
parent = list(range(len(gmesh.vertices)))
def root(i):
    while parent[i] != i:
        parent[i] = parent[parent[i]]; i = parent[i]
    return i
for e in gmesh.edges: parent[root(e.vertices[0])] = root(e.vertices[1])
low = {}
for v in gmesh.vertices:
    p = gm @ v.co
    key = p.x < 0
    if key not in low or p.z < low[key][0]: low[key] = (p.z, root(v.index))
socks = {r for _, r in low.values()}
inv = gm.inverted()
for ob in boots:
    side = ob["side"]
    ankle, knee = joint(side + "Foot"), joint(side + "Leg")
    top = max(v.co.z for v in ob.data.vertices)
    shell = BVHTree.FromPolygons([v.co.copy() for v in ob.data.vertices], [p.vertices[:] for p in ob.data.polygons])
    moved = 0
    for v in gmesh.vertices:
        p = gm @ v.co
        if root(v.index) not in socks or (p.x < 0) != (side == "Right") or p.z > top - .004: continue
        t = max(0, (p.z - ankle.z) / (knee.z - ankle.z))
        o = Vector((ankle.x + (knee.x - ankle.x) * t, ankle.y + (knee.y - ankle.y) * t, p.z))
        d = Vector((p.x - o.x, p.y - o.y, 0)); r = d.length
        hit = shell.ray_cast(o, d / r, .3)
        if hit[0] is None: continue
        limit = (hit[0] - o).length - .006
        if r > limit:
            q = o + d / r * max(.02, limit)
            v.co = inv @ q; moved += 1
    print(side, "sock vertices tucked in:", moved, "of island", sum(1 for v in gmesh.vertices if root(v.index) in socks))
gmesh.update()

bpy.ops.object.select_all(action="DESELECT")
for ob in boots: ob.select_set(True)
bpy.context.view_layer.objects.active = boots[0]
bpy.ops.object.join()
new = boots[0]
for o in extras: bpy.data.objects.remove(o)
mesh = new.data
mesh.transform(world.inverted())
new.matrix_world = Matrix()
new.parent = arm
new.matrix_parent_inverse = old.matrix_parent_inverse.copy()
for c in list(new.users_collection): c.objects.unlink(new)
for c in old.users_collection: c.objects.link(new)
mesh.uv_layers[0].name = "Tailored"
for a in list(mesh.color_attributes): mesh.color_attributes.remove(a)
wear = mesh.color_attributes.new("Wear", "BYTE_COLOR", "CORNER")
for d in wear.data: d.color = (1, 1, 1, 1)
for poly in mesh.polygons: poly.use_smooth = True

# Weights: shin above the ankle, toe cap past the ball of the foot, foot between.
def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
groups = {n: new.vertex_groups.new(name=n) for n in [g.name for g in old.vertex_groups]}
for v in mesh.vertices:
    p = world @ v.co
    side = "Right" if p.x < 0 else "Left"
    ankle, ball, tip = joint(side + "Foot"), joint(side + "ToeBase"), joint(side + "ToeBase", True)
    ahead = (Vector((p.x, p.y)) - Vector((ball.x, ball.y))).dot((Vector((tip.x, tip.y)) - Vector((ball.x, ball.y))).normalized())
    forward = (Vector((p.x, p.y)) - Vector((ankle.x, ankle.y))).dot((Vector((ball.x, ball.y)) - Vector((ankle.x, ankle.y))).normalized())
    leg = smooth(ANKLE_LOW, ANKLE_HIGH, p.z) * (1 - smooth(.03, .09, forward) * (1 - smooth(.13, .19, p.z)))
    toe = (1 - leg) * smooth(-.035, .025, ahead)
    for bone, w in ((side + "Leg", leg), (side + "ToeBase", toe), (side + "Foot", 1 - leg - toe)):
        if w > .004: groups["mixamorig:" + bone].add([v.index], w, "REPLACE")
mod = new.modifiers.new("Armature", "ARMATURE"); mod.object = arm

# Dusty brown leather instead of parade black; the stitching and scuffs stay.
os.makedirs(tmp, exist_ok=True)
def webp(source, name, tint=False, size=1024, q=86):
    w, h = source.size
    px = np.empty(w * h * 4, np.float32); source.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    if tint:
        rgb = px[..., :3]
        lum = rgb @ np.array([.3, .55, .15], np.float32)
        t = np.clip(lum * 2.6, 0, 1)[..., None]
        dark, light = np.array([.13, .10, .08], np.float32), np.array([.43, .35, .28], np.float32)
        px[..., :3] = np.clip(dark + (light - dark) * t, 0, 1)
    px[..., 3] = 1
    img = bpy.data.images.new("tmp", w, h, alpha=False)
    img.pixels.foreach_set(px.ravel())
    png = os.path.join(tmp, name + ".png")
    img.filepath_raw = png; img.file_format = "PNG"; img.save()
    bpy.data.images.remove(img)
    dst = os.path.join(tmp, name + ".webp")
    subprocess.run(["cwebp", "-quiet", "-q", str(q), "-resize", str(size), str(size), png, "-o", dst], check=True)
    packed = bpy.data.images.load(dst)
    packed.name = "Arah • Boots " + name
    packed.pack()
    return packed
find = lambda key: next(i for n, i in images.items() if key in n)
colour = webp(find("Base_color"), "Colour", tint=True)
surface = webp(find("Roughness"), "Surface"); surface.colorspace_settings.name = "Non-Color"
relief = webp(find("Normal"), "Relief", q=90); relief.colorspace_settings.name = "Non-Color"

mat = bpy.data.materials.new("Arah • boots")
mat.use_nodes = True
nt = mat.node_tree; bsdf = nt.nodes["Principled BSDF"]
def tex(img):
    n = nt.nodes.new("ShaderNodeTexImage"); n.image = img; return n
c = tex(colour); nt.links.new(c.outputs["Color"], bsdf.inputs["Base Color"])
s = tex(surface); sep = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(s.outputs["Color"], sep.inputs["Color"])
nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"]); nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
r = tex(relief); nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(r.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
nt.nodes.active = c
mesh.materials.append(mat)
for im in list(images.values()): bpy.data.images.remove(im)

old.name = "Boots • first pass"; old.data.name = "Boots • first pass"
del old["arah_slot"]
old.hide_render = old.hide_viewport = True
new.name = "Boots"; mesh.name = "Boots"
new["arah_slot"] = "Boots"
new["arah_maps"] = "Boots"
mesh.calc_loop_triangles()
print("Boots", len(mesh.vertices), "vertices", len(mesh.loop_triangles), "triangles")
bpy.ops.wm.save_as_mainfile(filepath=out, copy=True)

