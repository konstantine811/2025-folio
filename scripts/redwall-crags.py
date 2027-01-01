"""Carves the cliffs of the valley under the red wall out of scanned rock. The seed fixes the result.

  Blender -b --factory-startup --python scripts/redwall-crags.py -- <scan dir> <out dir> [look]

<scan dir>/<id>/Displacement.png and Diffuse.png: marble_cliff_01 and marble_rock_03 of Poly Haven, CC0, 2K.
Real fractures at four sizes. Noise alone gives waves, and stone breaks along planes.
Each crag is a grid wrapped round an upright core: U goes round, V from the foot over the top.
crags.bin: for every crag (ROWS + 1) x (COLS + 1) points, int16 thousandths of its box (see crag.ts).
crag-N.webp source: normal of the full grid in model space. crag-N-data: hollows, tone, edges.
rock.webp source: 24 m of cliff for the steep land. RG slope, B how light the stone is."""
import bpy, sys, numpy as np
args = sys.argv[sys.argv.index("--") + 1:]; scans, out = args[:2]
COLS, ROWS = 160, 120
rng = np.random.default_rng(91)
def save(name, a):
    h, w = a.shape[:2]; a = np.dstack([a, np.ones((h, w))]); i = bpy.data.images.new(name, w, h, alpha=True); i.colorspace_settings.name = "Non-Color"
    i.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); i.filepath_raw = f"{out}/{name}.png"; i.file_format = "PNG"; i.save()
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

class Sheet:
    def __init__(s, n, wide, high):
        s.n, s.du, s.dv = n, wide / n, high / n
        s.fx = np.fft.rfftfreq(n, s.du)[None, :]; s.fy = np.fft.fftfreq(n, s.dv)[:, None]
        s.v = (np.arange(n) * s.dv)[:, None]; s.col = np.arange(n)[None, :]; s.row = np.arange(n)[:, None]
    def noise(s, lx, ly, octaves=1, fall=.5):
        total = 0
        for o in range(octaves):
            k = np.hypot(s.fx * lx, s.fy * ly) / 2 ** o
            f = np.fft.rfft2(rng.standard_normal((s.n, s.n))) * np.exp(-((k - .5) / .3) ** 2); f[0, 0] = 0
            n = np.fft.irfft2(f, (s.n, s.n)); total = total + n / n.std() * fall ** o
        return total / total.std()
    def blur(s, a, r, ry=None):
        return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * ((s.fx * r) ** 2 + (s.fy * (ry or r)) ** 2)), (s.n, s.n))
    def slide(s, a, metres):
        """Every point takes what lies `metres` further round."""
        at = s.col + metres / s.du; i = np.floor(at).astype(int); t = at - i
        return a[s.row, i % s.n] * (1 - t) + a[s.row, (i + 1) % s.n] * t

def photo(id, name):
    i = bpy.data.images.load(f"{scans}/{id}/{name}.png"); i.colorspace_settings.name = "Non-Color"; w, h = i.size
    a = np.empty(w * h * i.channels, np.float32); i.pixels.foreach_get(a); a = a.reshape(h, w, i.channels)[..., :3].mean(-1)
    lo, hi = np.percentile(a, (.5, 99.5)); return np.clip((a - lo) / (hi - lo), 0, 1)
SLABS, BLOCKS = [(photo(id, "Displacement"), photo(id, "Diffuse")) for id in ("marble_cliff_01", "marble_rock_03")]
def read(maps, u, v):
    """u, v in repeats of the scan."""
    a = maps[0]; h, w = a.shape; u, v = np.broadcast_arrays(u * w, v * h); i, j = np.floor(u).astype(int), np.floor(v).astype(int); s, t = u - i, v - j
    return [(m[j % h, i % w] * (1 - s) + m[j % h, (i + 1) % w] * s) * (1 - t) + (m[(j + 1) % h, i % w] * (1 - s) + m[(j + 1) % h, (i + 1) % w] * s) * t for m in maps]
def fused(maps, u, v, drop=.12):
    """Two places of the scan pushed through each other. The one in front shows, so no repeat is seen."""
    h1, c1 = read(maps, u, v); h2, c2 = read(maps, u * -1 + .37, v * .87 + .43); front = h1 > h2 - drop
    return np.where(front, h1, h2 - drop), np.where(front, c1, c2)

def crag(wide, deep, high, lean, shift, n=2048):
    round_ = np.pi * (wide + deep) / 2; s = Sheet(n, round_, high * 1.25); k = high / 90
    U = s.col / n + lean * s.v / round_ + shift; V = s.v / round_ + shift * 3
    # Slabs the size of the face, slabs on them, then blocks and splinters. All stand upright and lean one way.
    h1, c1 = fused(SLABS, U * 2, V * 1.05); h2, c2 = fused(SLABS, U * 5, V * 3.1)
    h3, c3 = fused(BLOCKS, U * 12, V * 8); h4, c4 = read(BLOCKS, U * 34, V * 27)
    h = h1 * 8.5 + h2 * 2.9 + h3 * .8 + h4 * .2; h = (h - h.mean()) * k
    mass = (h1 - h1.mean()) * 3; rib = h1
    # The core: a rounded box that narrows upward and closes over a ragged top.
    th = np.arange(n) / n * 2 * np.pi; cx, cz = np.cos(th), np.sin(th); p = 3.2
    r = (np.abs(cx) ** p + np.abs(cz) ** p) ** (-1 / p); cx, cz = cx * r, cz * r
    v = np.arange(n) / (n - 1)
    a = np.clip((v - .74) / .26, 0, 1); up = np.where(v < .74, v, .74 + .26 * (a - a * a / 2)) * 1.14; rho = (1 - .28 * (v / .8) ** 1.3) * np.sqrt(np.maximum(0, 1 - a ** 2.4))
    rho, up = rho[:, None], up[:, None]
    nx, nz = cx / (wide / 2), cz / (deep / 2); l = np.hypot(nx, nz); nx, nz = nx / l, nz / l
    grip = np.clip(rho * 1.6, 0, 1)
    peaks = s.blur(mass * .5 + rib * 1.6, 1.5 * k) * 4.5 * k * step(.45, .85, v)[:, None] * (1 - step(.93, 1, v)[:, None] * .8)
    x = cx[None] * wide / 2 * rho + nx[None] * h * grip; z = cz[None] * deep / 2 * rho + nz[None] * h * grip
    y = up * high + peaks + h * (1 - grip) * .5
    return finish(s, np.stack([x, y, z], -1), h, k, np.clip(.12 + .3 * c2 + .3 * c3 + .22 * c4, 0, 1))

def finish(s, P, h, k, tone):
    for e in (0, -1): P[e] = P[e].mean(0)
    du = np.roll(P, -1, 1) - np.roll(P, 1, 1); dv = np.empty_like(P); dv[1:-1] = P[2:] - P[:-2]; dv[0] = P[1] - P[0]; dv[-1] = P[-1] - P[-2]
    N_ = np.cross(dv, du); N_ /= np.maximum(1e-9, np.linalg.norm(N_, axis=-1, keepdims=True))
    hollow = np.clip(.62 + (h - s.blur(h, .5 * k)) / k * .55, 0, 1) * np.clip(.75 + (h - s.blur(h, 3.5 * k)) / k * .16, .15, 1)
    edge = np.clip((h - s.blur(h, .16 * k)) / k * 5, 0, 1)
    return P, N_, np.dstack([hollow, tone, edge])

def boulder(n=1024):
    """A block split along flat planes: the space that all of them leave, worn a little."""
    s = Sheet(n, 6.28, 3.14); th = np.arange(n) / n * 2 * np.pi; ph = np.arange(n) / (n - 1) * np.pi
    D = np.stack([np.cos(th)[None] * np.sin(ph)[:, None], np.repeat(-np.cos(ph)[:, None], n, 1), np.sin(th)[None] * np.sin(ph)[:, None]], -1)
    r = np.full((n, n), 9.)
    for _ in range(15):
        q = rng.standard_normal(3); q /= np.linalg.norm(q); c = np.maximum(.05, D @ q); r = np.minimum(r, rng.uniform(.72, 1.02) / c)
    # The scan is laid on from three sides, so it does not run together at the poles.
    w = np.abs(D) ** 7; w /= w.sum(-1, keepdims=True); own = lambda size: [sum(w[..., i] * m for i, m in enumerate(ms)) for ms in zip(*(read(BLOCKS, D[..., a] / size + .3 * i, D[..., b] / size + .2) for i, (a, b) in enumerate(((2, 1), (0, 2), (0, 1)))))]
    (h1, c1), (h2, c2) = own(2.2), own(.8)
    r = np.minimum(r, 1.35) + (h1 - .5) * .16 + (h2 - .5) * .05
    return finish(s, D * r[..., None] * .92, r, .05, np.clip(.15 + .45 * c1 + .35 * c2, 0, 1))

def tile(size=24, n=1024):
    s = Sheet(n, size, size); u, v = s.col / n, s.row / n
    h1, c1 = read(SLABS, u, v); h2, c2 = read(BLOCKS, u * 3, v * 3); h = h1 * 2.6 + h2 * .45
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * s.du); dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * s.dv); l = np.sqrt(dx * dx + dy * dy + 1)
    hollow = np.clip(.7 + (h - s.blur(h, .4)) * 1.1, .1, 1); save("rock", np.dstack([.5 - dx / l * .5, .5 - dy / l * .5, hollow * (.25 + .45 * c1 + .3 * c2)]))
tile()
crags = [crag(40, 30, 90, .3, 0), crag(40, 30, 90, -.22, .31), boulder()]
blob = b""
for i, (P, N, data) in enumerate(crags):
    save(f"crag-{i}", N * .5 + .5); save(f"crag-{i}-data", data)
    n = P.shape[0]; rows = np.round(np.linspace(0, n - 1, ROWS + 1)).astype(int); cols = np.round(np.linspace(0, n, COLS + 1)).astype(int) % n
    size = np.array([(40, 90, 40), (40, 90, 40), (2, 2, 2)][i], float)
    blob += np.round(P[np.ix_(rows, cols)] / size * 16000).astype("<i2").tobytes()
    if "look" in args:
        L = np.array([-.55, .42, .72]); L /= np.linalg.norm(L); front = np.roll(N, n // 4, 1)
        snow = step(.5, .68, front[..., 1] + .12 * (np.roll(data[..., 1], n // 4, 1) - .5)); d = np.roll(data, n // 4, 1)
        c = (.03 + .07 * d[..., 1:2] + .05 * d[..., 2:3]) * np.array([.92, 1, 1.1]) * (.25 + .75 * d[..., :1]); c = c * (1 - snow[..., None]) + .75 * snow[..., None]
        c = c * (np.maximum(0, front @ L)[..., None] * 3 + .55 * (front[..., 1:2] * .4 + .6)); save(f"look-{i}", np.maximum(c, 0) ** (1 / 2.2))
open(f"{out}/crags.bin", "wb").write(blob)
