"""Snowy firs for the Level Kit valley under the red wall, from the CC0 model
"Fir Sapling Medium" of Poly Haven (polyhaven.com/a/fir_sapling_medium).

  Blender -b --factory-startup --python scripts/redwall-spruce.py -- <fir.blend> <out dir>

Writes spruce.glb with a near and a middle mesh of three trees, the textures of
their twigs and bark, and card-*.png: eight views of each tree for the distance.
COLOR_0 holds open sky, sway, how level the twig lies, and 1 on bark."""
import bpy, sys, math, random
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

source, out = sys.argv[-2:]
bpy.ops.wm.open_mainfile(filepath=source)
TREES = [("a", 9.0), ("b", 8.4), ("c", 7.2)]
VIEWS, CELL = 8, (256, 512)
scene = bpy.context.scene

def pixels(name):
    image = next(i for i in bpy.data.images if name in i.name)
    a = np.empty(len(image.pixels), np.float32); image.pixels.foreach_get(a)
    return a.reshape(image.size[1], image.size[0], 4)
def srgb(a):
    """The sources are kept as linear floats, the results as 8-bit sRGB."""
    c = np.clip(a[..., :3], 0, 1)
    return np.dstack([np.where(c < .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055), np.ones_like(a[..., 0])])
def half(a): return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
def save(name, a):
    h, w = a.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=True); image.alpha_mode = "CHANNEL_PACKED"
    image.pixels.foreach_set(a.astype(np.float32).ravel()); image.filepath_raw = f"{out}/{name}.png"; image.file_format = "PNG"; image.save()
def blur(a, r):
    k = np.exp(-np.linspace(-2, 2, 2 * r + 1) ** 2); k /= k.sum()
    for axis in (0, 1): a = np.apply_along_axis(lambda m: np.convolve(m, k, "same"), axis, a)
    return a
def bleed(rgb, alpha):
    """Colour of the nearest needles under the transparent pixels, so no pale rim shows."""
    levels = [(rgb * alpha[..., None], alpha)]
    while levels[-1][1].shape[0] > 2: levels.append((half(levels[-1][0]), half(levels[-1][1])))
    fill = None
    for c, w in reversed(levels):
        own = c / np.maximum(w, 1e-4)[..., None]
        if fill is None: fill = own
        else:
            up = fill.repeat(2, 0).repeat(2, 1); t = np.clip(w * 4, 0, 1)[..., None]
            fill = own * t + up * (1 - t)
    return fill

diff, alpha, nor = (half(pixels("twigs_" + n)) for n in ("diff", "alpha", "nor_gl"))
a = alpha[..., 0]
save("twig", np.dstack([srgb(bleed(diff[..., :3], a))[..., :3], a]))
core = np.clip(blur(a, 7) * 1.25, 0, 1)
save("twig-relief", np.dstack([nor[..., 0], nor[..., 1], core, np.ones_like(a)]))
save("bark", srgb(half(half(pixels("branches_diff")))))

def uv_layer(me):
    """The model keeps its texture coordinates as a plain vector per corner."""
    raw = me.attributes["UVMap"]; uv = np.empty(len(raw.data) * 3, np.float32); raw.data.foreach_get("vector", uv)
    me.attributes.remove(raw)
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.reshape(-1, 3)[:, :2].ravel())

def vertex_data(o, height):
    me = o.data
    me.transform(o.matrix_world); o.matrix_world = Matrix()
    x = [v.co.x for v in me.vertices]; y = [v.co.y for v in me.vertices]; z = [v.co.z for v in me.vertices]
    low = [v.co for v in me.vertices if v.co.z < min(z) + .25]
    cx, cy = sum(v.x for v in low) / len(low), sum(v.y for v in low) / len(low)
    s = height / max(z)
    me.transform(Matrix.Scale(s, 4) @ Matrix.Translation((-cx, -cy, 0)))
    twig = {i for i, m in enumerate(me.materials) if "twigs" in m.name}
    for p in me.polygons: p.use_smooth = True
    me.calc_loop_triangles()
    tree = BVHTree.FromPolygons([v.co for v in me.vertices], [t.vertices for t in me.loop_triangles])
    rnd = random.Random(4); rays = []
    while len(rays) < 20:
        d = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(.15, 1)))
        if .2 < d.length < 1: rays.append(d.normalized())
    isbark = [0.] * len(me.vertices); level = [0.] * len(me.vertices)
    for p in me.polygons:
        for v in p.vertices:
            level[v] = abs(p.normal.z); isbark[v] = 0. if p.material_index in twig else 1.
    col = me.color_attributes.new("data", "FLOAT_COLOR", "POINT")
    normals = []
    for v in me.vertices:
        sky = 0
        for d in rays:
            at, left = v.co + d * .06, 1.
            for _ in range(3):
                hit = tree.ray_cast(at, d, 2.5)
                if hit[0] is None: break
                left *= .45; at = hit[0] + d * .02
            sky += left / len(rays)
        r = math.hypot(v.co.x, v.co.y)
        sway = min(1, (v.co.z / height) ** 2 * .6 + r / 2.6 * .5)
        col.data[v.index].color = (sky, sway, level[v.index], isbark[v.index])
        # A crown lit as one round mass, not as loose cards.
        round_ = Vector((v.co.x, v.co.y, .55 * r + .25)).normalized()
        n = v.normal if v.normal.dot(round_) >= 0 else -v.normal
        normals.append(v.normal.normalized() if isbark[v.index] else (n * .35 + round_).normalized())
    me.normals_split_custom_set_from_vertices(normals)
    me.color_attributes.active_color = col; me.color_attributes.render_color_index = 0

def thin(o, keep, grow):
    """Fewer, larger twigs for the middle distance."""
    me = o.data; twig = {i for i, m in enumerate(me.materials) if "twigs" in m.name}
    parent = list(range(len(me.vertices)))
    def root(i):
        while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
        return i
    for e in me.edges:
        i, j = (root(k) for k in e.vertices)
        if i != j: parent[i] = j
    parts = {}
    for v in me.vertices: parts.setdefault(root(v.index), []).append(v.index)
    leafy = {root(p.vertices[0]) for p in me.polygons if p.material_index in twig}
    rnd = random.Random(7); gone = set()
    for k in sorted(parts):
        ids = parts[k]
        if k not in leafy:
            size = max((me.vertices[i].co - me.vertices[ids[0]].co).length for i in ids)
            if size < 1.1: gone.update(ids)
            continue
        if rnd.random() > keep: gone.update(ids); continue
        mid = sum((me.vertices[i].co for i in ids), Vector()) / len(ids)
        for i in ids: me.vertices[i].co = mid + (me.vertices[i].co - mid) * grow
    import bmesh
    b = bmesh.new(); b.from_mesh(me); b.verts.ensure_lookup_table()
    bmesh.ops.delete(b, geom=[b.verts[i] for i in gone], context="VERTS"); b.to_mesh(me); b.free()

made = []
for name, height in TREES:
    for kind, lod in (("near", 1), ("middle", 2)):
        src = bpy.data.objects[f"fir_sapling_medium_{name}_LOD{lod}"]
        o = src.copy(); o.data = src.data.copy(); o.name = f"{name}-{kind}"; o.data.name = o.name
        o.location = (0, 0, 0)
        for m in list(o.modifiers): o.modifiers.remove(m)
        scene.collection.objects.link(o)
        uv_layer(o.data)
        if kind == "middle": thin(o, .52, 1.3)
        vertex_data(o, height)
        made.append(o)
        print("TREE", o.name, len(o.data.loop_triangles), "triangles", len(o.data.vertices), "vertices")

# Eight views of the near trees: colour, then normal and open sky, then level twigs.
for o in bpy.data.objects:
    if o not in made: o.hide_render = True
scene.render.engine = "CYCLES"; scene.cycles.samples = 24; scene.cycles.transparent_max_bounces = 64
scene.cycles.use_denoising = False; scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = CELL; scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_mode = "RGBA"; scene.render.image_settings.color_depth = "8"
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam
cam.data.type = "ORTHO"
images = {k: bpy.data.images.load(f"{out}/{k}.png") for k in ("twig", "twig-relief", "bark")}
images["twig-relief"].colorspace_settings.name = "Non-Color"
for k in ("twig", "twig-relief"): images[k].alpha_mode = "CHANNEL_PACKED"
def material(mode):
    m = bpy.data.materials.new(mode); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); L = t.links.new
    N = t.nodes.new
    uv = N("ShaderNodeUVMap"); data = N("ShaderNodeVertexColor"); data.layer_name = "data"
    twig, rel, brk = (N("ShaderNodeTexImage") for _ in range(3))
    twig.image, rel.image, brk.image = images["twig"], images["twig-relief"], images["bark"]
    for n in (twig, rel, brk): L(uv.outputs[0], n.inputs[0])
    isbark = data.outputs["Alpha"]
    cover = N("ShaderNodeMath"); cover.operation = "MAXIMUM"; L(twig.outputs["Alpha"], cover.inputs[0]); L(isbark, cover.inputs[1])
    step = N("ShaderNodeMath"); step.operation = "GREATER_THAN"; L(cover.outputs[0], step.inputs[0]); step.inputs[1].default_value = .35
    if mode == "colour":
        mix = N("ShaderNodeMixRGB"); L(isbark, mix.inputs[0]); L(twig.outputs[0], mix.inputs[1]); L(brk.outputs[0], mix.inputs[2]); colour = mix.outputs[0]
    elif mode == "normal":
        g = N("ShaderNodeNewGeometry"); flip = N("ShaderNodeVectorMath"); flip.operation = "SCALE"; L(g.outputs["Normal"], flip.inputs[0])
        sign = N("ShaderNodeMath"); sign.operation = "MULTIPLY_ADD"; L(g.outputs["Backfacing"], sign.inputs[0]); sign.inputs[1].default_value = -2; sign.inputs[2].default_value = 1
        L(sign.outputs[0], flip.inputs["Scale"])
        half_ = N("ShaderNodeVectorMath"); half_.operation = "MULTIPLY_ADD"; L(flip.outputs[0], half_.inputs[0]); half_.inputs[1].default_value = half_.inputs[2].default_value = (.5, .5, .5); colour = half_.outputs[0]
    else:
        sep, rs, com = N("ShaderNodeSeparateColor"), N("ShaderNodeSeparateColor"), N("ShaderNodeCombineColor")
        L(data.outputs[0], sep.inputs[0]); L(rel.outputs[0], rs.inputs[0])
        L(sep.outputs[0], com.inputs[0]); L(sep.outputs[2], com.inputs[1]); L(rs.outputs[2], com.inputs[2]); colour = com.outputs[0]
    em, tr, mx, o = N("ShaderNodeEmission"), N("ShaderNodeBsdfTransparent"), N("ShaderNodeMixShader"), N("ShaderNodeOutputMaterial")
    L(colour, em.inputs[0]); L(step.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(em.outputs[0], mx.inputs[2]); L(mx.outputs[0], o.inputs[0])
    return m
W, H = CELL
sheets = {}
for mode in ("colour", "normal", "cover"):
    scene.view_settings.view_transform = "Standard" if mode == "colour" else "Raw"
    mat = material(mode); sheet = np.zeros((H * len(TREES), W * VIEWS, 4), np.float32)
    for row, (name, height) in enumerate(TREES):
        for o in made: o.hide_render = o.name != f"{name}-near"
        o = bpy.data.objects[f"{name}-near"]; keep = list(o.data.materials), [p.material_index for p in o.data.polygons]
        for i in range(len(o.data.materials)): o.data.materials[i] = mat
        # The cell is 1:2 and holds the lowest boughs at every turn. The foot is at its lower edge.
        tall = max(height * 1.02, 4.08 * max(math.hypot(v.co.x, v.co.y) for v in o.data.vertices)); cam.data.ortho_scale = tall
        if mode == "colour": print("TREE", name, "card", round(tall, 3), "m tall")
        for v in range(VIEWS):
            a = v / VIEWS * math.tau
            cam.location = (20 * math.sin(a), -20 * math.cos(a), tall / 2); cam.rotation_euler = (math.pi / 2, 0, a)
            scene.render.filepath = f"{out}/cells/{mode}-{row}-{v}.png"; bpy.ops.render.render(write_still=True)
            im = bpy.data.images.load(scene.render.filepath); im.alpha_mode = "STRAIGHT"; im.colorspace_settings.name = "Non-Color"
            px = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(px); bpy.data.images.remove(im)
            sheet[H * row:H * (row + 1), W * v:W * (v + 1)] = px.reshape(H, W, 4)
        for i, m in enumerate(keep[0]): o.data.materials[i] = m
        o.data.polygons.foreach_set("material_index", keep[1])
    sheets[mode] = sheet
pad = lambda s: np.pad(s, ((0, 2048 - s.shape[0]), (0, 0), (0, 0)))
c, n, k = (pad(sheets[m]) for m in ("colour", "normal", "cover"))
al = c[..., 3]
save("card", np.dstack([bleed(c[..., :3], al), al]))
save("card-normal", np.dstack([bleed(n[..., :3], al), np.ones_like(al)]))
save("card-cover", np.dstack([bleed(k[..., :3], al), np.ones_like(al)]))

# A texture in the material keeps the coordinates in the file. The game brings its own.
plain = bpy.data.materials.new("spruce"); plain.use_nodes = True
tex = plain.node_tree.nodes.new("ShaderNodeTexImage"); tex.image = images["twig"]
plain.node_tree.links.new(tex.outputs[0], next(n for n in plain.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs[0])
for o in bpy.data.objects: o.select_set(o in made); o.hide_render = False
for o in made:
    o.data.materials.clear(); o.data.materials.append(plain)
bpy.ops.export_scene.gltf(filepath=f"{out}/spruce.glb", export_format="GLB", use_selection=True, export_normals=True,
    export_draco_mesh_compression_enable=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="EXPORT", export_image_format="NONE", export_yup=True)
