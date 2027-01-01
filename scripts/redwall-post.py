"""Builds the post under the red wall: a garage with a gallery and a wing with two floors, open to walk through.

  Blender -b --factory-startup --python scripts/redwall-post.py -- <materials dir> <out dir>
  node scripts/redwall-post.mjs <out dir>

<materials dir>/<id>/Diffuse.jpg and nor_gl.jpg come from Poly Haven, CC0, 1K.
post-shell.glb is solid, post-trim.glb is only seen. X to the right, -Y is the front, Z up, the floor is 0."""
import bpy, sys, math, json
import numpy as np
src, out = sys.argv[sys.argv.index("--") + 1:][:2]
# name: texture, metres of one repeat. The finish of each is set in redwall-post.mjs.
MATS = {"concrete": ("concrete_wall_006", 3), "inner": ("concrete_wall_006", 3), "plaster": ("white_rough_plaster", 3), "room": ("plastered_wall_03", 2.5),
  "floor": ("hangar_concrete_floor", 3), "plate": ("metal_plate", 1), "roof": ("corrugated_iron_03", 1.6), "red": ("rusty_painted_metal", 2), "boards": ("wood_floor_worn", 2),
  "shutter": ("painted_metal_shutter", 1.2), "steel": (None, 1), "snow": (None, 1), "glass": (None, 1), "warm": (None, 1), "dark": (None, 1)}
bpy.ops.wm.read_factory_settings(use_empty=True)
images, made = {}, {}
def material(name):
    if name in made: return made[name]
    m = made[name] = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes["Principled BSDF"]; id = MATS[name][0]
    if id:
        for key in ("Diffuse", "nor_gl"):
            if (id, key) not in images: images[id, key] = bpy.data.images.load(f"{src}/{id}/{key}.jpg")
            n = t.nodes.new("ShaderNodeTexImage"); n.image = images[id, key]
            if key == "Diffuse": t.links.new(n.outputs[0], b.inputs["Base Color"])
            else:
                n.image.colorspace_settings.name = "Non-Color"; k = t.nodes.new("ShaderNodeNormalMap"); t.links.new(n.outputs[0], k.inputs["Color"]); t.links.new(k.outputs[0], b.inputs["Normal"])
    return m

class Model:
    def __init__(s): s.v, s.f, s.m, s.smooth = [], [], [], []
    def face(s, pts, mat, smooth=False):
        i = len(s.v); s.v += pts; s.f.append(range(i, i + len(pts))); s.m.append(mat); s.smooth.append(smooth)
    def box(s, x0, x1, y0, y1, z0, z1, mat, **own):
        """`own`: another material for a side: l r f b d u."""
        a = lambda x, y, z: (x, y, z); g = lambda k: own.get(k, mat)
        for k, q in dict(l=[(x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)], r=[(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)],
            f=[(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], b=[(x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)],
            d=[(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)], u=[(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]).items():
            if g(k): s.face(q, g(k))
    def prism(s, pts, y0, y1, mat, top=None, under=None):
        """`pts` in X and Z, counted round as seen from the front."""
        s.face([(x, y0, z) for x, z in pts], mat); s.face([(x, y1, z) for x, z in reversed(pts)], mat)
        for (ax, az), (bx, bz) in zip(pts, pts[1:] + pts[:1]):
            way = bx - ax; s.face([(ax, y0, az), (ax, y1, az), (bx, y1, bz), (bx, y0, bz)], under if way > .3 and under else top if way < -.3 and top else mat)
    def rod(s, a, b, r, mat, n=8):
        a, b = np.array(a, float), np.array(b, float); d = (b - a) / np.linalg.norm(b - a); u = np.cross(d, (0, 0, 1) if abs(d[2]) < .9 else (1, 0, 0)); u /= np.linalg.norm(u); w = np.cross(d, u)
        ring = [u * math.cos(k * 2 * math.pi / n) * r + w * math.sin(k * 2 * math.pi / n) * r for k in range(n)]
        for k in range(n): q, p = ring[k], ring[(k + 1) % n]; s.face([tuple(a + p), tuple(a + q), tuple(b + q), tuple(b + p)], mat, True)
        s.face([tuple(a + q) for q in ring], mat); s.face([tuple(b + q) for q in reversed(ring)], mat)
    def path(s, pts, r, mat):
        for a, b in zip(pts, pts[1:]): s.rod(a, b, r, mat)
    def wall(s, axis, at, to, lo, hi, top, holes, outer, inner, out, base=-.9):
        """A wall along X or Y between `at` and `to` deep, with openings (from, to, bottom, top). `out`: -1 or 1."""
        us = sorted({lo, hi, *[h[0] for h in holes], *[h[1] for h in holes]})
        for a, b in zip(us, us[1:]):
            mid = (a + b) / 2; cuts = sorted((h[2], h[3]) for h in holes if h[0] < mid < h[1]); z = base
            for z0, z1 in [*cuts, (top, top)]:
                if z0 > z + .001:
                    if axis == "x": s.box(a, b, at, to, z, z0, outer, **({"b": inner} if out < 0 else {"f": inner}))
                    else: s.box(at, to, a, b, z, z0, outer, **({"r": inner} if out < 0 else {"l": inner}))
                z = z1
    def rail(s, a, b, mat="steel"):
        a, b = np.array(a, float), np.array(b, float); n = max(1, round(np.linalg.norm(b - a) / 1.4)); up = np.array((0, 0, 1.))
        for i in range(n + 1): p = a + (b - a) * i / n; s.rod(p, p + up * 1.02, .025, mat, 6)
        for h in (.5, 1.02): s.rod(a + up * h, b + up * h, .025, mat, 6)
    def save(s, name):
        me = bpy.data.meshes.new(name); me.from_pydata(s.v, [], [list(f) for f in s.f]); names = sorted(set(s.m))
        for n in names: me.materials.append(material(n))
        uv = me.uv_layers.new(name="UVMap")
        for p, m, sm in zip(me.polygons, s.m, s.smooth):
            p.material_index = names.index(m); p.use_smooth = sm; size = MATS[m][1]; n = p.normal; k = max(range(3), key=lambda i: abs(n[i]))
            for l in p.loop_indices:
                c = me.vertices[me.loops[l].vertex_index].co; a = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[k]; uv.data[l].uv = (a[0] / size, a[1] / size)
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        for q in bpy.data.objects: q.select_set(q == o)
        bpy.ops.export_scene.gltf(filepath=f"{out}/{name}.glb", export_format="GLB", use_selection=True, export_image_format="WEBP", export_image_quality=82, export_tangents=False, export_yup=True)
        lo, hi = np.min(s.v, 0), np.max(s.v, 0); return {"center": [round((lo[0] + hi[0]) / 2, 4), round(float(lo[2]), 4), round(-(lo[1] + hi[1]) / 2, 4)], "faces": len(s.f)}

W, T = Model(), Model()
# ---- the garage
STRIPS = [(c - 1.8, c + 1.8, 4.3, 5.05) for c in (-5.5, 0, 5.5)]
W.wall("x", -5.5, -5.2, -8.5, 8.5, 6, [(-2.1, 2.1, 0, 3.6), (-5.5, -4.5, 0, 2.15), (-7.6, -6.7, 1.2, 2), (3.7, 4.7, 0, 2.15), *STRIPS], "concrete", "inner", -1)
BACK = [(c - 1, c + 1, 4.3, 4.9) for c in (-5.5, 0, 5.5)]
W.wall("x", 5.2, 5.5, -8.5, 8.5, 6, BACK, "concrete", "inner", 1)
W.wall("y", 8.2, 8.5, -5.2, 5.2, 6, [], "concrete", "inner", 1)
W.wall("y", -8.5, -8.2, -5.2, 5.2, 6, [(-.6, .5, 0, 2.15), (3, 4, 2.85, 4.95)], "concrete", "inner", -1)
for y0, y1 in ((-5.5, -5.2), (5.2, 5.5)): W.prism([(-8.5, 6), (8.5, 6), (0, 6.85)], y0, y1, "concrete")
for side in (-1, 1):
    a, b = (9 * side, 5.93), (0, 6.83); q = [a, b, (0, 7), (9 * side, 6.1)]; W.prism(q if side < 0 else q[::-1], -6, 6, "steel", top="steel", under="roof")
    q = [(9.05 * side, 6.1), (0, 7), (0, 7.3), (4 * side, 6.95), (8.7 * side, 6.38), (9.08 * side, 6.24)]; W.prism(q if side < 0 else q[::-1], -6.06, 6.06, "snow")
W.box(-8.48, 8.48, -5.48, 5.48, -.9, 0, "concrete", u="floor")
W.prism([(-2.4, -.5), (2.4, -.5), (2.4, 0), (-2.4, 0)], -5.55, -5.5, "floor")
def ramp(x0, x1, y0, y1, drop): W.face([(x0, y1, -drop), (x1, y1, -drop), (x1, y0, 0), (x0, y0, 0)], "floor"); W.face([(x0, y1, -drop), (x0, y0, 0), (x0, y0, -drop)], "floor"); W.face([(x1, y1, -drop), (x1, y0, -drop), (x1, y0, 0)], "floor")
ramp(-2.4, 2.4, -5.5, -7.6, .5); ramp(-5.7, -4.3, -5.5, -6.9, .5)
# Gallery along the back wall, with a landing where the stairs arrive.
W.box(-8.2, 8.2, 2.2, 5.2, 2.7, 2.85, "steel", u="plate"); W.box(6.2, 8.2, 1, 2.2, 2.7, 2.85, "steel", u="plate")
W.rail((-8.1, 2.25, 2.85), (6.2, 2.25, 2.85)); W.rail((6.2, 1.05, 2.85), (8.15, 1.05, 2.85))
for x in (-5.5, 0, 6.3): W.box(x - .09, x + .09, 2.25, 2.43, 0, 2.7, "steel")
W.box(-8.2, 8.2, 2.2, 2.34, 2.48, 2.7, "steel")
for y in (-2.9, 0, 2.9):
    for x in (-8.08, 8.08) if y else (8.08,): W.box(x - .12, x + .12, y - .12, y + .12, 0, 5.9, "steel")
    T.box(-8, 8, y - .07, y + .07, 5.62, 5.76, "steel")
    for x in np.arange(-7, 7.1, 2): T.rod((x, y, 5.7), (x + (1 if x < 0 else -1), y, 6.68 - abs(x) * .09), .035, "steel", 6)
# ---- the wing
L = -19.5
HIGH = [(-18.7, -17.6), (-16.8, -15.2), (-14.2, -12.6), (-11.6, -10.3)]
W.wall("x", -4.2, -3.95, L, -8.5, 5.2, [(-11.7, -10.7, 0, 2.15), (-15.8, -14.6, 1.1, 2), *[(a, b, 3.55, 4.4) for a, b in HIGH]], "plaster", "room", -1)
W.wall("x", 3.95, 4.2, L, -8.5, 5.2, [(-17.5, -16.3, 1.2, 2), (-13, -11.6, 3.6, 4.3)], "plaster", "room", 1)
W.wall("y", L, L + .25, -3.95, 3.95, 5.2, [(-2.9, -1.9, 2.85, 4.95)], "plaster", "room", -1)
for y0, y1 in ((-4.2, -3.95), (3.95, 4.2)): W.prism([(L, 5.2), (-8.5, 5.2), (-8.5, 5.75)], y0, y1, "plaster")
W.prism([(L - .35, 5.16), (-8.5, 5.72), (-8.5, 5.9), (L - .35, 5.34)], -4.6, 4.6, "steel", under="roof"); W.prism([(L - .4, 5.34), (-8.5, 5.9), (-8.5, 6.16), (L - .1, 5.62), (L - .43, 5.5)], -4.66, 4.66, "snow")
W.box(L + .02, -8.5, -4.18, 4.18, -.9, 0, "concrete", u="boards"); W.box(L + .25, -8.5, -3.95, 3.95, 2.62, 2.85, "room", u="boards")
W.wall("y", -14.1, -13.95, -3.95, 3.95, 2.62, [(-.6, .5, 0, 2.1)], "room", "room", -1, 0)
ramp(-11.9, -10.5, -4.2, -5.6, .5)
# Landing of the outer stairs under the red canopy.
W.box(-21.1, L, -3.2, -1.6, 2.7, 2.85, "steel", u="plate"); W.rail((-21.05, -1.65, 2.85), (L, -1.65, 2.85)); W.rail((-21.05, -3.2, 2.85), (-21.05, -1.65, 2.85))
for x, y in ((-21, -3.1), (-21, -1.7), (-22.3, -4.6), (-22.3, -.9), (-19.8, -4.6)): W.box(x - .05, x + .05, y - .05, y + .05, -.9, 2.7 if x == -21 else 5.0, "red")
W.prism([(-22.7, 4.95), (L, 5.1), (L, 5.18), (-22.7, 5.03)], -5, -.5, "red"); W.prism([(-22.73, 5.03), (L, 5.18), (L, 5.36), (-22.6, 5.2)], -5.03, -.47, "snow")
# ---- what the eye needs and the feet do not
def panes(x0, x1, y, z0, z1, n, mat="glass"):
    T.face([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], mat); T.face([(x1, y + .02, z0), (x0, y + .02, z0), (x0, y + .02, z1), (x1, y + .02, z1)], mat)
    for i in range(n + 1): x = x0 + (x1 - x0) * i / n; T.box(x - .035, x + .035, y - .05, y + .07, z0, z1, "steel")
    for z in (z0, z1): T.box(x0 - .05, x1 + .05, y - .06, y + .08, z - .04, z + .04, "steel")
for a, b, z0, z1 in STRIPS: panes(a, b, -5.36, z0, z1, 6); T.box(a - .15, b + .15, -5.62, -5.5, z0 - .14, z0 - .06, "concrete"); T.box(a - .1, b + .1, -5.66, -5.5, z0 - .06, z0 + .02, "snow")
for a, b, z0, z1 in BACK: panes(a, b, 5.34, z0, z1, 3)
panes(-7.6, -6.7, -5.36, 1.2, 2, 2); panes(-15.8, -14.6, -4.08, 1.1, 2, 2, "warm"); panes(-17.5, -16.3, 4.06, 1.2, 2, 2, "warm"); panes(-13, -11.6, 4.06, 3.6, 4.3, 3, "warm")
for a, b in HIGH: panes(a, b, -4.08, 3.55, 4.4, max(2, round((b - a) / .45)), "warm"); T.box(a - .1, b + .1, -4.32, -4.2, 3.44, 3.53, "snow")
# Seams, pilasters, gutters.
for x in (-8.42, -2.85, 2.85, 8.42): T.box(x - .11, x + .11, -5.6, -5.5, -.9, 6.02, "concrete")
T.box(-8.5, 8.5, -5.57, -5.5, 3.86, 3.96, "concrete")
for x, y, top in ((-2.55, -5.72, 6), (8.1, -5.72, 5.9), (-18.9, -4.36, 5.2), (-9.3, -4.36, 5.5), (-12.15, -4.36, 5.4)):
    T.path([(x, y, top), (x, y, .1), (x, y - .3, -.15)], .06, "steel"); [T.box(x - .09, x + .09, y - .02, y + .2, z - .03, z + .03, "steel") for z in (1, 2.8, 4.6)]
# The gate is rolled up. A strip of it still hangs.
T.rod((-2.2, -4.95, 3.85), (2.2, -4.95, 3.85), .24, "shutter", 16); T.box(-2.1, 2.1, -5.12, -5.06, 3.3, 3.8, "shutter"); T.box(-2.1, 2.1, -5.15, -5.03, 3.24, 3.32, "red")
for x in (-2.16, 2.16): T.box(x - .07, x + .07, -5.2, -5.02, 0, 3.7, "steel")
T.box(-2.3, 2.3, -6.3, -5.5, 3.78, 3.85, "red"); T.box(-2.3, 2.3, -6.32, -5.5, 3.85, 3.98, "snow")
def leaf(hinge, y, z, w, angle, mat, h=2.1):
    c, s = math.cos(angle), math.sin(angle); p = [(0, 0), (w, 0), (w, .05), (0, .05)]; q = [(hinge + a * c - b * s, y + a * s + b * c) for a, b in p]
    for i in range(4): (ax, ay), (bx, by) = q[i], q[(i + 1) % 4]; T.face([(ax, ay, z), (bx, by, z), (bx, by, z + h), (ax, ay, z + h)], mat)
    T.rod((hinge + (w - .12) * c + .1 * s, y + (w - .12) * s - .1 * c, z + 1), (hinge + (w - .12) * c - .12 * s, y + (w - .12) * s + .12 * c, z + 1), .02, "dark", 6)
leaf(-5.48, -5.25, 0, .96, 1.9, "steel"); leaf(-11.68, -4, 0, .96, 1.75, "steel"); leaf(-8.45, .48, 0, 1.06, 2.9, "steel"); leaf(L + .2, -1.9, 2.85, .96, .25, "red")
for x0, x1, y0, y1, z, m in ((3.72, 4.68, -5.42, -5.34, 0, "red"),): W.box(x0, x1, y0, y1, z, z + 2.13, m)
def frame(x0, x1, y, z, mat="steel", h=2.15): T.box(x0 - .08, x0, y - .03, y + .36, z, z + h + .08, mat); T.box(x1, x1 + .08, y - .03, y + .36, z, z + h + .08, mat); T.box(x0, x1, y - .03, y + .36, z + h, z + h + .08, mat)
frame(-5.5, -4.5, -5.53, 0); frame(3.7, 4.7, -5.53, 0); frame(-11.7, -10.7, -4.23, 0)
# On the roof: flues, vents, dishes, aerials.
top = lambda x: 7.05 - abs(x) * .1
for x, y, h, r in ((-3.1, 1, 2, .13), (-1.9, 1.4, 1.5, .1), (1.2, -2, 1.9, .11), (-16.5, 1.5, 2.1, .12)):
    z = top(x) if x > -9 else 5.5; T.rod((x, y, z), (x, y, z + h), r, "steel", 10); T.rod((x, y, z + h + .08), (x, y, z + h + .2), r * 1.9, "steel", 10); T.rod((x, y, z + h + .2), (x, y, z + h + .26), r * 1.8, "snow", 10)
for x, y in ((4.6, -1.5), (5.9, 1.3), (-6, -2.6)): z = top(x); T.box(x - .5, x + .5, y - .4, y + .4, z - .2, z + .55, "steel"); T.box(x - .55, x + .55, y - .45, y + .45, z + .55, z + .72, "snow"); [T.box(x - .42, x + .42, y - .43, y - .4, z + .05 + i * .13, z + .1 + i * .13, "dark") for i in range(4)]
def dish(x, y, r, way, lift):
    z = top(x); T.rod((x, y, z - .1), (x, y, z + .9), .05, "steel"); c = np.array((x, y, z + 1.1)); d = np.array((math.sin(way) * math.cos(lift), -math.cos(way) * math.cos(lift), math.sin(lift))); u = np.cross(d, (0, 0, 1)); u /= np.linalg.norm(u); w = np.cross(u, d)
    ring = lambda k: [c + d * (k * k * .35 * r) + (u * math.cos(a) + w * math.sin(a)) * k * r for a in np.arange(20) * math.pi / 10]
    for k0, k1 in ((.02, .4), (.4, .7), (.7, 1)):
        p, q = ring(k0), ring(k1)
        for i in range(20): j = (i + 1) % 20; f = [tuple(p[i]), tuple(p[j]), tuple(q[j]), tuple(q[i])]; T.face(f, "plaster", True); T.face(f[::-1], "steel", True)
    T.rod(tuple(c), tuple(c + d * r * .9), .02, "dark", 6)
dish(2.6, -3.6, .8, .6, .5); dish(3.9, -3.3, .6, .9, .6); dish(-7, 2, .7, -.5, .5)
for x, y, h in ((-4.4, -4, 3.2), (7.3, -4.4, 2.2), (-12, -2, 2.6), (.3, -4.3, 2.4)):
    z = top(x) if x > -9 else 5.7; T.rod((x, y, z - .2), (x, y, z + h), .025, "dark", 6); [T.rod((x - w, y, z + h * k), (x + w, y, z + h * k), .012, "dark", 5) for w, k in ((.5, .95), (.42, .83), (.35, .7))]
# Cables and pipes inside.
T.path([(8.1, -4.9, 0.3), (8.1, -4.9, 5.3), (8.1, 4.9, 5.3)], .05, "red"); T.path([(-8.1, -4.6, 2.4), (-8.1, -1, 2.4), (-8.1, -1, 5.4), (-8.1, 2, 5.4)], .035, "steel")
T.path([(-15.9, 3.2, .8), (-15.9, 3.2, 2.62)], .075, "dark")
open(f"{out}/post.json", "w").write(json.dumps({"shell": W.save("post-shell"), "trim": T.save("post-trim")}))
