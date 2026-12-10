"""
ОБРОБЛЕНІ — builds the Object «Світанок» level (sorting room, corridor, cell) in Blender
and exports it as a GLB for the labs game.

Run (from the repo root):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
    --python scripts/blender/processed_level.py -- public/3d-models/processed/level.glb

Everything is generated: geometry from primitives, PS1-style low-res textures painted with
numpy (sampled with nearest filtering). Coordinates below are THREE.js world coordinates
(y up) and match the colliders in experience/level.tsx; `B()` converts them to Blender (z up).
Geometry is batched into one mesh per material, except the doors, which the game animates
by node name: door_room, door_sector_d, door_exit.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "level.glb"
FONT_PATH = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
WALL_H = 3.2
rng = np.random.default_rng(1999)


def B(x, y, z):
    """THREE (x, y-up, z) -> Blender (x, y, z-up)."""
    return Vector((x, -z, y))


# ---------------------------------------------------------------- textures ---------------

def vnoise(w, h, cells, seed):
    """Tileable value noise in [0, 1], shape (h, w)."""
    r = np.random.default_rng(seed)
    cx, cy = cells, max(1, round(cells * h / w))
    g = r.random((cy, cx))
    xs = np.arange(w) / w * cx
    ys = np.arange(h) / h * cy
    x0 = np.floor(xs).astype(int); y0 = np.floor(ys).astype(int)
    fx = xs - x0; fy = ys - y0
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    x1 = (x0 + 1) % cx; y1 = (y0 + 1) % cy
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]
    c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
    top = a + (b - a) * fx[None, :]
    bot = c + (d - c) * fx[None, :]
    return top + (bot - top) * fy[:, None]


def fbm(w, h, cells=4, octaves=4, seed=0):
    out = np.zeros((h, w)); amp = 1.0; total = 0.0
    for o in range(octaves):
        out += vnoise(w, h, cells * 2 ** o, seed + o * 17) * amp
        total += amp; amp *= 0.5
    return out / total


def rgb(*c):
    return np.array(c, dtype=float)


def fill(w, h, color):
    return np.ones((h, w, 3)) * rgb(*color)


def image(name, arr):
    """arr: (h, w, 3) floats, row 0 = bottom (Blender convention)."""
    h, w, _ = arr.shape
    img = bpy.data.images.new(name, w, h, alpha=False)
    rgba = np.concatenate([np.clip(arr, 0, 1), np.ones((h, w, 1))], axis=2)
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.file_format = "PNG"
    img.pack()
    return img


def tex_floor():
    n = 128
    t = fill(n, n, (0.74, 0.64, 0.48))
    y, x = np.mgrid[0:n, 0:n]
    checker = ((x // 32) + (y // 32)) % 2 == 0
    t[checker] = rgb(0.42, 0.13, 0.08)
    grout = (x % 32 == 0) | (y % 32 == 0)
    t[grout] *= 0.55
    t *= (0.78 + 0.35 * fbm(n, n, 4, 4, 1))[..., None]
    scuffs = fbm(n, n, 8, 3, 2) > 0.66
    t[scuffs] *= 0.8
    return t


def tex_wall():
    w, h = 128, 205  # 2 m x 3.2 m
    t = fill(w, h, (0.76, 0.79, 0.69))
    band = int(h * 1.2 / WALL_H)
    t[:band] = rgb(0.17, 0.33, 0.27)
    t[band:band + 2] = rgb(0.32, 0.12, 0.08)
    t *= (0.86 + 0.24 * fbm(w, h, 4, 4, 3))[..., None]
    chips = (fbm(w, h, 10, 3, 4) > 0.7)
    chips[band:] = False
    t[chips] = rgb(0.66, 0.63, 0.55)
    # water streaks running down from the ceiling
    streak = vnoise(w, 1, 32, 5)[0] > 0.86
    fade = np.linspace(0, 1, h) ** 4
    t[:, streak] *= (1 - 0.18 * fade[:, None, None].repeat(streak.sum(), 1))
    # grime near the floor
    grime = np.clip(1 - np.arange(h) / (h * 0.12), 0, 1) * 0.5
    t *= (1 - grime)[:, None, None]
    return t


def tex_ceiling():
    n = 128
    t = fill(n, n, (0.72, 0.73, 0.67))
    t *= (0.88 + 0.2 * fbm(n, n, 3, 4, 6))[..., None]
    s = fbm(n, n, 3, 4, 7)
    ring = (s > 0.7) & (s < 0.72)
    t[s > 0.72] *= rgb(0.94, 0.9, 0.8)
    t[ring] *= rgb(0.82, 0.74, 0.6)
    return t


def tex_wood():
    w, h = 64, 128
    y, x = np.mgrid[0:h, 0:w]
    warp = fbm(w, h, 2, 3, 8) * 9
    grain = 0.5 + 0.5 * np.sin((x + warp) * 0.9)
    t = rgb(0.36, 0.22, 0.12) * (0.75 + 0.35 * grain)[..., None]
    return t * (0.85 + 0.2 * fbm(w, h, 6, 3, 9))[..., None]


def tex_metal(color=(0.33, 0.39, 0.36), seed=10):
    n = 128
    t = fill(n, n, color) * (0.85 + 0.25 * fbm(n, n, 4, 4, seed))[..., None]
    for _ in range(40):
        x0, y0 = rng.integers(0, n, 2)
        length = rng.integers(4, 18)
        ang = rng.uniform(0, math.pi)
        for i in range(length):
            xi = int(x0 + i * math.cos(ang)) % n; yi = int(y0 + i * math.sin(ang)) % n
            t[yi, xi] = t[yi, xi] * 0.6 + 0.4 * rgb(0.7, 0.7, 0.66)
    rust = fbm(n, n, 6, 3, seed + 1) > 0.7
    t[rust] = t[rust] * 0.4 + rgb(0.42, 0.2, 0.08) * 0.6
    return t


def tex_door():
    w, h = 64, 141  # 1 m x 2.2 m
    t = fill(w, h, (0.32, 0.21, 0.14)) * (0.85 + 0.25 * fbm(w, h, 4, 3, 11))[..., None]
    y, x = np.mgrid[0:h, 0:w]
    for (x0, x1, y0, y1) in [(8, 56, 76, 132), (8, 56, 14, 68)]:
        edge = ((x == x0) | (x == x1)) & (y >= y0) & (y <= y1) | ((y == y0) | (y == y1)) & (x >= x0) & (x <= x1)
        t[edge] *= 0.55
    t[:10] *= 0.6  # kick plate
    return t


def tex_paper():
    n = 64
    t = fill(n, n, (0.86, 0.83, 0.72)) * (0.92 + 0.1 * fbm(n, n, 4, 3, 12))[..., None]
    t[::6] *= 0.85
    return t


def tex_screen():
    w, h = 128, 96
    t = fill(w, h, (0.02, 0.07, 0.03))
    for row in range(8, h - 8, 7):
        x = 6
        while x < w - 10:
            word = int(rng.integers(3, 12))
            if x + word > w - 6:
                break
            t[row:row + 3, x:x + word] = rgb(0.25, 0.95, 0.42)
            x += word + int(rng.integers(2, 5))
        if rng.random() < 0.06:
            break
    t[8:11, 6:10] = rgb(0.6, 1.0, 0.7)  # cursor
    scan = (np.arange(h) % 2 == 0)
    t[scan] *= 0.8
    return t


def tex_grille():
    n = 32
    y, x = np.mgrid[0:n, 0:n]
    weave = ((x + y) % 4 < 2).astype(float)
    return rgb(0.12, 0.1, 0.08) * (0.7 + 0.5 * weave)[..., None]


def tex_mattress():
    w, h = 64, 64
    x = np.arange(w)
    t = fill(w, h, (0.78, 0.76, 0.68))
    stripe = (x % 8 < 2)
    t[:, stripe] = rgb(0.28, 0.33, 0.45)
    return t * (0.85 + 0.25 * fbm(w, h, 4, 3, 13))[..., None]


def tex_blanket():
    n = 64
    t = fill(n, n, (0.24, 0.24, 0.22)) * (0.8 + 0.35 * fbm(n, n, 8, 3, 14))[..., None]
    t[10:13] = rgb(0.45, 0.12, 0.1)
    t[51:54] = rgb(0.45, 0.12, 0.1)
    return t


def tex_hazard():
    w, h = 128, 32
    y, x = np.mgrid[0:h, 0:w]
    stripes = ((x + y) // 12) % 2 == 0
    t = fill(w, h, (0.08, 0.08, 0.07))
    t[stripes] = rgb(0.82, 0.62, 0.08)
    return t * (0.7 + 0.35 * fbm(w, h, 6, 3, 15))[..., None]


def tex_plastic():
    n = 64
    return fill(n, n, (0.74, 0.71, 0.6)) * (0.9 + 0.12 * fbm(n, n, 4, 3, 16))[..., None]


def tex_keys():
    w, h = 64, 24
    t = fill(w, h, (0.3, 0.29, 0.26))
    y, x = np.mgrid[0:h, 0:w]
    keys = (x % 5 < 4) & (y % 6 < 5) & (y > 1) & (y < h - 1)
    t[keys] = rgb(0.72, 0.69, 0.6)
    return t


def tex_poster():
    w, h = 64, 96
    t = fill(w, h, (0.62, 0.09, 0.06))
    y, x = np.mgrid[0:h, 0:w]
    sun = (x - 32) ** 2 + (y - 60) ** 2 < 15 ** 2
    t[sun] = rgb(0.92, 0.82, 0.55)
    rays = (np.abs(np.arctan2(y - 60, x - 32) * 6 / math.pi % 1 - 0.5) < 0.12) & ~sun & (y > 30)
    t[rays] = rgb(0.85, 0.3, 0.12)
    t[0:28] = rgb(0.15, 0.12, 0.1)
    return t * (0.85 + 0.2 * fbm(w, h, 4, 3, 17))[..., None]


def tex_board():
    w, h = 96, 64
    t = fill(w, h, (0.48, 0.34, 0.2)) * (0.85 + 0.2 * fbm(w, h, 6, 3, 18))[..., None]
    for _ in range(9):
        pw, ph = rng.integers(12, 22), rng.integers(14, 24)
        px, py = rng.integers(2, w - pw - 2), rng.integers(2, h - ph - 2)
        t[py:py + ph, px:px + pw] = rgb(0.84, 0.81, 0.7) * rng.uniform(0.8, 1.0)
        t[py + ph - 4:py + ph - 2, px + 2:px + pw - 2] *= 0.6
    return t


def tex_clock():
    n = 64
    y, x = np.mgrid[0:n, 0:n]
    t = fill(n, n, (0.88, 0.86, 0.78))
    r = np.hypot(x - 31.5, y - 31.5)
    t[r > 29] = rgb(0.12, 0.12, 0.12)
    for k in range(12):
        a = k / 12 * 2 * math.pi
        cx, cy = 31.5 + 24 * math.sin(a), 31.5 + 24 * math.cos(a)
        t[(np.abs(x - cx) < 1.5) & (np.abs(y - cy) < 1.5)] = rgb(0.1, 0.1, 0.1)
    return t


# ---------------------------------------------------------------- materials --------------

MATS = {}


def material(name, img=None, color=(1, 1, 1), emission=None, emission_strength=1.0, roughness=0.9, scale=(1.0, 1.0)):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    if img is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.interpolation = "Closest"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if emission is not None:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    elif emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    MATS[name] = {"mat": m, "scale": scale, "bm": bmesh.new()}
    return name


def build_materials():
    material("floor", image("floor", tex_floor()), scale=(2, 2))
    material("wall", image("wall", tex_wall()), scale=(2, WALL_H))
    material("ceiling", image("ceiling", tex_ceiling()), scale=(2, 2))
    material("wood", image("wood", tex_wood()), scale=(0.6, 1.2))
    material("metal", image("metal", tex_metal()), scale=(1, 1), roughness=0.6)
    material("metal_dark", image("metal_dark", tex_metal((0.2, 0.21, 0.22), 30)), scale=(1, 1), roughness=0.5)
    material("door", image("door", tex_door()), scale=(1.0, 2.2))
    material("paper", image("paper", tex_paper()), scale=(0.3, 0.3))
    material("screen", image("screen", tex_screen()), emission=True, emission_strength=1.6)
    material("grille", image("grille", tex_grille()), scale=(0.2, 0.2))
    material("mattress", image("mattress", tex_mattress()), scale=(0.9, 0.9))
    material("blanket", image("blanket", tex_blanket()), scale=(1.0, 1.0))
    material("hazard", image("hazard", tex_hazard()))
    material("plastic", image("plastic", tex_plastic()), scale=(0.5, 0.5))
    material("keys", image("keys", tex_keys()))
    material("poster", image("poster", tex_poster()))
    material("board", image("board", tex_board()))
    material("clock", image("clock", tex_clock()))
    material("black", color=(0.01, 0.01, 0.01), roughness=1)
    material("rubber", color=(0.06, 0.06, 0.06), roughness=1)
    material("sign_red", color=(0.35, 0.03, 0.02), emission=(0.9, 0.06, 0.04), emission_strength=1.2)
    material("sign_green", color=(0.03, 0.25, 0.08), emission=(0.12, 1.0, 0.35), emission_strength=1.2)
    material("sign_text", color=(0.95, 0.92, 0.8), emission=(0.95, 0.92, 0.8), emission_strength=0.6)
    material("dial", color=(0.8, 0.6, 0.25), emission=(0.9, 0.62, 0.25), emission_strength=1.0)
    material("poster_text", color=(0.95, 0.88, 0.62))
    material("glass", color=(0.05, 0.08, 0.1), emission=(0.05, 0.09, 0.14), emission_strength=0.6, roughness=0.2)


# ---------------------------------------------------------------- geometry helpers -------

def box_uv(bm, faces, su, sv):
    """World-space box mapping: consistent texel density on every face."""
    uv = bm.loops.layers.uv.verify()
    for f in faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for loop in f.loops:
            co = loop.vert.co
            if ax == 0:
                u, v = co.y * (1 if n.x > 0 else -1), co.z
            elif ax == 1:
                u, v = co.x * (-1 if n.y > 0 else 1), co.z
            else:
                u, v = co.x, co.y
            loop[uv].uv = (u / su, v / sv)


def box(mat, center, size, rot_y=0.0, bm=None):
    """Axis-aligned box in THREE coords (optionally turned around the vertical axis)."""
    target = bm if bm is not None else MATS[mat]["bm"]
    res = bmesh.ops.create_cube(target, size=1.0)
    verts = res["verts"]
    sx, sy, sz = size
    m = Matrix.Translation(B(*center)) @ Matrix.Rotation(rot_y, 4, "Z") @ Matrix.Diagonal((sx, sz, sy, 1))
    bmesh.ops.transform(target, matrix=m, verts=verts)
    faces = {f for v in verts for f in v.link_faces}
    su, sv = MATS[mat]["scale"]
    box_uv(target, faces, su, sv)
    return faces


def cylinder(mat, center, radius, length, axis="y", segments=8):
    target = MATS[mat]["bm"]
    res = bmesh.ops.create_cone(target, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=length)
    verts = res["verts"]
    rot = {"y": Matrix.Identity(4), "x": Matrix.Rotation(math.pi / 2, 4, "Y"), "z": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
    bmesh.ops.transform(target, matrix=Matrix.Translation(B(*center)) @ rot, verts=verts)
    faces = {f for v in verts for f in v.link_faces}
    su, sv = MATS[mat]["scale"]
    box_uv(target, faces, su, sv)


FACING = {  # THREE facing -> (right vector, normal) in THREE coords
    "+z": ((1, 0, 0), (0, 0, 1)),
    "-z": ((-1, 0, 0), (0, 0, -1)),
    "+x": ((0, 0, -1), (1, 0, 0)),
    "-x": ((0, 0, 1), (-1, 0, 0)),
}


def decal(mat, center, w, h, facing):
    """Flat textured quad with 0..1 UVs, readable from the `facing` side."""
    target = MATS[mat]["bm"]
    r, _ = FACING[facing]
    c = Vector(center); r = Vector(r); up = Vector((0, 1, 0))
    corners = [c - r * w / 2 - up * h / 2, c + r * w / 2 - up * h / 2, c + r * w / 2 + up * h / 2, c - r * w / 2 + up * h / 2]
    verts = [target.verts.new(B(*p)) for p in corners]
    face = target.faces.new(verts)
    uv = target.loops.layers.uv.verify()
    for loop, coord in zip(face.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        loop[uv].uv = coord


def floor_quad(mat, x0, z0, x1, z1, y=0.002):
    target = MATS[mat]["bm"]
    verts = [target.verts.new(B(x, y, z)) for x, z in [(x0, z1), (x1, z1), (x1, z0), (x0, z0)]]
    face = target.faces.new(verts)
    uv = target.loops.layers.uv.verify()
    for loop, coord in zip(face.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        loop[uv].uv = coord


def text(mat, body, center, size, facing, depth=0.01):
    curve = bpy.data.curves.new("txt", "FONT")
    curve.body = body
    curve.font = bpy.data.fonts.load(FONT_PATH, check_existing=True)
    curve.size = size
    curve.extrude = depth
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    obj = bpy.data.objects.new("txt", curve)
    bpy.context.scene.collection.objects.link(obj)
    turn = {"+z": 0, "-z": math.pi, "+x": math.pi / 2, "-x": -math.pi / 2}[facing]
    obj.matrix_world = Matrix.Translation(B(*center)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
    deps = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(deps))
    mesh.transform(obj.matrix_world)
    MATS[mat]["bm"].from_mesh(mesh)
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)


# ---------------------------------------------------------------- level ------------------

def wall(center, size):
    box("wall", center, size)


def shell():
    box("floor", (0.5, -0.05, 6), (13, 0.1, 22))
    # sorting room
    wall((0, 1.6, -4.1), (10.4, WALL_H, 0.2))
    wall((-5.1, 1.6, 0), (0.2, WALL_H, 8.4))
    wall((5.1, 1.6, 0), (0.2, WALL_H, 8.4))
    wall((-3, 1.6, 4.1), (4.4, WALL_H, 0.2))
    wall((3, 1.6, 4.1), (4.4, WALL_H, 0.2))
    box("wall", (0, 2.8, 4.1), (1.6, 0.8, 0.2))
    # corridor
    wall((-1.6, 1.6, 7.45), (0.2, WALL_H, 6.5))        # west, up to the exit
    wall((-1.6, 1.6, 14.3), (0.2, WALL_H, 3.4))        # west, after the exit
    box("wall", (-1.6, 2.8, 12), (0.2, 0.8, 1.2))      # exit lintel
    wall((1.6, 1.6, 8.6), (0.2, WALL_H, 8.8))
    wall((1.6, 1.6, 15.3), (0.2, WALL_H, 1.4))
    box("wall", (1.6, 2.8, 13.8), (0.2, 0.8, 1.6))
    wall((-0.85, 1.6, 16.1), (0.7, WALL_H, 0.2))      # sector D end wall, around the door
    wall((0.85, 1.6, 16.1), (0.7, WALL_H, 0.2))
    box("wall", (0, 2.8, 16.1), (1.0, 0.8, 0.2))
    # cell
    wall((3.85, 1.6, 10.9), (4.5, WALL_H, 0.2))
    wall((6.1, 1.6, 13.5), (0.2, WALL_H, 5.2))
    wall((3.85, 1.6, 16.1), (4.5, WALL_H, 0.2))
    # ceilings
    box("ceiling", (0, WALL_H + 0.05, 0), (10.4, 0.1, 8.4))
    box("ceiling", (0, WALL_H + 0.05, 10.1), (3.2, 0.1, 11.8))
    box("ceiling", (3.85, WALL_H + 0.05, 13.5), (4.5, 0.1, 5.2))
    # darkness behind the open doors
    box("black", (0, 1.1, 16.3), (1.0, 2.2, 0.2))
    box("black", (-1.8, 1.1, 12), (0.2, 2.2, 1.2))


def door_frame(center, width, height, facing_axis):
    """Painted metal frame around an opening in a wall along x (facing_axis='z') or z ('x')."""
    x, _, z = center
    t = 0.08
    if facing_axis == "z":
        box("metal_dark", (x - width / 2 - t / 2, height / 2, z), (t, height, 0.26))
        box("metal_dark", (x + width / 2 + t / 2, height / 2, z), (t, height, 0.26))
        box("metal_dark", (x, height + t / 2, z), (width + 2 * t, t, 0.26))
    else:
        box("metal_dark", (x, height / 2, z - width / 2 - t / 2), (0.26, height, t))
        box("metal_dark", (x, height / 2, z + width / 2 + t / 2), (0.26, height, t))
        box("metal_dark", (x, height + t / 2, z), (0.26, t, width + 2 * t))


def lamp_housing(x, z):
    box("metal", (x, WALL_H - 0.03, z), (1.35, 0.06, 0.28))
    box("metal_dark", (x - 0.4, WALL_H - 0.02, z), (0.04, 0.04, 0.3))
    box("metal_dark", (x + 0.4, WALL_H - 0.02, z), (0.04, 0.04, 0.3))


def radiator(center, length, along="x"):
    x, y, z = center
    fins = int(length / 0.08)
    for i in range(fins):
        o = -length / 2 + (i + 0.5) * length / fins
        if along == "x":
            box("metal", (x + o, y, z), (0.05, 0.6, 0.1))
        else:
            box("metal", (x, y, z + o), (0.1, 0.6, 0.05))
    if along == "x":
        cylinder("metal_dark", (x, y + 0.34, z), 0.025, length + 0.3, "x", 6)
    else:
        cylinder("metal_dark", (x, y + 0.34, z), 0.025, length + 0.3, "z", 6)


def desk(center, size, legs=True):
    x, y, z = center
    sx, sy, sz = size
    box("wood", (x, sy - 0.025, z), (sx, 0.05, sz))
    if legs:
        for dx in (-1, 1):
            for dz in (-1, 1):
                box("metal_dark", (x + dx * (sx / 2 - 0.06), (sy - 0.05) / 2, z + dz * (sz / 2 - 0.06)), (0.05, sy - 0.05, 0.05))


def chair(x, z, rot):
    seat = 0.46
    box("wood", (x, seat, z), (0.42, 0.04, 0.42), rot)
    c, s = math.cos(rot), math.sin(rot)
    def at(dx, dz):
        return (x + dx * c + dz * s, z - dx * s + dz * c)
    for dx in (-0.18, 0.18):
        for dz in (-0.18, 0.18):
            px, pz = at(dx, dz)
            box("metal_dark", (px, seat / 2, pz), (0.03, seat, 0.03), rot)
    bx, bz = at(0, -0.2)
    box("wood", (bx, seat + 0.3, bz), (0.42, 0.3, 0.03), rot)


def sorting_room():
    # terminal desk + CRT + keyboard
    desk((0, 0.8, -3.3), (2.4, 0.8, 1.0))
    box("wood", (0.75, 0.4, -3.3), (0.7, 0.7, 0.9))  # drawer pedestal
    for i in range(3):
        box("metal_dark", (0.75, 0.2 + i * 0.22, -2.84), (0.18, 0.025, 0.02))
    box("plastic", (0, 1.06, -3.48), (0.56, 0.46, 0.46))
    box("plastic", (0, 1.02, -3.78), (0.36, 0.34, 0.2))
    box("plastic", (0, 0.84, -3.45), (0.3, 0.04, 0.3))
    decal("screen", (0, 1.08, -3.249), 0.44, 0.33, "+z")
    box("keys", (0, 0.815, -2.98), (0.5, 0.03, 0.18))
    cylinder("rubber", (0.15, 0.6, -3.7), 0.012, 0.6, "z", 4)
    # papers on the desk
    for i, (px, pz, r) in enumerate([(-0.7, -3.2, 0.3), (-0.5, -3.0, -0.2), (-0.85, -3.5, 0.1), (0.6, -3.05, 0.5)]):
        box("paper", (px, 0.802 + i * 0.002, pz), (0.21, 0.002, 0.3), r)
    chair(0.95, -2.45, 0.6)

    # sorting table with card stacks and loose cards
    desk((-1.5, 0.8, 0.8), (2.2, 0.8, 1.2))
    for i, (px, pz, hgt) in enumerate([(-2.2, 0.55, 0.12), (-1.9, 0.6, 0.2), (-1.6, 0.55, 0.08), (-1.0, 1.1, 0.16), (-0.8, 0.6, 0.1)]):
        box("paper", (px, 0.8 + hgt / 2, pz), (0.22, hgt, 0.15), 0.1 * i)
    for i in range(14):
        px = -2.4 + rng.uniform(0, 1.8); pz = 0.3 + rng.uniform(0, 1.0)
        box("paper", (px, 0.802 + i * 0.001, pz), (0.15, 0.002, 0.1), rng.uniform(0, math.pi))
    for i in range(6):  # cards fallen on the floor
        box("paper", (-2.6 + rng.uniform(0, 2.4), 0.003, -0.2 + rng.uniform(0, 2.0)), (0.15, 0.002, 0.1), rng.uniform(0, math.pi))
    chair(-1.5, 0.05, 0.0)
    chair(-0.4, 1.6, math.pi + 0.4)

    # card cabinet: grid of drawers with handles and labels
    box("metal", (-4.6, 1.1, -1), (0.7, 2.2, 3))
    for row in range(5):
        for col in range(6):
            y = 0.3 + row * 0.42; z = -2.25 + col * 0.5
            box("metal", (-4.24, y, z), (0.03, 0.36, 0.44))
            box("metal_dark", (-4.21, y - 0.05, z), (0.03, 0.03, 0.14))
            box("paper", (-4.222, y + 0.08, z), (0.005, 0.06, 0.12))

    # radio table + radio
    desk((4.4, 0.8, 1.5), (0.8, 0.8, 0.8))
    box("wood", (4.42, 0.97, 1.5), (0.32, 0.34, 0.6))
    decal("grille", (4.259, 0.98, 1.36), 0.24, 0.22, "-x")
    box("dial", (4.255, 1.07, 1.66), (0.01, 0.06, 0.18))
    cylinder("metal_dark", (4.25, 0.9, 1.66), 0.025, 0.03, "x", 8)
    cylinder("metal_dark", (4.42, 1.35, 1.3), 0.006, 0.45, "y", 4)  # antenna

    # radiators, pipes
    radiator((2.6, 0.45, -3.93), 1.2, "x")
    radiator((-2.2, 0.45, -3.93), 1.2, "x")
    radiator((4.93, 0.45, -1.4), 1.0, "z")
    cylinder("metal_dark", (4.85, 1.6, -3.85), 0.05, WALL_H, "y", 8)
    cylinder("metal_dark", (0.5, 3.0, -3.85), 0.05, 8.7, "x", 8)

    # wall clock (23:59), poster, notice
    cylinder("metal_dark", (2.5, 2.45, -3.98), 0.2, 0.04, "z", 16)
    decal("clock", (2.5, 2.45, -3.955), 0.36, 0.36, "+z")
    box("black", (2.5, 2.52, -3.95), (0.025, 0.15, 0.01))                     # hour hand ~12
    box("black", (2.47, 2.53, -3.948), (0.015, 0.17, 0.01), 0)                # minute hand ~59
    decal("poster", (-2.8, 1.85, -3.995), 0.7, 1.05, "+z")
    text("poster_text", "НОРМА —", (-2.8, 1.62, -3.985), 0.11, "+z", 0.003)
    text("poster_text", "ЗАКОН", (-2.8, 1.48, -3.985), 0.13, "+z", 0.003)
    text("sign_text", "КАРТОТЕКА", (-4.2, 2.5, -1), 0.12, "+x", 0.005)

    lamp_housing(-1.5, -1)
    lamp_housing(2.5, 1.5)
    door_frame((0, 0, 4.1), 1.6, 2.4, "z")


def corridor():
    lamp_housing(0, 7)
    lamp_housing(0, 13)
    cylinder("metal_dark", (1.25, 2.95, 10.1), 0.06, 11.8, "z", 8)
    cylinder("metal_dark", (1.1, 2.75, 10.1), 0.035, 11.8, "z", 6)
    for z in (6, 9, 12, 15):
        box("metal_dark", (1.25, 3.07, z), (0.16, 0.2, 0.04))
    # notice board, extinguisher box, vent, bench
    box("wood", (1.48, 1.55, 6.2), (0.02, 0.86, 1.26))
    decal("board", (1.465, 1.55, 6.2), 1.2, 0.8, "-x")
    box("sign_red", (1.45, 1.0, 9.5), (0.12, 0.5, 0.3))
    text("sign_text", "01", (1.385, 1.05, 9.5), 0.1, "-x", 0.004)
    box("metal_dark", (-1.48, 0.35, 9.2), (0.04, 0.3, 0.5))
    for i in range(5):
        box("black", (-1.46, 0.25 + i * 0.05, 9.2), (0.02, 0.015, 0.44))
    box("wood", (-1.3, 0.42, 6.5), (0.35, 0.05, 1.6))
    for dz in (-0.7, 0.7):
        box("metal_dark", (-1.3, 0.2, 6.5 + dz), (0.3, 0.4, 0.04))
    # sector D: frame, sign, hazard stripes, drain
    door_frame((0, 0, 16.0), 1.4, 2.2, "z")
    box("sign_red", (0, 2.5, 15.92), (0.9, 0.24, 0.04))
    text("sign_text", "СЕКТОР Д", (0, 2.5, 15.895), 0.13, "-z", 0.005)
    floor_quad("hazard", -0.9, 14.9, 0.9, 15.35)
    cylinder("metal_dark", (0.6, 0.003, 13.0), 0.12, 0.006, "y", 10)
    # service exit: frame + sign
    door_frame((-1.6, 0, 12), 1.2, 2.2, "x")
    box("sign_green", (-1.47, 2.5, 12), (0.04, 0.22, 0.7))
    text("sign_text", "ВИХІД", (-1.445, 2.5, 12), 0.12, "+x", 0.005)
    door_frame((1.6, 0, 13.8), 1.6, 2.4, "x")


def cell():
    lamp_housing(3.8, 13.5)
    box("metal_dark", (5.3, 0.25, 13.5), (1.0, 0.06, 2.2))
    for dx in (-0.45, 0.45):
        for dz in (-1.05, 1.05):
            box("metal_dark", (5.3 + dx, 0.14, 13.5 + dz), (0.05, 0.28, 0.05))
    box("mattress", (5.3, 0.36, 13.5), (0.9, 0.14, 2.1))
    box("blanket", (5.3, 0.45, 13.75), (0.94, 0.05, 1.3))
    box("mattress", (5.3, 0.48, 12.7), (0.6, 0.1, 0.35))
    # high barred window on the east wall
    box("glass", (5.995, 2.25, 13.5), (0.01, 0.5, 0.8))
    for i in range(5):
        box("metal_dark", (5.98, 2.25, 13.18 + i * 0.16), (0.03, 0.55, 0.03))
    # bucket, scratched tally on the wall
    cylinder("metal", (2.6, 0.18, 15.6), 0.16, 0.36, "y", 10)
    for i in range(7):
        box("black", (5.993, 1.2, 12.0 + i * 0.05), (0.004, 0.18, 0.012))
    box("black", (5.991, 1.2, 12.16), (0.004, 0.012, 0.36))


def build_doors():
    """Separate objects so the game can slide them open by name."""
    specs = [
        ("door_room", (0, 1.2, 4.1), (1.6, 2.4, 0.08)),
        ("door_sector_d", (0, 1.1, 15.95), (1.4, 2.2, 0.1)),
        ("door_exit", (-1.55, 1.1, 12), (0.08, 2.2, 1.2)),
    ]
    for name, center, size in specs:
        bm = bmesh.new()
        res = bmesh.ops.create_cube(bm, size=1.0)
        sx, sy, sz = size
        bmesh.ops.transform(bm, matrix=Matrix.Diagonal((sx, sz, sy, 1)), verts=res["verts"])
        su, sv = MATS["door"]["scale"]
        box_uv(bm, bm.faces, su, sv)
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh); bm.free()
        mesh.materials.append(MATS["door"]["mat"])
        obj = bpy.data.objects.new(name, mesh)
        obj.location = B(*center)
        bpy.context.scene.collection.objects.link(obj)


def flush_batches():
    for name, entry in MATS.items():
        bm = entry["bm"]
        if not bm.verts:
            bm.free(); continue
        mesh = bpy.data.meshes.new(f"level_{name}")
        bm.to_mesh(mesh); bm.free()
        mesh.materials.append(entry["mat"])
        obj = bpy.data.objects.new(f"level_{name}", mesh)
        bpy.context.scene.collection.objects.link(obj)


def main():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj)
    build_materials()
    shell()
    sorting_room()
    corridor()
    cell()
    build_doors()
    flush_batches()
    os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(OUT), export_format="GLB", export_yup=True)
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"PROCESSED_LEVEL_OK {OUT} objects={len(bpy.data.objects)} faces={tris}")


main()
