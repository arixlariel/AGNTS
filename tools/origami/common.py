# What the bake and the reference render share: the look, the lights and meshes from plain numbers.
import json, os, bpy, numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '../../front/origami/assets')

def linear(hex_):
    c = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]

def scene_setup(samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == 'METAL'
        scene.cycles.device = 'GPU'
    except Exception as e:
        print('sin GPU:', e)
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 5
    return scene

def lights(look, scene):
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*look['SKY'], 1)
    bg.inputs['Strength'].default_value = 1
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = look['SUN']['strength']
    sun.color = linear(look['SUN']['color'])
    sun.angle = 0.06
    o = bpy.data.objects.new('sun', sun)
    scene.collection.objects.link(o)
    x, y, z = look['SUN']['from']
    from mathutils import Vector
    o.rotation_euler = Vector((x, -z, y)).normalized().to_track_quat('Z', 'Y').to_euler()
    return world, o

def texture(mat, node, name, data=False):
    t = mat.node_tree.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(os.path.join(ASSETS, name + '.jpg'), check_existing=True)
    if data:
        t.image.colorspace_settings.name = 'Non-Color'
    return t

GRAIN = {'paper': 'paper', 'paperShade': 'paper', 'slab': 'paper', 'concrete': 'concrete', 'concreteDark': 'concrete', 'wood': 'wood'}

def material(look, name, color=None):
    """A material by the name the page gives it."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    base = name.split(':')[0]
    rgb = linear(color or look['COLORS'].get(base, '#f2ead8'))
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = 0.92
    bsdf.inputs['Specular IOR Level'].default_value = 0.25
    if base in ('brass', 'copper'):
        bsdf.inputs['Metallic'].default_value = 1
        bsdf.inputs['Roughness'].default_value = 0.3
    if base in ('wax', 'thread'):
        bsdf.inputs['Roughness'].default_value = 0.3 if base == 'wax' else 0.6
    if base in look['LAMP']:
        r, g, b, strength = look['LAMP'][base]
        bsdf.inputs['Emission Color'].default_value = (r, g, b, 1)
        bsdf.inputs['Emission Strength'].default_value = strength
    grain = 'paper' if base == 'dye' else GRAIN.get(base)
    if grain:
        t = texture(mat, nodes, grain)
        mix = nodes.new('ShaderNodeMix')
        mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1
        mix.inputs['A'].default_value = (*rgb, 1)
        links.new(t.outputs['Color'], mix.inputs['B'])
        links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
        if grain != 'wood':
            n = texture(mat, nodes, grain + '_n', data=True)
            nm = nodes.new('ShaderNodeNormalMap')
            nm.uv_map = 'uv'
            nm.inputs['Strength'].default_value = 0.5
            links.new(n.outputs['Color'], nm.inputs['Color'])
            links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return mat

def mesh(name, position, normal, uv, mat, weld=True):
    """A mesh from triangle soup (y up), keeping the order of its corners. Returns it and which triangles it kept."""
    p = np.asarray(position, np.float64).reshape(-1, 3)
    p = np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)
    n = np.asarray(normal, np.float64).reshape(-1, 3)
    n = np.stack([n[:, 0], -n[:, 2], n[:, 1]], 1)
    if weld:
        verts, index = np.unique(np.round(p, 5), axis=0, return_inverse=True)
    else:
        verts, index = p, np.arange(len(p))
    faces = index.reshape(-1, 3)
    good = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    # the same three corners twice would be refused
    seen, kept = set(), []
    for i in np.flatnonzero(good):
        key = tuple(sorted(faces[i]))
        if key not in seen:
            seen.add(key)
            kept.append(i)
    kept = np.array(kept)
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces[kept].tolist())
    corner = (kept[:, None] * 3 + np.arange(3)).ravel()
    layer = me.uv_layers.new(name='uv')
    layer.data.foreach_set('uv', np.asarray(uv, np.float32).reshape(-1, 2)[corner].ravel())
    me.normals_split_custom_set(n[corner].tolist())
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o, kept
