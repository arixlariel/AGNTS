# Takes the fireflies the lamps leave out of a lightmap, keeping its edges. room.py calls it on what it bakes;
# by hand: blender -b -P tools/ferrofluid/denoise.py -- front/ferrofluid/assets/l_floor.jpg
import sys

import bpy
import numpy as np


def clean(path):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = 'Non-Color'
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    a = px.reshape(h, w, 4)[..., :3].copy()

    def around(a, r):
        pad = np.pad(a, ((r, r), (r, r), (0, 0)), mode='edge')
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                yield dx, dy, pad[r + dy:r + dy + h, r + dx:r + dx + w]

    # a lone texel unlike its neighbours becomes what they are
    med = np.median(np.stack([n for _, _, n in around(a, 1)]), axis=0)
    a = np.where(np.abs(a - med) > 0.025, med, a)
    # then a blur that stops where the light really changes
    total, weight = np.zeros_like(a), np.zeros((h, w, 1), np.float32)
    for dx, dy, n in around(a, 4):
        k = np.exp(-(dx * dx + dy * dy) / 12.0 - (((n - a) ** 2).sum(axis=2, keepdims=True)) / (2 * 0.06 ** 2))
        total += n * k
        weight += k
    px.reshape(h, w, 4)[..., :3] = total / weight
    img.pixels.foreach_set(px)
    s = bpy.context.scene.render.image_settings
    s.file_format, s.color_mode, s.quality = 'JPEG', 'RGB', 92
    img.filepath_raw, img.file_format = path, 'JPEG'
    img.save(quality=92)
    bpy.data.images.remove(img)


if __name__ == '__main__' and '--' in sys.argv:
    for path in sys.argv[sys.argv.index('--') + 1:]:
        clean(path)
