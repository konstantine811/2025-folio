# Offline only. Builds the market of the parkour yard: four stalls and a pile of goods,
# each one mesh with one material and its colours on the vertices. The front looks along
# glTF +Z, the seller stands behind the counter at z = -0.3.
#
#   Blender -b --factory-startup --python scripts/level-kit-market.py -- public/3d-models/market
import bpy, math, os, random, sys
from mathutils import Matrix, Vector

out = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
os.makedirs(out, exist_ok=True)
WOOD, DARK, CREAM = "#8a6038", "#5c3d24", "#efe3c8"


def linear(code):
    c = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]


class Kit:
    """Parts in glTF axes: x to the side, y up, z to the front."""

    def __init__(self, seed):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.parts, self.rnd = [], random.Random(seed)

    def add(self, color, at, scale=(1, 1, 1), turn=(0, 0, 0), smooth=False, vary=.06):
        o = bpy.context.active_object
        shade = 1 + self.rnd.uniform(-vary, vary)
        rgba = [min(1, c * shade) for c in linear(color)[:3]] + [1]
        # The primitive is made along Blender's axes; the matrix brings it to glTF's.
        swap = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0))).to_4x4()
        rot = Matrix.Rotation(turn[1], 4, "Y") @ Matrix.Rotation(turn[0], 4, "X") @ Matrix.Rotation(turn[2], 4, "Z")
        o.data.transform(Matrix.Translation(at) @ rot @ Matrix.Diagonal((*scale, 1)) @ swap)
        o.matrix_world = Matrix.Identity(4)
        paint = o.data.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        paint.data.foreach_set("color", rgba * len(paint.data))
        o.data.polygons.foreach_set("use_smooth", [smooth] * len(o.data.polygons))
        self.parts.append(o)

    def box(self, color, at, size, turn=(0, 0, 0), bevel=.012):
        bpy.ops.mesh.primitive_cube_add(size=1)
        o = bpy.context.active_object
        o.data.transform(Matrix.Diagonal((size[0], size[2], size[1], 1)))
        if bevel and min(size) > bevel * 3:
            m = o.modifiers.new("b", "BEVEL")
            m.width, m.segments = bevel, 1
            bpy.ops.object.modifier_apply(modifier="b")
        self.add(color, at, turn=turn)

    def ball(self, color, at, r, squash=(1, 1, 1), turn=(0, 0, 0), detail=2):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=r)
        self.add(color, at, squash, turn, True, .14)

    def rod(self, color, at, r, h, turn=(0, 0, 0), top=None, sides=12, smooth=True):
        bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r if top is None else top, depth=h)
        self.add(color, at, turn=turn, smooth=smooth)
        bpy.context.active_object.data.polygons.foreach_set("use_smooth", [smooth and len(p.vertices) == 4 for p in bpy.context.active_object.data.polygons])

    def lathe(self, color, at, profile, sides=16, band=None):
        verts = [(r * math.cos(a), r * math.sin(a), y) for r, y in profile for a in (2 * math.pi * i / sides for i in range(sides))]
        faces = [(k * sides + i, k * sides + (i + 1) % sides, (k + 1) * sides + (i + 1) % sides, (k + 1) * sides + i)
                 for k in range(len(profile) - 1) for i in range(sides)]
        faces.append(tuple(reversed(range(sides))))
        mesh = bpy.data.meshes.new("lathe")
        mesh.from_pydata(verts, [], faces)
        o = bpy.data.objects.new("lathe", mesh)
        bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        self.add(color, at, smooth=True)

    def crate(self, at, size, tilt=0, color=WOOD):
        """An open box of slats around `at`, the middle of its floor. Returns a point inside by its share of the box."""
        w, h, d = size
        base = Matrix.Translation(at) @ Matrix.Rotation(tilt, 4, "X")
        put = lambda x, y, z: tuple(base @ Vector((x, y, z)))
        self.box(DARK, put(0, .01, 0), (w, .02, d), (tilt, 0, 0), 0)
        for k in range(2):
            y = h * (.27 + .5 * k)
            for s in (-1, 1):
                self.box(color, put(0, y, s * d / 2), (w, h * .4, .018), (tilt, 0, 0), 0)
                self.box(color, put(s * w / 2, y, 0), (.018, h * .4, d), (tilt, 0, 0), 0)
        return lambda x, y, z: put(x * w, y, z * d)

    def heap(self, inside, color, r, rows, cols, squash=(1, 1, 1)):
        """Round goods in a crate, the middle higher."""
        for i in range(rows):
            for j in range(cols):
                u, v = (j + .5) / cols - .5, (i + .5) / rows - .5
                high = .03 * (1 - 4 * u * u) * (1 - 4 * v * v)
                self.ball(color, inside(u * .88 + self.rnd.uniform(-.01, .01), .085 + high + self.rnd.uniform(0, .012), v * .86), r, squash,
                          (self.rnd.uniform(-.3, .3), self.rnd.uniform(0, 3), 0), 1)

    def save(self, name):
        bpy.ops.object.select_all(action="DESELECT")
        for o in self.parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = self.parts[0]
        bpy.ops.object.join()
        o = bpy.context.active_object
        o.name = o.data.name = name
        # Back to Blender's axes: the exporter turns them to glTF.
        o.data.transform(Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
        material = bpy.data.materials.new("market")
        material.use_nodes = True
        nodes, links = material.node_tree.nodes, material.node_tree.links
        shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Roughness"].default_value = .85
        color = nodes.new("ShaderNodeVertexColor")
        color.layer_name = "Color"
        links.new(color.outputs["Color"], shader.inputs["Base Color"])
        o.data.materials.clear()
        o.data.materials.append(material)
        path = os.path.join(out, name + ".glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_texcoords=False, export_animations=False,
                                  export_vertex_color="ACTIVE", export_all_vertex_colors=False)
        print("MARKET", name, sum(len(p.vertices) - 2 for p in o.data.polygons), "triangles", os.path.getsize(path) // 1024, "KB")


W = 3.0  # width of a stall


def stall(kit, stripe):
    # Posts, the frame of the roof and the counter.
    for x in (-W / 2 + .06, W / 2 - .06):
        kit.box(WOOD, (x, 1.1, .82), (.09, 2.2, .09))
        kit.box(WOOD, (x, 1.3, -1.0), (.09, 2.6, .09))
        kit.box(DARK, (x, 1.98, -.09), (.05, .07, 1.86), (.215, 0, 0))
        kit.box(DARK, (x, .55, .55), (.06, .07, .6))
    for y, z in ((2.16, .82), (2.56, -1.0)):
        kit.box(DARK, (0, y, z), (W, .07, .07))
    kit.box(WOOD, (0, .9, .55), (W - .02, .05, .72))
    for i in range(12):
        # Boards below the counter.
        kit.box(WOOD, (-W / 2 + .16 + i * (W - .32) / 11, .45, .86), (.215, .82, .025), bevel=.006)
    # The awning: stripes from the back to the front, each with a flap that hangs over.
    stripes, a = 10, math.atan2(.4, 2.05)
    step = (W + .3) / stripes
    for i in range(stripes):
        x, color = -(W + .3) / 2 + step * (i + .5), stripe if i % 2 else CREAM
        kit.box(color, (x, 2.42, -.06), (step, .02, 2.3), (a, 0, 0), 0)
        kit.box(color, (x, 2.1, 1.07), (step, .2, .015), bevel=0)
        kit.rod(color, (x, 2.0, 1.07), step / 2, .0148, (math.pi / 2, 0, 0), sides=14, smooth=False)


TILT = .3
def fruit():
    kit = Kit(1)
    stall(kit, "#b8392e")
    goods = [("#c8372b", .045), ("#e58a1f", .05), ("#7fae3a", .047), ("#e9c23a", .045), ("#7a2f58", .04), ("#d9582a", .047)]
    for i, (color, r) in enumerate(goods):
        inside = kit.crate((-1.2 + i * .48, .98, .58), (.44, .13, .5), TILT)
        kit.heap(inside, color, r, 5, 4)
    kit.box(DARK, (0, .96, .36), (W - .1, .1, .05))
    # Watermelons below, in front.
    for x, z in ((-1.05, 1.15), (-.72, 1.2), (-.9, 1.42)):
        kit.ball("#3f7a34", (x, .15, z), .155, (1.1, 1, 1), (0, x * 9, 0))
    kit.save("stall-fruit")


def cloth():
    kit = Kit(2)
    stall(kit, "#2f6f8f")
    colors = ["#a83254", "#d9a441", "#2f7f74", "#4a4f9a", "#c7683a", "#7d3f7a", "#e0d2b0", "#3f8fb0"]
    for i in range(6):
        for k in range(kit.rnd.randint(3, 6)):
            kit.box(colors[(i * 3 + k) % 8], (-1.2 + i * .3, .955 + k * .05, .55 + kit.rnd.uniform(-.015, .015)), (.26, .046, .42), (0, kit.rnd.uniform(-.05, .05), 0), .014)
    for i in range(7):
        # Rolls, three on two on the counter's end.
        row = 0 if i < 4 else 1
        kit.rod(colors[(i * 5 + 1) % 8], (.78 + (i % 4) * .155 + row * .078, 1.0 + row * .135, .55), .075, .62, (math.pi / 2, 0, 0))
    # Lengths hanging from the front beam.
    for i, x in enumerate((-1.22, -.95, 1.0, 1.26)):
        long = (.75, .55, .6, .8)[i]
        kit.box(colors[(i * 3 + 2) % 8], (x, 2.12 - long / 2, .8), (.24, long, .02), bevel=0)
    kit.save("stall-cloth")


def pots():
    kit = Kit(3)
    stall(kit, "#b9772c")
    vase = [(.05, 0), (.095, .05), (.12, .13), (.1, .22), (.055, .28), (.05, .32), (.07, .35), (.058, .35), (.04, .3)]
    bowl = [(.05, 0), (.06, .015), (.12, .07), (.15, .12), (.142, .12), (.1, .07), (.02, .03)]
    jug = [(.07, 0), (.1, .04), (.11, .12), (.09, .2), (.065, .24), (.075, .28), (.065, .28), (.05, .22)]
    clay = ["#b5613a", "#8f4a2f", "#cf8b56", "#3f6f7c", "#d8c49a", "#6b7f4a"]
    for i in range(9):
        kit.lathe(clay[i % 6], (-1.28 + i * .32, .925, .72), (vase, bowl, jug)[i % 3])
        kit.lathe(clay[(i * 5 + 2) % 6], (-1.2 + i * .3, .925, .4), (jug, vase, bowl)[i % 3])
    for x, z, s in ((-1.2, 1.2, 2.1), (-.72, 1.15, 1.5), (1.2, 1.2, 1.8)):
        kit.lathe(clay[int(abs(x * 10)) % 6], (x, 0, z), [(r * s, y * s) for r, y in vase])
    kit.save("stall-pots")


def bread():
    kit = Kit(4)
    stall(kit, "#5d7d3a")
    for i in range(5):
        x = -1.15 + i * .575
        inside = kit.crate((x, .97, .57), (.52, .1, .52), TILT, "#a9834f")
        if i % 2:
            kit.heap(inside, "#c98a45", .062, 4, 4, (1, .75, 1))
        else:
            for k in range(6):
                kit.ball("#b9783a", inside(-.4 + k * .16, .1, 0), .045, (1, .85, 4.4), (TILT, 0, 0), 2)
    # Cheeses and jars at the back, sacks in front.
    for i in range(5):
        kit.rod("#e2b84a", (-1.2 + i * .26, .955 + .05, .28), .1, .09, sides=18)
    for i in range(6):
        kit.rod(["#a83a2a", "#d08a2a", "#6b7f3a"][i % 3], (.3 + i * .19, .99, .27), .05, .12)
        kit.rod(CREAM, (.3 + i * .19, 1.06, .27), .053, .025)
    for x in (.8, 1.25):
        kit.ball("#c9b083", (x, .26, 1.2), .24, (1, 1.15, .95))
        kit.rod("#efe6cf", (x, .52, 1.2), .15, .04, top=.12)
    kit.save("stall-bread")


def pile():
    kit = Kit(5)
    kit.crate((0, 0, 0), (.8, .5, .6))
    kit.box(WOOD, (0, .5, 0), (.84, .03, .64))
    inside = kit.crate((-.05, .52, .02), (.6, .3, .45), 0, "#a9834f")
    for i in range(4):
        for j in range(5):
            kit.ball("#8f5f33", inside(-.4 + j * .2, .2 + kit.rnd.uniform(0, .05), -.38 + i * .25), .06, (1, .85, 1.1), detail=1)
    barrel = [(.24, 0), (.29, .2), (.31, .4), (.29, .6), (.24, .8), (.215, .8), (.21, .74)]
    kit.lathe(WOOD, (.85, 0, .1), barrel, 18)
    kit.rod(DARK, (.85, .74, .1), .212, .02, sides=18)
    for y, r in ((.14, .285), (.66, .285)):
        kit.rod("#4b4f55", (.85, y, .1), r + .004, .05, sides=18)
    kit.ball("#c9b083", (-.75, .25, .15), .27, (1, 1.05, .9))
    kit.ball("#bda171", (-.62, .2, .6), .24, (1.15, .85, .9), (0, .6, 0))
    kit.save("goods")


for make in (fruit, cloth, pots, bread, pile):
    make()
