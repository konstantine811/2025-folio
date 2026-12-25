# Blender --background --factory-startup --python scripts/greenhouse-pump.py
# Standalone model in metres, front faces -Y. Save editable parts before batching.
import bpy
import bmesh
import math
from mathutils import Vector
from pathlib import Path
from math import sin, cos, pi

root = Path(__file__).resolve().parents[1]
out = root / "outputs/level-kit"
asset = root / "public/3d-models/greenhouse-9"
asset.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
bpy.context.preferences.filepaths.save_version = 0


def finish(name, hexcode, metallic=.3, roughness=.52):
    mat = bpy.data.materials.new(name)
    c = [((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(hexcode)]
    mat.diffuse_color = (*c, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    for field, val in [("Base Color", (*c, 1)), ("Roughness", roughness), ("Metallic", metallic)]:
        shader.inputs[field].default_value = val
    return mat


paint = finish("Petrol enamel", "285859", .22)
dark = finish("Cast iron", "243338", .48)
steel = finish("Machined steel", "899790", .72, .32)
bronze = finish("Bronze", "bc8347", .65, .4)
gold = finish("Safety ochre", "e9a138", .23)
ink = finish("Rubber", "161f23", .03, .72)
ivory = finish("Porcelain", "efe4c1", .12)
red = finish("Oxide red", "bf492c")
part = None


def group(name):
    global part
    part = bpy.data.collections.new(name)
    scene.collection.children.link(part)


def shape(name, mat, bm, pos, bevel=0):
    mesh = bpy.data.meshes.new(name)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = pos
    part.objects.link(obj)
    return obj


def box(mat, pos, size, bevel=0, name="Plate"):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector(size), verts=list(bm.verts))
    return shape(name, mat, bm, pos, bevel)


def tube(mat, a, b, r, n=24, end=None, name="Pipe"):
    a, b = Vector(a), Vector(b)
    d = b-a
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=n,
                          radius1=r, radius2=r if end is None else end, depth=d.length)
    for face in bm.faces:
        face.smooth = len(face.verts) == 4 and n > 8
    obj = shape(name, mat, bm, (a+b)*.5)
    obj.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    return obj


def ring(mat, x, y, z, radius, thick):
    bm = bmesh.new()
    rows = []
    for i in range(32):
        a = i*pi/16
        rows.append([bm.verts.new(((radius+thick*cos(t))*cos(a), thick*sin(t),
                                   (radius+thick*cos(t))*sin(a))) for t in [j*pi/4 for j in range(8)]])
    for i in range(32):
        for j in range(8):
            bm.faces.new([rows[i-1][j-1], rows[i][j-1], rows[i][j], rows[i-1][j]]).smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    shape("Rim", mat, bm, (x, y, z))


def front(mat, x, y, z, radius, length, n=24):
    return tube(mat, (x, y, z), (x, y-length, z), radius, n)


def mark(txt, pos, size, mat=ivory):
    font = bpy.data.curves.new(txt, 'FONT')
    font.body = txt
    font.size = size
    font.align_x = 'CENTER'
    font.align_y = 'CENTER'
    font.materials.append(mat)
    obj = bpy.data.objects.new(txt, font)
    obj.location = pos
    obj.rotation_euler.x = pi/2
    part.objects.link(obj)


group("01 | Skid")
# A shell around the existing 5 x 3 x 0.78 collision block.
box(dark, (0, 0, .397), (5.04, 3.04, .79), .035, "Skid")
for z in [.09, .745]:
    box(steel, (0, 0, z), (5.08, 3.08, .078), .015)
for x in [-2.42, -1.5, -.5, .5, 1.5, 2.42]:
    box(paint, (x, -1.54, .415), (.105, .07, .56), .01)
    for z in [.19, .635]:
        front(steel, x, -1.575, z, .032, .023, 6)
for x in [-1.96, -1, 0, 1, 1.96]:
    box(ink, (x, -1.525, .405), (.69, .025, .33))
    for z in [.28, .36, .44, .52]:
        box(paint, (x, -1.548, z), (.69, .048, .044))
for s in [-1, 1]:
    box(gold, (s*2.53, 0, .56), (.035, 2.9, .11))

for i, x in enumerate([-1.54, 0, 1.54]):
    group(f"0{i+2} | Pump {i+1}")
    def drum(mat, z, h, r, end=None):
        tube(mat, (x, .24, z), (x, .24, z+h), r, 32, end)
    drum(ink, .78, .15, .685)
    drum(paint, .91, 1.78, .596)
    drum(paint, 2.68, .22, .593, .39)
    drum(dark, 2.9, .12, .39)
    drum(steel, 3, .39, .215)
    for z in [.99, 2.55]:
        drum(dark, z-.06, .135, .672)
        drum(bronze, z-.028, .065, .68)
        for k in range(12):
            a = k*pi/6
            u,v = x + .636*cos(a), .24 + .636*sin(a)
            tube(steel, (u,v,z+.07), (u,v,z+.114), .031, 6)
    for z in [1.15, 2.385]:
        drum(gold, z, .049, .599)
    for s in [-1, 1]:
        tube(steel, (x+.51*s,-.13,1.06), (x+.51*s,-.13,2.51), .032, 10)
    box(dark, (x,-.348,2.111), (.48,.075,.32), .025)
    mark("P–0"+str(i+1), (x,-.391,2.11), .153)
    front(dark,x,-.22,1.365,.295,.94)
    for y in [-.47,-.785]:
        front(bronze,x,y,1.365,.349,.082)
    front(steel,x,-1.27,1.365,.186,.125)
    front(dark,x,-1.393,1.365,.143,.15)
    front(bronze,x,-1.51,1.365,.067,.15)
    if i != 2:
        ring(gold,x,-1.66,1.365,.257,.033)
        for a in [0, 2*pi/3, 4*pi/3]:
            tube(gold, (x,-1.66,1.365), (x+.25*cos(a),-1.66,1.365+.25*sin(a)), .022, 8)
        front(steel,x,-1.66,1.365,.05,.045,6)
    for y,z,r in [(-1.12,1.365,.324),(.24,3.375,.297)]:
        for s in [-1,1]:
            u=x+s*.447
            tube(dark,(u-.072,y,z),(u+.072,y,z),r)
            tube(steel,(u-.032,y,z),(u+.032,y,z),r+.008)
            for k in range(8):
                v,h=y+(r-.034)*cos(k*pi/4),z+(r-.034)*sin(k*pi/4)
                tube(bronze,(u-.098,v,h),(u+.098,v,h),.026,6)

group("05 | Supply and return")
for y,z,r in [(-1.12,1.365,.244),(.24,3.375,.216)]:
    tube(paint, (-2.27,y,z),(2.27,y,z),r,32)
    for s in [-1,1]:
        tube(bronze,(s*2.17,y,z),(s*2.32,y,z),r+.057)
        tube(dark,(s*2.315,y,z),(s*2.38,y,z),r+.021)
for x in [-2.28, 2.28]:
    tube(dark,(x,.81,.77),(x,.81,3.34),.088)
    tube(dark,(x,.85,3.34),(x,.2,3.34),.088)
    for z in [1,2.96]:
        tube(bronze,(x,.81,z),(x,.81,z+.12),.13)
    box(dark,(x,-1.12,.96),(.18,.46,.35),.024)
    box(steel,(x,-1.12,.813),(.28,.65,.065),.012)

group("06 | Control")
x = 1.54
box(gold,(x,-1.491,1.774),(.89,.32,1.12),.065,"Switchbox")
box(dark,(x,-1.663,1.782),(.795,.062,1.01),.035)
for dx in [-.34,.34]:
    for z in [1.34,2.216]:
        front(steel,x+dx,-1.692,z,.024,.018,8)
front(bronze,x,-1.687,1.955,.273,.065,40)
front(ivory,x,-1.752,1.955,.237,.012,40)
ring(steel,x,-1.763,1.955,.241,.013)
for k in range(21):
    a = -.21*pi+1.42*pi*k/20
    def tick(r):
        return (x+r*cos(a),-1.767,1.955+r*sin(a))
    tube(red if k < 4 else ink, tick(.158 if k%5==0 else .181),tick(.215),.007,6)
front(ink,x,-1.766,1.955,.026,.024,16)
mark("H2O",(x,-1.769,1.855),.069,ink)
for dx in [-.179,.179]:
    front(steel,x+dx,-1.686,1.492,.13,.057)
    front(ink,x+dx,-1.735,1.492,.114,.036)
front(red,x+.179,-1.77,1.492,.094,.06)
box(dark,(0,-.027,3.373),(2.59,.162,.532),.036)
for dx in [-1.214,1.214]:
    box(gold,(dx,-.112,3.373),(.055,.016,.413))
mark("P   /   0 9",(-1.002,-1.538,.404),.12)

# The .blend keeps named assemblies and separate, editable fittings.
bpy.ops.wm.save_as_mainfile(filepath=str(out / "greenhouse-9-pump.blend"), compress=True)
bpy.ops.object.select_all(action='SELECT')
bpy.context.view_layer.objects.active = next(o for o in scene.objects if o.type == 'MESH')
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join()
body = bpy.context.object
body.name = "GH09_Pump"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.export_scene.gltf(filepath=str(asset / "pump.glb"), export_format='GLB',
                          export_animations=False, export_yup=True, export_tangents=False)
