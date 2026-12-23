"""Fit the Adventure Survival Backpack to the ARAH pilot. Run from the repo root after arah-pack.py:
blender -b --factory-startup outputs/level-kit/arah-wardrobe.blend --python-exit-code 1 --python scripts/arah-pack-straps.py -- <bag.glb> [<preview.png>]

Only pack.glb is exported. The wardrobe stays untouched. Blender's +Y points
towards the back of the wardrobe, the exported pilot faces -Z with Y up.
"""
import math
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

args = sys.argv[sys.argv.index("--") + 1:]
seat = Vector((0, .203, 1.575))
turn = Matrix.Rotation(math.pi, 4, "Z")
bpy.ops.import_scene.gltf(filepath=args[0])
bag = bpy.data.objects["FieldPack"]
bag.data.transform(Matrix.Translation(seat) @ turn)
# Weld the source's split normals, keeping UV seams on the face corners.
bm = bmesh.new()
bm.from_mesh(bag.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=.00001)
# Tile 1002 carries the original loose webbing, including the empty
# tool loops. Replace it with the fitted lid and bedroll straps below.
uvs = bm.loops.layers.uv.active
old = [f for f in bm.faces if 1 <= f.loops[0][uvs].uv.x < 2]
bmesh.ops.delete(bm, geom=old, context="FACES")
# Tuck the coil against the roll instead of leaving a long rigid tail.
rope = [min(bm.verts, key=lambda v: v.co.z)]
rope[0].tag = True
for v in rope:
    for edge in v.link_edges:
        other = edge.other_vert(v)
        if not other.tag:
            other.tag = True
            rope.append(other)
for v in rope:
    v.co.z = seat.z - .37 + .63 * (v.co.z - seat.z + .37)
    v.co.y -= .012
shell = BVHTree.FromBMesh(bm)
bm.to_mesh(bag.data)
bm.free()
bpy.context.view_layer.objects.active = bag
bpy.ops.mesh.customdata_custom_splitnormals_clear()
for p in bag.data.polygons: p.use_smooth = True
bag.data.set_sharp_from_angle(angle=math.radians(52))

# The working bag contains the canvas UDIM only. The other islands used to
# repeat arbitrary canvas texels on leather, metal fittings and the bedroll.
# Append four 256px swatches of the pilot's own PBR maps to the 1024px canvas.
LEATHER, BRASS, STEEL, CLOTH = range(4)
def swatch(kind, u, v):
    return ((1024 + 6 + 244 * u) / 1280, 1 - (256 * kind + 6 + 244 * v) / 1024)


def pixels(image):
    w, h = image.size
    data = np.empty((h, w, 4), np.float32)
    image.pixels.foreach_get(data.ravel())
    return data[::-1]


def atlas(node, name, path):
    base = pixels(node.image)
    kit = pixels(bpy.data.images["Arah • " + name])
    weave = np.tile(kit[950:1462, 128:640, :3], (2, 2, 1))
    rgb = base[:, :, :3]
    if name == "Twill":
        # Keep the folds and edge wear of the original canvas, with a dusty
        # umber dye and the fine grain of the pilot's tunic.
        luma = rgb @ np.array([.3, .55, .15], np.float32)
        t = np.clip((luma - .25) * 2.15, 0, 1)[..., None]
        rgb[:] = (.1, .092, .088) + t * (.35, .295, .24) + .8 * (weave - weave.mean())
    elif name == "Relief":
        rgb[:, :, :2] += .35 * (weave[:, :, :2] - .5)
        rgb[:, :, 2] = np.sqrt(np.maximum(0, .25 - ((rgb[:, :, :2] - .5)**2).sum(axis=2))) + .5
    elif name == "Surface":
        rgb[:, :, 1] = np.clip(rgb[:, :, 1] * .94, .48, .94)
    trim = np.vstack([kit[:256, 512:768], kit[:256, 1280:], kit[256:512, 1024:1280], kit[850:1106, 285:541]])
    # Hem, seam and short stitches are baked once, including their relief.
    y, x = np.mgrid[:256, :256]
    edge = np.minimum(x, 255 - x)
    thread = np.exp(-((edge - 32) / 3)**2) * np.clip(4 - np.abs(y % 9 - 4), 0, 1)
    grain = thread - .48 * np.exp(-((edge - 32) / 8)**2) + .45 * np.exp(-((edge - 19) / 5)**2)
    leather = trim[:256, :, :3]
    if name == "Twill":
        leather *= np.where(edge < 15, .57, .91)[..., None]
        leather += grain[..., None] * (.34, .29, .21)
    elif name == "Relief":
        leather[:, :, 0] -= .55 * np.gradient(grain, axis=1)
        leather[:, :, 1] += .28 * np.gradient(grain, axis=0)
    data = np.hstack([base, trim])
    img = bpy.data.images.new("Pack " + name, 1280, 1024, alpha=False)
    img.colorspace_settings.name = node.image.colorspace_settings.name
    img.pixels.foreach_set(np.clip(data[::-1], 0, 1).ravel())
    img.filepath_raw = str(path / (name + ".png"))
    img.file_format = "PNG"
    img.save()
    img.pack()
    node.image = img


mat = bag.data.materials[0]
with tempfile.TemporaryDirectory() as tmp:
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE":
            name = node.image.name
            atlas(node, "Twill" if "BaseColor" in name else "Relief" if "Normal" in name else "Surface", Path(tmp))
mat.name = "Arah • Field pack"
uv = bag.data.uv_layers.active.data
for p in bag.data.polygons:
    tile = math.floor(sum(uv[i].uv.x for i in p.loop_indices) / len(p.vertices))
    for i in p.loop_indices:
        u, v = uv[i].uv
        if tile == 0:
            uv[i].uv = (u * .8, v)
        else:
            kind = BRASS
            if tile == 2:
                kind = STEEL if p.center.x > .145 else CLOTH
            uv[i].uv = swatch(kind, u - tile, 1 - v)

# Fitting marks measured on Harness in mm, in wardrobe space. The cross-section
# is guided by the outer edge of the shoulder pad, then turns vertical at the
# ribs. A guide avoids using noisy triangle normals on the folds of the scarf.
#     centre x,y,z        across the strap     width  fraction following the bag
shoulder = [
    ( 66, 267, 1454,     1, .45,   0,       35, 1),
    ( 87, 241, 1470,     1, .40, -.2,       37, 1),
    (110, 222, 1489,     1, .28, -.4,       40, .35),
    (139, 208, 1523,     1, .10, -.4,       48, 0),
    (155, 183, 1568,     1,   0, -.4,       52, 0),
    (162, 143, 1594,     1,   0, -.4,       54, 0),
    (165,  80, 1605,     1,   0, -.3,       54, 0),
    (163,  17, 1593,     1,   0, -.4,       55, 0),
    (151, -54, 1566,     1,   0, -.4,       54, 0),
    (146,-103, 1542,     1, .12, -.4,       50, 0),
    (136,-137, 1509,     1, .20, -.3,       46, 0),
    (125,-159, 1472,     1, .30, -.2,       43, 0),
    (127,-151, 1440,     1, .62,  .1,       42, 0),
    (132,-114, 1404,     1, .86,  .3,       39, 0),
    (139, -88, 1368,     1, 1.1,  .8,       36, 0),
    (157, -68, 1339,     1, 1.1, 1.7,       33, 0),
    (173, -40, 1302,    .5,  .6,   2,       32, 0),
    (191, -13, 1276,    .2,  .4,   2,       32, 0),
    (201,  21, 1263,     0, .14,   2,       32, 0),
    (197,  70, 1251,     0, .14,   2,       32, .1),
    (181, 131, 1236,     0, .25,   2,       32, .38),
    (158, 196, 1220,     0, .25,   2,       32, .8),
    (140, 250, 1207,     0, .25,   2,       32, 1),
    (112, 306, 1195,     0, .25,   2,       32, 1),
]
# The sternum tie sits across the two existing diagonal harness straps.
sternum = [
    (-125, -159, 1444,   0, 0, 1,    24, 0),
    ( -91, -196, 1441,   0, 0, 1,    24, 0),
    ( -65, -204, 1438,   0, 0, 1,    24, 0),
    (   0, -208, 1437,   0, 0, 1,    24, 0),
    (  65, -204, 1438,   0, 0, 1,    24, 0),
    (  91, -196, 1441,   0, 0, 1,    24, 0),
    ( 125, -159, 1444,   0, 0, 1,    24, 0),
]

# Copy weights from the existing leather harness. Each cross-section and
# the metal attached to it are a unit, including the transition to PackAnchor.
harness = bpy.data.objects["Harness"]
tree = KDTree(len(harness.data.vertices))
for v in harness.data.vertices: tree.insert(harness.matrix_world @ v.co, v.index)
tree.balance()


def influences(point, anchor):
    if anchor >= 1:
        return {"PackAnchor": 1}
    # The chest clasp and the padded yoke sit on the upper breastplate.
    if point.z >= 1.435:
        return {"mixamorigSpine2": 1 - anchor, "PackAnchor": anchor}
    mix = {}
    for _, i, d in tree.find_n(point, 6):
        for g in harness.data.vertices[i].groups:
            name = harness.vertex_groups[g.group].name.replace(":", "")
            mix[name] = mix.get(name, 0) + g.weight / (.01 + d)
    total = sum(mix.values())
    return {**{n: (1 - anchor) * w / total for n, w in mix.items()}, "PackAnchor": anchor}


def frames(marks, side=1):
    # A smooth path through each fitting mark, including the original end points.
    rows = np.array(marks, dtype=float)
    rows[:, [0, 3]] *= side
    samples = []
    for i in range(len(rows) - 1):
        a, b, c, d = rows[[max(i-1, 0), i, i+1, min(i+2, len(rows)-1)]]
        for t in (0, .5):
            samples.append(b + .5*t*((c-a) + t*((2*a-5*b+4*c-d) + t*(3*(b-c)+d-a))))
    samples.append(rows[-1])
    path = [Vector(v[:3]) * .001 for v in samples]
    result = []
    for i, (p, row) in enumerate(zip(path, samples)):
        along = (path[min(i+1, len(path)-1)] - path[max(i-1, 0)]).normalized()
        up = along.cross(Vector(row[3:6])).normalized() * side
        across = up.cross(along)
        result.append((p, across, up, row[6]*.001, influences(p, max(0, row[7]))))
    return result


verts, faces, tex, weights = [], [], [], []


def ribbon(sections, kind, height=.008):
    # Rounded, slightly crowned leather with recessed edges. UV length follows
    # the curve, so stitching runs along both edges even on the shoulder.
    profile = [(-.5, 0), (-.5, .66), (-.44, .92), (0, 1), (.44, .92), (.5, .66), (.5, 0)]
    size = len(profile)
    distance = 0
    for i, (p, across, up, width, mix) in enumerate(sections):
        start = len(verts)
        step = (p - sections[i-1][0]).length if i else 0
        if distance + step > .23: distance = 0
        for j, (x, z) in enumerate(profile):
            verts.append(p + across * (x*width) + up * (z*height))
            weights.append(mix)
            if not i: continue
            a, b = start+j, start+(j+1)%size
            faces.append((a-size, a, b, b-size))
            u = .5 + x
            v = .5 + profile[(j+1)%size][0]
            if u == v: v = .5 + x*.91
            tex.extend(swatch(kind, s, t / .23) for s, t in
                       [(u, distance), (u, distance+step), (v, distance+step), (v, distance)])
        distance += step
        if i in (0, len(sections)-1):
            end = list(range(size)) if not i else list(reversed(range(size)))
            faces.append(tuple(start+j for j in end))
            tex.extend(swatch(kind, .5 + profile[j][0], .6 + .04*profile[j][1]) for j in end)


def fitting(section, width, length, height, kind, offset=0, level=.005):
    # Chamfered sliders, keepers and the latch, all within the strap draw call.
    p, across, up, _, mix = section
    along = across.cross(up)
    centre = p + up * level + along * offset
    x, y = width / 2, length / 2
    r = min(.008, x*.42, y*.42)
    edge = [(-x+r,-y), (x-r,-y), (x,-y+r), (x,y-r), (x-r,y), (-x+r,y), (-x,y-r), (-x,-y+r)]
    base = len(verts)
    for z, k in [(0, 1), (height, .92)]:
        for u, v in edge:
            verts.append(centre + across*(u*k) + along*(v*k) + up*z)
            weights.append(mix)
    for face in [tuple(range(8)), tuple(reversed(range(8, 16))),
                 *((i, i+8, (i+1)%8+8, (i+1)%8) for i in range(8))]:
        faces.append(tuple(base+j for j in face))
        for j in face:
            u,v = edge[j%8]
            tex.append(swatch(kind, .48 + u*9, .55 + v*9 + .03*(j//8)))


# Tension the lid over the two front pockets. The offset is the centre of
# the actual pockets, which sit left of centre to clear the bottle.
def cinch(x, points):
    path = frames([(x, seat.y*1000 + y, seat.z*1000 - z, -1, 0, 0, 26, 1)
                   for y, z in points])
    ribbon(path, LEATHER, .006)
    return path


for x in (-90, 50):
    strap = cinch(x, [(46, 106), (80, 84), (132, 87), (165, 99),
                   (188, 127), (201, 174), (225, 210), (262, 223),
                   (266, 238), (258, 270), (255, 298), (242, 321)])
    fitting(strap[10], .036, .020, .007, BRASS)
    fitting(strap[10], .025, .011, .004, LEATHER, level=.010)
    fitting(strap[18], .039, .044, .007, STEEL)
    fitting(strap[18], .029, .031, .005, BRASS, level=.011)
    fitting(strap[18], .023, .018, .004, LEATHER, level=.015)

    # Trace the actual radius of the roll under each binding.
    centre = seat + Vector((x*.001, .087, -.525))
    wrap = [(184, 441), (172, 466)]
    for a in np.linspace(-.45, math.pi + .52, 11):
        direction = Vector((0, math.cos(a), -math.sin(a)))
        hit = shell.ray_cast(centre, direction, .1)[0] - seat
        wrap.append((hit.y*1000, -hit.z*1000))
    loop = cinch(x, wrap + [(58, 443)])
    fitting(loop[6], .034, .027, .006, BRASS)
    fitting(loop[6], .023, .016, .004, LEATHER, level=.010)

# The bevels repeat those on the pilot's breastplate.
badge = (seat + Vector((-.02, .208, -.17)), Vector((-1, 0, 0)), Vector((0, .98, .2)), .09, None)
fitting(badge, .091, .061, .014, LEATHER, level=-.003)
fitting(badge, .081, .051, .007, STEEL, level=.010)
# Small inset diamond matching the fasteners on the back plate.
centre, across, up, width, _ = badge
diamond = (centre, (across + across.cross(up)).normalized(), up, width, None)
fitting(diamond, .028, .028, .004, BRASS, level=.017)
fitting(diamond, .016, .016, .003, STEEL, level=.021)

# Right side of the pack (-X in the wardrobe). The two exposed saddles
# meet the inner face of the weapon at BackMount's X=0 in back-carry.ts.
rail = seat + Vector((-.17, .125, -.27))
across = Vector((0, math.cos(.08), math.sin(.08)))
out = Vector((-1, 0, 0))
carrier = (rail, across, out, .09, None)
fitting(carrier, .098, .334, .056, LEATHER, level=-.082)
fitting(carrier, .067, .308, .009, STEEL, level=-.028)
for station in (-.136, .136):
    fitting(carrier, .133, .060, .054, LEATHER, station, -.072)
    fitting(carrier, .121, .046, .018, STEEL, station, -.021)
    fitting(carrier, .070, .034, .009, BRASS, station, -.005)
    for edge in (-.05, .05):
        bolt = (rail + across * edge, across, out, .015, None)
        fitting(bolt, .015, .015, .007, BRASS, station, -.005)

panel = bpy.data.meshes.new("Lid")
panel.from_pydata(verts, [], faces)
panel.materials.append(mat)
layer = panel.uv_layers.new(name=bag.data.uv_layers.active.name)
for l in panel.loops: layer.data[l.index].uv = tex[l.index]
for poly in panel.polygons: poly.use_smooth = True
panel.set_sharp_from_angle(angle=math.radians(50))
lid = bpy.data.objects.new("Lid", panel)
bpy.context.scene.collection.objects.link(lid)
bpy.ops.object.select_all(action="DESELECT")
bag.select_set(True)
lid.select_set(True)
bpy.context.view_layer.objects.active = bag
bpy.ops.object.join()
verts, faces, tex, weights = [], [], [], []

for side in (-1, 1):
    strap = frames(shoulder, side)
    ribbon(strap, LEATHER)
    for index in (3, 11, 20):
        cross = strap[2*index]
        width = cross[3]
        fitting(cross, width+.009, .024, .007, BRASS)
        fitting(cross, width-.002, .014, .005, LEATHER, level=.010)

tie = frames(sternum)
ribbon(tie, LEATHER, .006)
fitting(tie[6], .036, .057, .010, STEEL)
fitting(tie[6], .026, .042, .005, BRASS, level=.014)
fitting(tie[6], .017, .027, .004, LEATHER, level=.018)
for end in (tie[0], tie[-1]): fitting(end, .036, .020, .008, STEEL)

mesh = bpy.data.meshes.new("PackStraps")
mesh.from_pydata(verts, [], faces)
straps = bpy.data.objects.new("PackStraps", mesh)
bpy.context.scene.collection.objects.link(straps)
mesh.materials.append(mat)
layer = mesh.uv_layers.new(name="UVMap")
for l in mesh.loops: layer.data[l.index].uv = tex[l.index]
bones = sorted({name for mix in weights for name in mix})
ids = mesh.attributes.new("_BONES", "FLOAT_COLOR", "POINT")
values = mesh.attributes.new("_WEIGHTS", "FLOAT_COLOR", "POINT")
for i, mix in enumerate(weights):
    parts = sorted(mix.items(), key=lambda item: -item[1])
    assert len(parts) <= 4
    parts.extend([(bones[0], 0)] * (4 - len(parts)))
    ids.data[i].color = [bones.index(n) for n, _ in parts]
    values.data[i].color = [w for _, w in parts]
straps["bones"] = ",".join(bones)
mesh.calc_loop_triangles()
print("straps", len(mesh.loop_triangles), "triangles", bones)

if len(args) > 1:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "STUDIO"; sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x, sc.render.resolution_y = 900, 900
    sc.world = bpy.data.worlds.new("w"); sc.world.color = (.5, .5, .5)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; cam.data.ortho_scale = .95
    for ob in sc.objects:
        ob.hide_render = ob.type != "MESH" or not (ob in (bag, straps) or ob.get("arah_slot") or ob.name == "Portrait")
    base = args[1].rsplit(".", 1)[0]
    for name, degrees in (("front", 0), ("side", 90), ("back", 180), ("quarter", 140)):
        a = math.radians(degrees)
        cam.location = (-4 * math.sin(a), -4 * math.cos(a), 1.25)
        cam.rotation_euler = (math.pi / 2, 0, -a)
        sc.render.filepath = f"{base}-{name}.png"; bpy.ops.render.render(write_still=True)

# The file is in the pilot's model space: the armature of the wardrobe is turned half a circle.
mesh.transform(turn)
pivot = turn @ seat
bag.data.transform(Matrix.Translation(-pivot) @ turn)
bag.location = pivot
bag.name = bag.data.name = "FieldPack"
# Smooth along the strap, hard at its edges; flat faces would be written without normals.
for poly in mesh.polygons: poly.use_smooth = True
mesh.set_sharp_from_angle(angle=math.radians(50))
bpy.ops.object.select_all(action="DESELECT")
bag.select_set(True); straps.select_set(True)
bpy.ops.export_scene.gltf(filepath="public/3d-models/arah/pack.glb", export_format="GLB", use_selection=True,
                          export_draco_mesh_compression_enable=False, export_image_format="WEBP",
                          export_image_quality=82, export_apply=True, export_extras=True, export_attributes=True, export_vertex_color="NONE",
                          export_yup=True)
