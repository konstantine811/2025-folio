"""Draws the large maps of the valley under the red wall. The seed fixes the result.
The grain of the rust comes from photos of Poly Haven (CC0): rusty_metal_04, rusty_metal_05.

  Blender -b --factory-startup --python scripts/redwall-bake.py -- <dir with *-Diffuse.jpg> <out dir> [wall|drifts]

wall: 96 x 48 m of plates. Colour, alpha is ice. Repeats sideways, a cornice hides the joint of two storeys.
wall-relief: normal X and Y (GL), cavity. drifts: 64 m of snow, +X is downwind: normal X and Y, height."""
import bpy, sys, numpy as np
args = sys.argv[sys.argv.index("--") + 1:]
src, out, only = args[0], args[1], args[2:]
rng = np.random.default_rng(417)

def save(name, a):
    h, w = a.shape[:2]
    if a.shape[2] == 3: a = np.dstack([a, np.ones((h, w))])
    i = bpy.data.images.new(name, w, h, alpha=True); i.alpha_mode = "CHANNEL_PACKED"; i.colorspace_settings.name = "Non-Color"
    i.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); i.filepath_raw = f"{out}/{name}.png"; i.file_format = "PNG"; i.save()
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def photo(name, f, metres, turn=0):
    """Brightness of a photo laid over the field at a size, without its large stains: mean 0, deviation 1."""
    i = bpy.data.images.load(f"{src}/{name}.jpg"); i.colorspace_settings.name = "Non-Color"
    a = np.empty(len(i.pixels), np.float32); i.pixels.foreach_get(a); a = a.reshape(i.size[1], i.size[0], 4)[..., :3].mean(2)
    n = int(round(metres / f.size)); k = max(1, a.shape[0] // n); m = a.shape[0] // k
    a = a[:m * k, :m * k].reshape(m, k, m, k).mean((1, 3)); a = np.rot90(a, turn)
    y = (np.arange(f.h) * m / n).astype(int) % m; x = (np.arange(f.w) * m / n).astype(int) % m
    a = a[np.ix_(y, x)]; a = a - a.mean()
    return (a / a.std()).astype(np.float32)
class Field:
    """A repeating rectangle, w x h pixels of `size` metres. Row 0 is the bottom."""
    def __init__(s, w, h, size):
        s.w, s.h, s.size = w, h, size
        s.fx = np.fft.rfftfreq(w, size)[None, :]; s.fy = np.fft.fftfreq(h, size)[:, None]
    def noise(s, lx, ly, octaves=1, fall=.5):
        """Smooth noise with features of lx by ly metres, mean 0, deviation 1."""
        total = 0
        for o in range(octaves):
            k = np.hypot(s.fx * lx, s.fy * ly) / 2 ** o
            f = np.fft.rfft2(rng.standard_normal((s.h, s.w))) * np.exp(-((k - .5) / .32) ** 2)
            f[0, 0] = 0
            n = np.fft.irfft2(f, (s.h, s.w)); total = total + n / n.std() * fall ** o
        return (total / total.std()).astype(np.float32)
    def blur(s, a, r, ry=None):
        ry = r if ry is None else ry
        return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * ((s.fx * r) ** 2 + (s.fy * ry) ** 2)), (s.h, s.w)).astype(np.float32)
    def normal(s, height, strength=1):
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * s.size) * strength
        dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * s.size) * strength
        l = np.sqrt(dx * dx + dy * dy + 1)
        return -dx / l * .5 + .5, -dy / l * .5 + .5

def drifts():
    f = Field(2048, 2048, 64 / 2048)
    u = np.arange(f.w, dtype=np.float32)[None, :]
    def lean(h, metres):
        """The wind pushes the crests forward: a long back, a short steep face."""
        at = u - h * metres / f.size; i = np.floor(at).astype(int); t = at - i; r = np.arange(f.h)[:, None]
        return h[r, i % f.w] * (1 - t) + h[r, (i + 1) % f.w] * t
    swell = lean(f.noise(17, 12, 2, .3), .9) * .16
    # Sastrugi: in fields, with calm snow between them.
    ground = f.noise(3.3, 1.7, 2, .42) + f.noise(11, 6) * .5
    cut = np.maximum(lean(ground, .26) - .25, 0); cut = cut / (1 + .5 * cut)
    where = step(-.1, 1.3, f.noise(17, 11, 2))
    small = np.maximum(lean(f.noise(.95, .5, 2), .05) - .1, 0) * step(-.2, 1.2, f.noise(7, 5, 2))
    h = swell + cut * where * .06 + small * .006
    h = f.blur(h, .035)
    x, y = f.normal(h)
    shape = h - f.blur(h, 1.3)
    save("drifts", np.dstack([x, y, np.clip(.5 + shape * 4.5, 0, 1)]))

def wall():
    f = Field(4096, 2048, 96 / 4096)
    W, H, M = 96., 48., f.size
    U = (np.arange(f.w) + .5)[None, :] * M; V = (np.arange(f.h) + .5)[:, None] * M
    high = np.zeros((f.h, f.w), np.float32); tone = np.zeros_like(high); dark = np.zeros_like(high); ice = np.zeros_like(high); soot = np.zeros_like(high)
    lips = []                                  # (u0, u1, v, longest drip)
    def box(u0, v0, u1, v1, pad=0):
        """Pixels of a rectangle and the distance to its edge inside it, metres. Sideways it may cross the border."""
        cols = np.arange(int((u0 - pad) / M), int((u1 + pad) / M) + 1); rows = np.arange(max(0, int((v0 - pad) / M)), min(f.h, int((v1 + pad) / M) + 1))
        u = (cols + .5) * M; v = (rows + .5) * M
        d = np.minimum(np.minimum(u - u0, u1 - u)[None, :], np.minimum(v - v0, v1 - v)[:, None])
        return np.ix_(rows, cols % f.w), d.astype(np.float32)
    def raised(u0, v0, u1, v1, by, bevel=.07, drip=0., mark=None):
        at, d = box(u0, v0, u1, v1)
        k = np.clip(d / bevel, 0, 1); high[at] += by * k
        if mark is not None: tone[at] += mark * (d > 0)
        if drip: lips.append((u0, u1, v0, drip))
    def hole(u0, v0, u1, v1, deep=.35):
        at, d = box(u0, v0, u1, v1); k = np.clip(d / .05, 0, 1); high[at] -= deep * k; dark[at] = np.maximum(dark[at], k)

    def plates(u0, v0, u1, v1, depth=0):
        w, h = u1 - u0, v1 - v0
        if depth and w * h < 420 and (min(w, h) < 3.2 or w * h < 34 or rng.random() < (.3 if w * h > 180 else .55 if w * h > 80 else .74)): return plate(u0, v0, u1, v1)
        t = rng.choice([.28, .36, .5, .62, .7])
        if h > w * rng.uniform(.7, 1.25): m = v0 + h * t; plates(u0, v0, u1, m, depth + 1); plates(u0, m, u1, v1, depth + 1)
        else: m = u0 + w * t; plates(u0, v0, m, v1, depth + 1); plates(m, v0, u1, v1, depth + 1)
    def plate(u0, v0, u1, v1):
        w, h, g = u1 - u0, v1 - v0, .045
        out_ = rng.choice([0, .05, .1, .16, .24], p=[.3, .25, .2, .15, .1])
        raised(u0 + g, v0 + g, u1 - g, v1 - g, .12 + out_, drip=(1.5 + 16 * out_) if rng.random() < .03 + out_ * .9 else 0, mark=rng.normal(0, 1))
        k = rng.random() * 1.45
        if k < .16 and w > 3 and h > 3:          # a raised field inside a frame
            i = rng.uniform(.35, .8); raised(u0 + i, v0 + i, u1 - i, v1 - i, rng.choice([-.09, .09]), drip=rng.choice([0, 2.5]), mark=rng.normal(0, .5))
        elif k < .25 and w > 2.5 and h > 3:      # louvres
            a, b = u0 + w * rng.uniform(.15, .4), v0 + h * rng.uniform(.2, .5); c, d = min(u1 - .5, a + rng.uniform(1.4, 3.2)), min(v1 - .5, b + rng.uniform(2, 4))
            raised(a - .18, b - .18, c + .18, d + .18, .14, drip=5)
            if rng.random() < .5:
                for s in np.arange(a + .1, c - .1, .36): hole(s, b + .1, s + .2, d - .1)
            else:
                for s in np.arange(b + .1, d - .1, .36): hole(a + .1, s, c - .1, s + .2)
        elif k < .33 and h > 5:                  # a deep slot
            a = u0 + w * rng.uniform(.2, .75); b = v0 + h * rng.uniform(.1, .3); hole(a, b, a + rng.uniform(.3, .55), b + h * rng.uniform(.35, .6), .5)
        elif k < .46 and w > 4:                  # stiffening ribs
            n = rng.integers(2, 6); pitch = w / n
            for i in range(1, n): raised(u0 + i * pitch - .11, v0 + .3, u0 + i * pitch + .11, v1 - .3, .2, .05)
        elif k < .58 and w > 3:                  # a few thin shelves, never the same
            for _ in range(rng.integers(1, 4)):
                a = u0 + w * rng.uniform(0, .5); b = v0 + h * rng.uniform(.15, .9); raised(a, b, min(u1, a + w * rng.uniform(.25, .7)), b + rng.uniform(.14, .3), .3, .05, drip=rng.choice([0, 0, rng.uniform(3, 9)]))
        elif k < .7 and min(w, h) > 2.6:          # boxes and hatches
            for _ in range(rng.integers(1, 3)):
                a, b = u0 + w * rng.uniform(.1, .75), v0 + h * rng.uniform(.1, .8); s, t = rng.uniform(.5, 1.7), rng.uniform(.4, 1.9)
                raised(a, b, min(a + s, u1 - .1), min(b + t, v1 - .1), rng.uniform(.12, .3), .06, drip=rng.choice([0, 0, 0, 4]), mark=rng.normal(0, .6))
        if rng.random() < .4:                    # bolts along the edge
            for v in (v0 + .28, v1 - .28):
                for u in np.arange(u0 + .3, u1 - .2, .62): raised(u - .055, v - .055, u + .055, v + .055, .05, .04)
    # Columns first: the wall is built of tall bays.
    cuts = [0.]
    while cuts[-1] < W - 24: cuts.append(cuts[-1] + rng.uniform(9, 21))
    cuts += [cuts[-1] + (W - cuts[-1]) * .45, W]
    for a, b in zip(cuts, cuts[1:]): plates(a, 0, b, H - 1.1)
    for a in cuts[1:-1:2]:                       # main seams are wide and deep
        at, d = box(a - .3, 0, a + .3, H); high[at] -= .4 * np.clip(d / .12, 0, 1); dark[at] = np.maximum(dark[at], .6 * np.clip(d / .2, 0, 1))
    for _ in range(7):                           # pipes and cables down the whole face
        a, r = rng.uniform(1, W - 1), rng.choice([.07, .12, .24]); at, d = box(a - r, 0, a + r, H)
        high[at] = np.maximum(high[at], .28 + np.sqrt(np.maximum(0, r * r - (r - d) ** 2)) * 1.6 * (d > 0)) * (d > 0) + high[at] * (d <= 0); tone[at] = np.where(d > 0, -1.4, tone[at])
        for v in np.arange(rng.uniform(1, 5), H - 2, 5.3): raised(a - r - .16, v, a + r + .16, v + .3, .2, .05, drip=rng.choice([0, 0, 0, 4]))
    raised(-.0, H - 1.1, W, H, .6, .12); lips.append((0, W, H - 1.1, 7))

    line = lambda lx: Field(f.w, 16, M).noise(lx, 9)[0]
    for u0, u1, v, longest in lips:              # water froze on its way down from every ledge
        cols = np.arange(int(u0 / M), int(u1 / M)); c = cols % f.w
        if len(cols) < 4: continue
        fine, mid, wide = line(rng.uniform(.14, .3)), line(rng.uniform(.6, 1.3)), line(5)
        big = step(-.2, 1.5, wide) if u1 - u0 > 5 else rng.uniform(.15, 1)
        # Mostly a short ragged fringe, with a few sheets that got far.
        far = np.clip(.16 + .34 * mid[c], 0, 1) ** 1.6 * 1.5 + np.clip(.1 + .1 * fine[c], 0, 1)
        length = longest * np.broadcast_to(big, (f.w,))[c] * np.clip(far * np.clip(.8 + .3 * fine[c], .2, 1.3), .01, 1.2)
        n = int(longest * 1.25 / M); rows = np.arange(int(v / M) - 1, max(-1, int(v / M) - n), -1)
        away = (np.arange(len(rows)) * M)[:, None]
        # Threads of ice, some of them alone and long, over a thin glaze.
        thread = line(.085)[c]; reach = length * np.clip(.62 + .42 * thread, .12, 1.25)
        k = np.clip((reach[None, :] - away) / (.08 + .5 * reach[None, :]), 0, 1) ** .7 * np.clip(.5 + .3 * thread, .1, .95)
        k = np.maximum(k, .5 * np.exp(-away / (.25 + length[None, :] * .5)) * np.clip(length[None, :] * 2, 0, 1) * np.clip(.7 + .3 * thread, .2, 1))
        at = np.ix_(rows % f.h, c); ice[at] = np.maximum(ice[at], k * (rows >= 0)[:, None])
        # Dirt went further than the ice.
        n = int(min(26, 5 + longest * 3) / M); rows = np.arange(int(v / M) - 1, max(-1, int(v / M) - n), -1); away = (np.arange(len(rows)) * M)[:, None]
        k = np.exp(-away / (2 + longest * 1.4)) * np.clip(.25 + .5 * mid[c] + .35 * line(1.7)[c], 0, 1)[None, :]
        at = np.ix_(rows, c); soot[at] = np.maximum(soot[at], k)

    dents = f.noise(6, 8, 2) * .012 + f.noise(1.3, 1.6, 2) * .0025
    solid = f.blur(high, .012) + dents + f.blur(photo("rusty_metal_05-Diffuse", f, 4.8, 2), .02) * .0022
    cavity = np.clip(1 + (solid - f.blur(solid, .22)) * 2.2, 0, 1) * np.clip(1 + (solid - f.blur(solid, 1.1)) * 1.1, .25, 1)
    edge = np.clip((solid - f.blur(solid, .09)) * 9, 0, 1)
    ice = f.blur(ice, .014, .03)
    nx, ny = f.normal(solid + ice * .05, 1)
    save("wall-relief", np.dstack([nx, ny, cavity]))

    # Linear colours of old red lead: fresh orange rust, the red itself, soaked brown.
    red, brown, orange, soil = [np.array(c, np.float32) for c in ((.17, .027, .016), (.05, .0125, .0105), (.235, .052, .021), (.013, .0125, .016))]
    mix = lambda a, b, k: a * (1 - k[..., None]) + b * k[..., None]
    large, cloud, runs, hair = f.noise(22, 26, 3, .6), f.noise(3.2, 4.4, 4, .62), f.noise(1.5, 34, 3, .6), f.noise(.22, 7, 2)
    coarse, grit, pits = photo("rusty_metal_05-Diffuse", f, 16), photo("rusty_metal_04-Diffuse", f, 9.6, 1), photo("rusty_metal_05-Diffuse", f, 4.8, 2)
    age = .55 * tone + .5 * large + .3 * cloud - .3 * coarse - .08 * grit
    c = mix(np.broadcast_to(red, (f.h, f.w, 3)), brown, step(-.1, 1.9, age + .35 * runs) * .9)
    c = mix(c, orange, step(.4, 2.1, -age + .5 * f.noise(.9, 1.3, 4, .7)) * .42)
    c *= (1 + .08 * cloud + .07 * hair + .06 * tone + .07 * grit + .06 * pits + .06 * coarse)[..., None].clip(.4, 1.6)
    # Old frost that never melts: a pale wash in streaks.
    wash = step(1.7, 3.4, .8 * runs - .5 * large + .5 * hair + .3 * grit) * .22; ice = np.maximum(ice, wash)
    c = mix(c, orange * 1.12, edge * step(-.6, .9, cloud) * .6)
    # Whole strips of the wall are soaked through, from the top down.
    soak = step(.15, 1.5, f.noise(13, 80, 2, .45) + .3 * runs + .12 * hair); c = mix(c, soil * np.array([1.9, 1.05, 1], np.float32), soak * .84)
    c = mix(c, soil, np.clip(soot * .6 + step(.9, 2.4, runs + .25 * hair) * .5, 0, .86))
    c = mix(c, soil * .6, np.clip(dark, 0, 1) * .93)
    c *= (.3 + .7 * cavity)[..., None]
    srgb = np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-6) ** (1 / 2.4) - .055)
    save("wall", np.dstack([srgb, np.clip(ice, 0, 1)]))
    if "look" in only:                           # how it stands in low sun from the left
        n = np.dstack([nx * 2 - 1, ny * 2 - 1, np.zeros_like(nx)]); n[..., 2] = np.sqrt(np.maximum(0, 1 - n[..., 0] ** 2 - n[..., 1] ** 2))
        light = np.maximum(0, n @ np.array([-.62, .36, .7])) * 2.6 + .5
        l = mix(c, np.array([.5, .58, .63], np.float32), np.clip(ice, 0, 1) * .9) * light[..., None]
        save("look", np.where(l <= .0031308, l * 12.92, 1.055 * np.maximum(l, 1e-6) ** (1 / 2.4) - .055))

if not only or "drifts" in only: drifts()
if not only or "wall" in only: wall()
