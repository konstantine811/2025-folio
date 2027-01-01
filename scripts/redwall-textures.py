"""Packs CC0 textures of Poly Haven (snow_02, snow_05, rusty_metal_04) for the valley under the red wall.

  Blender -b --factory-startup --python scripts/redwall-textures.py -- <dir with *-Diffuse.jpg …> <out dir>

snow, tread, rust-relief: normal X and Y (GL), then height, height, roughness. rust: colour, alpha is paint left."""
import bpy, sys, numpy as np
src, out = sys.argv[-2:]
def load(name):
    i = bpy.data.images.load(f"{src}/{name}.jpg"); i.colorspace_settings.name = "Non-Color"
    a = np.empty(len(i.pixels), np.float32); i.pixels.foreach_get(a); return a.reshape(i.size[1], i.size[0], 4)
def half(a): return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
def save(name, a):
    h, w = a.shape[:2]; i = bpy.data.images.new(name, w, h, alpha=True); i.alpha_mode = "CHANNEL_PACKED"
    i.colorspace_settings.name = "Non-Color"
    i.pixels.foreach_set(a.astype(np.float32).ravel()); i.filepath_raw = f"{out}/{name}.png"; i.file_format = "PNG"; i.save()
def spread(a):
    lo, hi = np.percentile(a, (1, 99)); return np.clip((a - lo) / (hi - lo), 0, 1)
def pack(n, b): return np.dstack([n[..., 0], n[..., 1], b, np.ones_like(b)])
ao = lambda n: load(n + "-AO")[..., 0]
save("snow", half(pack(load("snow_02-nor_gl"), spread(load("snow_02-Displacement")[..., 0]) * .6 + .4 * spread(ao("snow_02")))))
# One wheel of the two in the picture: the left 24 % of it.
t = slice(0, 496)
tread = pack(load("snow_05-nor_gl"), spread(load("snow_05-Displacement")[..., 0]))[:, t]
x = (np.arange(256) + .5) / 256 * 496 - .5; i = np.clip(x.astype(int), 0, 494); f = (x - i)[None, :, None]
tread = tread[:, i] * (1 - f) + tread[:, i + 1] * f
save("tread", (tread[::2] + tread[1::2]) / 2)
paint = spread(load("rusty_metal_04-Metal")[..., 0])
rust = load("rusty_metal_04-Diffuse"); rust[..., 3] = paint; save("rust", half(rust))
save("rust-relief", half(pack(load("rusty_metal_04-nor_gl"), load("rusty_metal_04-Rough")[..., 0])))
