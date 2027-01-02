"""The sand-coloured 4x4 of the post, from the Toyota of the stylized world: fewer faces, paint, a closed body and a roof rack.

  Blender -b --factory-startup --python scripts/redwall-truck.py -- public/3d-models/stylized-world/car_toyota.glb public/3d-models/redwall/truck.glb [preview.png]

Nodes: body, door-l, door-r (at the hinge), wheel-fl/fr/rl/rr (at the hub), steer (on its column), far (all of it, 7000 faces). +Z of glTF is the front."""
import bpy, sys, math
from mathutils import Vector, Matrix
src, out, *look = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
LOOK = {"paint": ((.5, .37, .19), .55, 0), "dark": ((.022, .023, .025), .7, 0), "metal": ((.2, .21, .22), .45, .7), "tyre": ((.018, .018, .019), .92, 0), "rim": ((.34, .3, .22), .6, .2), "cabin": ((.05, .046, .042), .85, 0),
  "seat": ((.12, .085, .055), .9, 0), "lamp": ((.85, .85, .8), .15, 0), "amber": ((.8, .25, .03), .3, 0), "stop": ((.45, .02, .015), .3, 0), "glass": ((.05, .07, .075), .08, 0), "snow": ((.82, .87, .93), .95, 0)}
mats = {}
for k, (c, r, m) in LOOK.items():
    x = mats[k] = bpy.data.materials.new(k); x.use_nodes = True; b = x.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Roughness"].default_value = r; b.inputs["Metallic"].default_value = m
    if k == "glass": b.inputs["Alpha"].default_value = .42; x.surface_render_method = "BLENDED"
def only(*os):
    bpy.ops.object.select_all(action="DESELECT")
    for o in os: o.select_set(True)
    bpy.context.view_layer.objects.active = os[0]
def box(o): c = [o.matrix_world @ Vector(b) for b in o.bound_box]; return [min(v[k] for v in c) for k in range(3)], [max(v[k] for v in c) for k in range(3)]
def split(o):
    only(o); bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM"); bpy.ops.object.transform_apply()
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=.0005); bpy.ops.mesh.separate(type="LOOSE"); bpy.ops.object.mode_set(mode="OBJECT")
    return list(bpy.context.selected_objects)
def paint(o, k): o.data.materials.clear(); o.data.materials.append(mats[k]); o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
def join(name, parts, faces, at=(0, 0, 0)):
    only(*parts); bpy.ops.object.join() if len(parts) > 1 else None; o = bpy.context.view_layer.objects.active; o.name = o.data.name = name
    for a in [a.name for a in o.data.color_attributes]: o.data.color_attributes.remove(o.data.color_attributes[a])
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > faces: m = o.modifiers.new("d", "DECIMATE"); m.ratio = faces / n; only(o); bpy.ops.object.modifier_apply(modifier="d")
    only(o); bpy.ops.object.shade_smooth_by_angle(angle=.6); o.data.transform(Matrix.Translation(-Vector(at))); o.location = at; return o
near = lambda a, b: all(abs(x - y) < .025 for x, y in zip(a, b))

body, keep = split(bpy.data.objects["Toyotabody"]), {"l": [], "r": []}
PAINT = [((-.93, .21, 1.2), .07), ((-.85, .21, 1.2), 0), ((-.93, .21, .68), 0), ((.89, .21, .68), 0), ((-.87, .22, .68), 0), ((.86, .22, .68), 0), ((-.93, .22, .68), 0), ((-.87, .18, 1.07), 0), ((-.86, 2.42, .79), 0), ((-.86, 2.39, 1.2), 0), ((-.85, -1.03, 1.32), 0),
  ((-.83, -2.37, .79), 0), ((-.78, -2.37, 1.14), 0), ((-.94, -.09, .46), 0), ((.72, -.09, .46), 0), ((-.95, -2.37, .46), 0), ((.76, -2.37, .46), 0), ((-.94, -1.02, .54), 0), ((.72, -1.02, .54), 0), ((-.93, 2.35, .68), 0), ((.86, 2.35, .68), 0)]
rest = []
for o in body:
    lo, hi = box(o); glass = "transp" in o.data.materials[o.data.polygons[0].material_index].name; c = [(a + b) / 2 for a, b in zip(lo, hi)]; size = max(b - a for a, b in zip(lo, hi))
    # The spare wheel and the bars behind the cab make room for the closed body.
    if near(lo, (-.06, .29, .78)) or near(lo, (-.89, .22, 1.23)) or (abs(lo[1] - .23) < .03 and abs(lo[2] - 1.4) < .04 and size < .7): bpy.data.objects.remove(o); continue
    if glass:
        front = c[1] < -2.2; paint(o, "glass" if size > .4 else "amber" if abs(c[0]) > .8 and front else "lamp" if front else "stop" if c[1] > 2 else "metal")
        if abs(c[0]) > .74 and size > .8: keep["l" if c[0] > 0 else "r"].append(o); continue
    elif any(near(lo, p) for p, _ in PAINT): paint(o, "paint")
    elif c[1] < -2.2 and .9 < c[2] < 1.1 and .45 < abs(c[0]) < .72 and size < .35: paint(o, "lamp")
    elif c[1] < -2.1 and abs(c[0]) > .8 and .85 < c[2] < 1.2 and size < .35: paint(o, "amber")
    elif c[1] > 2.4 and abs(c[0]) > .4 and size < .4 and .6 < c[2] < .8: paint(o, "stop")
    else: paint(o, "dark")
    rest.append(o)
for name, k in (("suspension", "dark"), ("interior", "cabin"), ("dashboard", "dark"), ("seat", "seat")):
    o = bpy.data.objects[name]; only(o); bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM"); bpy.ops.object.transform_apply(); paint(o, k)
    m = o.modifiers.new("d", "DECIMATE"); m.ratio = .22; bpy.ops.object.modifier_apply(modifier="d"); rest.append(o)

# The closed body over the bed, and the rack.
def slab(x0, x1, y0, y1, z0, z1, k, bevel=0, lean=0):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = (x1 - x0, y1 - y0, z1 - z0); o.location = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); bpy.ops.object.transform_apply()
    for v in o.data.vertices:
        if lean and v.co.z > (z0 + z1) / 2: v.co.x *= 1 - lean
    if bevel: m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = 3; bpy.ops.object.modifier_apply(modifier="b")
    paint(o, k); rest.append(o); return o
def rod(a, b, r=.018, k="dark"):
    a, b = Vector(a), Vector(b); bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=r, depth=(b - a).length); o = bpy.context.object; o.rotation_euler = (b - a).to_track_quat("Z", "Y").to_euler(); o.location = (a + b) / 2; bpy.ops.object.transform_apply(); paint(o, k); rest.append(o)
slab(-.93, .93, .24, 2.44, 1.22, 2.06, "paint", .05, .07)
for side in (-1, 1):
    for y in (.55, 1.3): o = slab(side * .885 - .03, side * .885 + .03, y, y + .55, 1.5, 1.82, "glass", .01); 
    for y in (.5, 1.25): slab(side * .9 - .03, side * .9 + .012, y, y + .65, 1.45, 1.49, "dark"); slab(side * .875 - .03, side * .875 + .012, y, y + .65, 1.83, 1.87, "dark")
    rod((side * .95, .3, 1.24), (side * .95, 2.4, 1.24), .02)
slab(-.012, .012, 2.43, 2.462, 1.3, 1.98, "dark"); slab(-.6, -.15, 2.42, 2.45, 1.6, 1.85, "glass"); slab(.15, .6, 2.42, 2.45, 1.6, 1.85, "glass"); slab(.03, .07, 2.44, 2.5, 1.38, 1.5, "metal")
for z in (2.12, 2.27):
    for side in (-1, 1): rod((side * .74, -.62, z), (side * .74, 2.2, z))
    for y in (-.62, 2.2): rod((-.74, y, z), (.74, y, z))
for y in (-.62, .1, .8, 1.5, 2.2):
    rod((-.74, y, 2.12), (.74, y, 2.12), .014)
    for side in (-1, 1): rod((side * .74, y, 2.02), (side * .74, y, 2.27), .016)
slab(-.55, .1, .95, 1.75, 2.13, 2.42, "dark", .04); slab(.2, .62, .9, 1.3, 2.13, 2.48, "paint", .03); slab(.2, .62, 1.4, 1.75, 2.13, 2.42, "metal", .03)
slab(-.57, .12, .93, 1.77, 2.42, 2.47, "snow", .02); slab(-.8, .8, 1.85, 2.35, 2.055, 2.1, "snow", .02)
for x in (-.5, -.17, .17, .5): bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=.085, depth=.09, rotation=(math.pi / 2, 0, 0), location=(x, -.68, 2.24)); o = bpy.context.object; bpy.ops.object.transform_apply(); paint(o, "dark"); rest.append(o); bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=.07, depth=.02, rotation=(math.pi / 2, 0, 0), location=(x, -.73, 2.24)); o = bpy.context.object; bpy.ops.object.transform_apply(); paint(o, "lamp"); rest.append(o)
made = [join("body", rest, 62000)]

for side, name in (("l", "door"), ("r", "door1")):
    parts = split(bpy.data.objects[name]); big = max(parts, key=lambda p: len(p.data.polygons)); sign = 1 if side == "l" else -1
    for p in parts: lo, hi = box(p); paint(p, "paint" if (hi[1] - lo[1]) > .75 and hi[2] - lo[2] > .5 else "dark")
    made.append(join("door-" + side, parts + keep[side], 6500, (sign * .9, -1, .95)))
for old, tag in (("frontwheel", "f"), ("tailwheel", "r")):
    parts = split(bpy.data.objects[old])
    for p in parts:
        lo, hi = box(p); paint(p, "tyre" if hi[2] - lo[2] > .6 else "rim" if hi[2] - lo[2] > .25 else "dark")
    halves = {k: [p for p in parts if (box(p)[0][0] + box(p)[1][0]) * k > 0] for k in (1, -1)}
    for side, sign in (("l", 1), ("r", -1)):
        mine = halves[sign]; los, his = zip(*(box(p) for p in mine)); lo = [min(v[k] for v in los) for k in range(3)]; hi = [max(v[k] for v in his) for k in range(3)]
        made.append(join(f"wheel-{tag}{side}", mine, 5200, [(a + b) / 2 for a, b in zip(lo, hi)])); print("WHEEL", tag, side, [round((a + b) / 2, 3) for a, b in zip(lo, hi)], "radius", round((hi[2] - lo[2]) / 2, 3))
o = bpy.data.objects["steeringwheel"]; only(o); bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM"); bpy.ops.object.transform_apply(); paint(o, "dark"); lo, hi = box(o); made.append(join("steer", [o], 2600, [(a + b) / 2 for a, b in zip(lo, hi)]))
# The whole truck in a few thousand faces: what is seen from afar and what casts the shadow.
twins = []
for o in made: t = o.copy(); t.data = o.data.copy(); bpy.context.collection.objects.link(t); twins.append(t)
only(*twins); bpy.ops.object.transform_apply(); made.append(join("far", twins, 7000))
for o in list(bpy.data.objects):
    if o not in made: bpy.data.objects.remove(o)
for o in made: print("PART", o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), [round(v, 2) for v in o.location], [m.name for m in o.data.materials])
only(*made); bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_texcoords=False, export_yup=True)
if look:
    s = bpy.context.scene; s.render.engine = "BLENDER_EEVEE"; s.render.resolution_x, s.render.resolution_y = 900, 560; cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); s.collection.objects.link(cam); s.camera = cam; cam.data.lens = 42
    w = s.world = bpy.data.worlds.new("w"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.5, .58, .62, 1); sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); sun.data.energy = 3; sun.rotation_euler = (.9, .2, .6); s.collection.objects.link(sun)
    for k, p in enumerate(((4.5, -5.5, 2.6), (-4.5, 5.5, 2.8), (3.2, -.4, 2.0))): cam.location = p; cam.rotation_euler = (Vector((0, -.3 if k == 2 else 0, 1.1)) - cam.location).to_track_quat("-Z", "Y").to_euler(); s.render.filepath = f"{look[0]}{k}.png"; bpy.ops.render.render(write_still=True)
