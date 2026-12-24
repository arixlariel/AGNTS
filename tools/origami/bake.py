# Lights each kind of cluster once, in Cycles. Two lightmaps per kind: what the sky and the bouncing sun leave on it,
# and what its lamps do. The page adds the direct sun live, so what moves can still throw shadows on it.
#   node tools/origami/export.mjs <dir> && blender --background --python tools/origami/bake.py -- <dir> [samples] [size]
import json, os, sys, time, bpy, numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ASSETS, lights, material, mesh, scene_setup

args = sys.argv[sys.argv.index('--') + 1:]
src = args[0]
SAMPLES = int(args[1]) if len(args) > 1 else 512
SIZE = int(args[2]) if len(args) > 2 else 1024
FLOOR_SIZE = 512
look = json.load(open(os.path.join(src, 'look.json')))
FLOOR_SPAN = look['FLOOR_SPAN']

def target(name, size):
    img = bpy.data.images.new(name, size, size, alpha=True, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    return img

def aim(objects, img):
    for o in objects:
        for mat in o.data.materials:
            node = mat.node_tree.nodes.get('bake') or mat.node_tree.nodes.new('ShaderNodeTexImage')
            node.name, node.image = 'bake', img
            mat.node_tree.nodes.active = node

def bake(objects, size, passes, label):
    img = target(label, size)
    aim(objects, img)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
    t = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, margin=8, use_clear=True)
    print(f'  {label}: {time.time() - t:.0f} s', flush=True)
    a = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(size, size, 4)

def denoise(a, covered):
    """Takes the grain out of a lightmap: neighbours of the same chart and a similar tone are averaged."""
    out, weight = np.zeros_like(a), np.zeros(a.shape[:2] + (1,), np.float32)
    lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    for dy in range(-3, 4):
        for dx in range(-3, 4):
            b, l, c = (np.roll(v, (dy, dx), (0, 1)) for v in (a, lum, covered))
            w = (np.exp(-(dx * dx + dy * dy) / 8.0) * np.exp(-(((l - lum) / (0.06 + 0.22 * lum)) ** 2)) * c)[..., None]
            out += b * w
            weight += w
    return np.where(weight > 1e-6, out / np.maximum(weight, 1e-6), a)

def save(name, a, top):
    """Square root of radiance over `top`, eight bits, with a little dither against banding."""
    size = a.shape[0]
    v = np.sqrt(np.clip(a / top, 0, 1))
    v += (np.random.default_rng(3).random(v.shape[:2] + (1,)) - 0.5) / 255
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((size, size, 4), np.float32)
    rgba[..., :3] = np.clip(v, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(ASSETS, name + '.png')
    img.file_format = 'PNG'
    img.save()

manifest = {}
for variant in (0, 1, 2):
    print(f'clúster {variant}', flush=True)
    scene = scene_setup(SAMPLES)
    world, sun = lights(look, scene)
    folded = json.load(open(os.path.join(src, f'{variant}.json')))
    parts = folded['parts']
    mats, baked, kept_of, counts = {}, [], {}, {}
    for i, part in enumerate(parts):
        name = part['material']
        mats.setdefault(name, material(look, name))
        o, kept = mesh(f'{name}{i}', part['position'], part['normal'], part['uv'], mats[name])
        if name in look['BAKED']:
            baked.append(o)
            kept_of[name] = (o, kept)
            counts[name] = len(part['position']) // 3
    ground = material(look, 'ground')
    s, y = FLOOR_SPAN / 2, look['FLOOR']
    floor, _ = mesh('floor', [-s, y, -s, -s, y, s, s, y, s, -s, y, -s, s, y, s, s, y, -s], [0, 1, 0] * 6, [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], ground)

    # one shared atlas for everything that gets a lightmap
    bpy.ops.object.select_all(action='DESELECT')
    for o in baked:
        o.data.uv_layers.new(name='lm')
        o.data.uv_layers.active = o.data.uv_layers['lm']
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    # the floor keeps its own square
    floor.data.uv_layers.active = floor.data.uv_layers['uv']

    glow = [(m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'], look['LAMP'][n][3]) for n, m in mats.items() if n in look['LAMP']]
    for socket, _ in glow:
        socket.default_value = 0
    sun.hide_render = True
    direct = bake(baked, SIZE, {'DIRECT'}, 'sky direct')
    sun.hide_render = False
    bounce = bake(baked, SIZE, {'INDIRECT'}, 'sky and sun bounced')
    covered = (direct[..., 3] > 0.5).astype(np.float32)
    save(f'{variant}-sky', denoise(direct[..., :3] + bounce[..., :3], covered), look['RANGE']['sky'])

    sun.hide_render = True
    floor_sky = bake([floor], FLOOR_SIZE, {'DIRECT', 'INDIRECT'}, 'floor')
    open_sky = np.array(look['SKY'], np.float32)
    ao = denoise(np.clip(floor_sky[..., :3] / open_sky, 0, 1), np.ones((FLOOR_SIZE, FLOOR_SIZE), np.float32))
    save(f'{variant}-floor', np.repeat(ao.mean(axis=2, keepdims=True), 3, 2), 1.0)

    bg = world.node_tree.nodes['Background'].inputs['Strength']
    bg.default_value = 0
    for socket, strength in glow:
        socket.default_value = strength
    lamps = bake(baked, SIZE, {'DIRECT', 'INDIRECT'}, 'lamps')
    save(f'{variant}-lamps', denoise(lamps[..., :3], covered), look['RANGE']['lamps'])

    # where each corner of each triangle landed in the atlas, in the order the page builds them
    blob, order = [], []
    for name, (o, kept) in kept_of.items():
        uv = np.empty(len(o.data.loops) * 2, np.float32)
        o.data.uv_layers['lm'].data.foreach_get('uv', uv)
        full = np.zeros((counts[name], 2), np.float32)
        full[(kept[:, None] * 3 + np.arange(3)).ravel()] = uv.reshape(-1, 2)
        blob.append(np.round(np.clip(full, 0, 1) * 65535).astype('<u2'))
        order.append([name, counts[name]])
    np.concatenate(blob).tofile(os.path.join(ASSETS, f'{variant}-uv.bin'))
    manifest[str(variant)] = {'fingerprint': folded['fingerprint'], 'parts': order}

json.dump(manifest, open(os.path.join(ASSETS, 'bake.json'), 'w'))
