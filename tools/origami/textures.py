# Paper, concrete and wood grain made from periodic noise, so they tile without a seam. No outside images.
#   blender --background --python tools/origami/textures.py
import os, bpy, numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../front/origami/assets')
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
    img = bpy.data.images.new(name, N, N, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((N, N, 4), np.float32)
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
save('paper_n', normals(creases(18, 3.0) * 1.0 + noise(8, 30) * 0.06 + fibre * 0.03, 0.32), 92)

# concrete: clouds, grit and air pockets
pores = np.clip((noise(40, 110) - 2.1) * 1.4, 0, 1)
save('concrete', grey(0.94 + 0.014 * noise(2, 9) + 0.012 * noise(12, 48) + 0.015 * noise(100, 250) - 0.28 * pores))
save('concrete_n', normals(noise(10, 60) * 0.05 + noise(80, 220) * 0.03 - pores * 1.6, 0.35), 92)

# wood: long grain
grain = noise(2, 80, 14.0)
save('wood', grey(0.88 + 0.07 * grain + 0.02 * noise(60, 200)))
