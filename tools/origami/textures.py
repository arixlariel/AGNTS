# The grain of paper (periodic noise, so it tiles without a seam), and of concrete and oak (scanned, in source/).
#   blender --background --python tools/origami/textures.py
import os, bpy, numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../front/origami/assets')
N = 512
rng = np.random.default_rng(7)
fy, fx = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N, indexing='ij')

def noise(low, high, stretch=1.0):
    """Noise between two frequencies (cycles per tile), periodic."""
    f = np.hypot(fx, fy * stretch)
    keep = np.exp(-((f / high) ** 4)) * (1 - np.exp(-((f / max(low, 1e-3)) ** 4)))
    a = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * keep))
    return a / (a.std() + 1e-9)

def creases(n, width):
    """Short straight folds: a ridge with a soft fall on each side."""
    y, x = np.mgrid[0:N, 0:N].astype(float)
    h = np.zeros((N, N))
    for _ in range(n):
        cx, cy, a, l = rng.random() * N, rng.random() * N, rng.random() * np.pi, 30 + rng.random() * 130
        dx, dy = (x - cx + N / 2) % N - N / 2, (y - cy + N / 2) % N - N / 2
        along, across = dx * np.cos(a) + dy * np.sin(a), -dx * np.sin(a) + dy * np.cos(a)
        h += rng.choice([-1, 1]) * np.exp(-np.abs(across) / width) * np.clip(1 - (along / (l / 2)) ** 2, 0, 1)
    return h

def save(name, rgb, quality=88):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(rgb, 0, 1)[::-1]
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(OUT, name + '.jpg')
    img.file_format = 'JPEG'
    bpy.context.scene.render.image_settings.quality = quality
    img.save()

def normals(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(h)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5

grey = lambda v: np.dstack([v, v, v])

# paper: fibres and faint mottling, with folds left in it
fibre = noise(60, 200, 3.0) * 0.5 + noise(60, 200, 0.33) * 0.5
save('paper', grey(0.96 + 0.008 * noise(3, 14) + 0.008 * noise(30, 90) + 0.011 * fibre))
save('paper_n', normals(creases(14, 2.2) * 1.0 + creases(30, 1.2) * 0.45 + noise(6, 22) * 0.1 + fibre * 0.035, 0.6), 92)

# concrete and oak: scanned (see source/README.md), brought to the brightness the scene wants
def source(name):
    im = bpy.data.images.load(os.path.join(HERE, 'source', name + '.jpg'))
    im.colorspace_settings.name = 'Non-Color'
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()

save('concrete', source('concrete') * np.array([1.09, 1.12, 1.18], np.float32))
flat = source('concrete_n')[..., :2] * 2 - 1
flat *= 1.6
save('concrete_n', np.dstack([flat, np.sqrt(np.clip(1 - (flat ** 2).sum(2), 0.05, 1))]) * 0.5 + 0.5, 92)
save('wood', source('oak') * 1.5)
