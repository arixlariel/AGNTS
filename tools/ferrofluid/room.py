# The room of Ferrofluid: a concrete workshop with one tall window, oak benches and scanned things on them.
# Builds it, bakes its light with Cycles and writes what the page needs to front/ferrofluid/assets.
#   python3 tools/ferrofluid/fetch.py
#   blender -b -P tools/ferrofluid/room.py                      bake everything (long)
#   blender -b -P tools/ferrofluid/room.py -- --draft           the same, rough and quick
#   blender -b -P tools/ferrofluid/room.py -- --ref shot.json out.png    a Cycles picture from the page's camera
# Coordinates are the page's: x to the right, y up, z towards the viewer. Metres.
import json, math, os, random, sys, time
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache')
OUT = os.path.join(HERE, '../../front/ferrofluid/assets')
TMP = os.path.join(CACHE, 'bake')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
DRAFT = '--draft' in ARGS
REF = ARGS[ARGS.index('--ref') + 1:] if '--ref' in ARGS else None

# ---- the plan --------------------------------------------------------------------------------------------------
X0, X1, Z0, Z1, H = -4.6, 5.4, -4.4, 4.6, 3.5
WIN = dict(z0=-3.0, z1=2.6, y0=0.35, y1=3.1, deep=0.34)
TOP, SLAB = 0.90, 0.055                       # height of a bench top and thickness of its oak
TABLE_W, TABLE_D = 2.5, 1.15
TABLES = [(0.0, 0.0), (0.0, -2.1), (0.0, 2.1), (2.95, 0.0), (2.95, -2.1), (2.95, 2.1)]
# six trays on a bench, the order they are filled in
TRAYS = [(0.0, 0.25), (0.0, -0.27), (-0.6, 0.25), (0.6, -0.27), (0.6, 0.25), (-0.6, -0.27)]
TRAY_R = 0.215
SUN = dict(dir=(-0.87, 0.40, -0.20), color=(1.0, 0.80, 0.58), strength=7.0)
SKY = dict(color=(0.66, 0.74, 0.90), strength=2.4)
# the two lamps that hang over the far corners, lit: warm bulbs, in watts
LAMPS = [(-1.4, Z0 + 1.1), (4.1, 3.2)]
BULB = dict(color=(1.0, 0.66, 0.38), watts=38.0, height=H - 1.24)
CAMERA_ENV = (0.0, 1.14, 0.0)

B = lambda p: Vector((p[0], -p[2], p[1]))     # page -> Blender


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'METAL'
    c = scene.cycles
    c.device = 'GPU'
    c.use_adaptive_sampling = False
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces = 10, 8, 4
    c.sample_clamp_indirect = 8.0
    c.use_denoising = False
    return scene


def lights(scene):
    world = bpy.data.worlds.new('sky')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*SKY['color'], 1)
    bg.inputs['Strength'].default_value = SKY['strength']
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy, sun.color, sun.angle = SUN['strength'], SUN['color'], math.radians(0.6)
    o = bpy.data.objects.new('sun', sun)
    scene.collection.objects.link(o)
    o.rotation_euler = B(SUN['dir']).normalized().to_track_quat('Z', 'Y').to_euler()
    for x, z in LAMPS:
        bulb = bpy.data.lights.new('bulb', 'POINT')
        bulb.energy, bulb.color, bulb.shadow_soft_size = BULB['watts'], BULB['color'], 0.045
        b = bpy.data.objects.new('bulb', bulb)
        scene.collection.objects.link(b)
        b.location = B((x, BULB['height'], z))
    # the sky reaches the room through one opening: a portal there takes most of the noise away
    portal = bpy.data.lights.new('portal', 'AREA')
    portal.shape = 'RECTANGLE'
    portal.size, portal.size_y = WIN['z1'] - WIN['z0'], WIN['y1'] - WIN['y0']
    portal.cycles.is_portal = True
    p = bpy.data.objects.new('portal', portal)
    scene.collection.objects.link(p)
    p.location = B((X0 - WIN['deep'] - 0.01, (WIN['y0'] + WIN['y1']) / 2, (WIN['z0'] + WIN['z1']) / 2))
    p.rotation_euler = B((1, 0, 0)).to_track_quat('-Z', 'Y').to_euler()
    return o


# ---- materials -------------------------------------------------------------------------------------------------
# What the page needs of each: a colour map, a map of normal (red, green) and roughness (blue), and two numbers.
MATS = {}


def image(path, data=False):
    i = bpy.data.images.load(path, check_existing=True)
    if data:
        i.colorspace_settings.name = 'Non-Color'
    return i


def material(name, color=(1, 1, 1), rough=0.6, metal=0.0, tex=None, rough_scale=1.0, rough_add=0.0, normal=1.0):
    """A material of the room, by hand: `tex` is a Poly Haven texture, tinted by `color`."""
    if name in MATS:
        return MATS[name]['mat']
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    N, L = mat.node_tree.nodes, mat.node_tree.links
    b = N['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    info = dict(mat=mat, color=list(color), rough=rough, metal=metal, d=None, n=None, r=None,
                rough_scale=rough_scale, rough_add=rough_add, normal=normal, alpha=False)
    if tex:
        uv = N.new('ShaderNodeUVMap')
        uv.uv_map = 'uv'

        def node(file, data):
            t = N.new('ShaderNodeTexImage')
            t.image = image(os.path.join(CACHE, tex, file), data)
            L.new(uv.outputs[0], t.inputs['Vector'])
            return t
        d, n, r = node('diff.jpg', False), node('nor.jpg', True), node('rough.jpg', True)
        mix = N.new('ShaderNodeMix')
        mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1
        mix.inputs['A'].default_value = (*color, 1)
        L.new(d.outputs['Color'], mix.inputs['B'])
        L.new(mix.outputs['Result'], b.inputs['Base Color'])
        mr = N.new('ShaderNodeMath')
        mr.operation = 'MULTIPLY_ADD'
        mr.inputs[1].default_value, mr.inputs[2].default_value = rough_scale, rough_add
        L.new(r.outputs['Color'], mr.inputs[0])
        L.new(mr.outputs[0], b.inputs['Roughness'])
        nm = N.new('ShaderNodeNormalMap')
        nm.uv_map = 'uv'
        nm.inputs['Strength'].default_value = normal
        L.new(n.outputs['Color'], nm.inputs['Color'])
        L.new(nm.outputs['Normal'], b.inputs['Normal'])
        info.update(d=d.image, n=n.image, r=(r.image, 0))
    MATS[name] = info
    return mat


def upstream(socket):
    """The image that feeds a socket, and the channel of it that is used."""
    channel, seen = 0, 0
    while socket.links and seen < 12:
        link = socket.links[0]
        node = link.from_node
        if node.type == 'SEPARATE_COLOR':
            channel = {'Red': 0, 'Green': 1, 'Blue': 2}.get(link.from_socket.name, 0)
        if node.type == 'TEX_IMAGE':
            return node.image, channel
        inputs = [i for i in node.inputs if i.links]
        if not inputs:
            break
        socket, seen = inputs[0], seen + 1
    return None, 0


def scanned(mat):
    """Reads the maps of a material that came with a model."""
    if mat.name in MATS:
        return
    b = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    d, _ = upstream(b.inputs['Base Color'])
    r, rc = upstream(b.inputs['Roughness'])
    m, mc = upstream(b.inputs['Metallic'])
    n, _ = upstream(b.inputs['Normal'])
    metal = b.inputs['Metallic'].default_value
    if m:
        a = np.array(m.pixels[:], np.float32).reshape(-1, 4)
        metal = float((a[::97, mc] > 0.5).mean())
        # the importer multiplies the map by the model's own factor, which is what says it is not metal at all
        node = b.inputs['Metallic'].links[0].from_node
        if node.type == 'MATH' and node.operation == 'MULTIPLY':
            metal *= next((i.default_value for i in node.inputs if not i.links), 1.0)
    MATS[mat.name] = dict(mat=mat, color=list(b.inputs['Base Color'].default_value)[:3], rough=b.inputs['Roughness'].default_value,
                          metal=1.0 if metal > 0.5 else 0.0, m=(m, mc) if m and metal > 0.5 else None, d=d, n=n, r=(r, rc) if r else None, rough_scale=1.0, rough_add=0.0,
                          normal=1.0, alpha=bool(b.inputs['Alpha'].links))
    if MATS[mat.name]['d']:
        MATS[mat.name]['color'] = [1, 1, 1]


# ---- shapes ----------------------------------------------------------------------------------------------------
def box_uv(point, normal, scale, turn=False):
    ax = max(range(3), key=lambda i: abs(normal[i]))
    u, v = [(point[2], point[1]), (point[0], point[2]), (point[0], point[1])][ax]
    if turn:
        u, v = v, u
    return (u / scale, v / scale)


class Quads:
    """Flat faces that get a rectangle each in a lightmap."""

    def __init__(self, name, width, height):
        self.name, self.width, self.height, self.faces = name, width, height, []

    def add(self, pts, mat, scale=2.4, turn=False, offset=(0, 0)):
        self.faces.append((pts, mat, scale, turn, offset))

    def build(self):
        sizes = []
        for pts, *_ in self.faces:
            a, b, c = Vector(pts[0]), Vector(pts[1]), Vector(pts[2])
            sizes.append(((b - a).length, (c - b).length))
        # as many texels to the metre as fit, packed shelf by shelf
        lo, hi, pad, best = 1.0, 4000.0, 3, None
        for _ in range(28):
            mid = (lo + hi) / 2
            order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
            x = y = row = 0
            places, ok = {}, True
            for i in order:
                w, h = max(4, int(sizes[i][0] * mid)) + pad * 2, max(4, int(sizes[i][1] * mid)) + pad * 2
                if w > self.width:
                    ok = False
                    break
                if x + w > self.width:
                    x, y, row = 0, y + row, 0
                places[i] = (x + pad, y + pad, w - pad * 2, h - pad * 2)
                x, row = x + w, max(row, h)
            if ok and y + row <= self.height:
                lo, best = mid, places
            else:
                hi = mid
        self.density, self.rects = lo, best
        me = bpy.data.meshes.new(self.name)
        verts, faces, uvs, lms, mats, names = [], [], [], [], [], []
        for i, (pts, mat, scale, turn, offset) in enumerate(self.faces):
            n0 = len(verts)
            verts += [B(p) for p in pts]
            faces.append(range(n0, n0 + 4))
            normal = (Vector(pts[1]) - Vector(pts[0])).cross(Vector(pts[2]) - Vector(pts[0])).normalized()
            uvs += [(box_uv(p, normal, scale, turn)[0] + offset[0], box_uv(p, normal, scale, turn)[1] + offset[1]) for p in pts]
            x, y, w, h = best[i]
            lms += [(x / self.width, y / self.height), ((x + w) / self.width, y / self.height),
                    ((x + w) / self.width, (y + h) / self.height), (x / self.width, (y + h) / self.height)]
            if mat not in names:
                names.append(mat)
            mats.append(names.index(mat))
        me.from_pydata(verts, [], [list(f) for f in faces])
        for n in names:
            me.materials.append(MATS[n]['mat'])
        me.polygons.foreach_set('material_index', np.array(mats, np.int32))
        for name, data in (('uv', uvs), ('lm', lms)):
            layer = me.uv_layers.new(name=name)
            layer.data.foreach_set('uv', np.array(data, np.float32).ravel())
        o = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(o)
        return o


def rect(q, origin, u, v, mat, **kw):
    """A rectangle from a corner and two edges; it faces edge1 x edge2."""
    o, u, v = Vector(origin), Vector(u), Vector(v)
    q.add([tuple(o), tuple(o + u), tuple(o + u + v), tuple(o + v)], mat, **kw)


def box(name, centre, size, mat, bevel=0.006, turn=0.0, scale=1.2, cell=0.22):
    """A solid box with soft edges, cut fine enough to hold its light in its corners."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(size[0], size[2], size[1]), verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', profile=0.7, clamp_overlap=True)
    for _ in range(5):
        long = [e for e in bm.edges if e.calc_length() > cell]
        if not long:
            break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(50))
    me.materials.append(MATS[mat]['mat'])
    uv = me.uv_layers.new(name='uv')
    for p in me.polygons:
        n = (p.normal.x, p.normal.z, -p.normal.y)
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = box_uv((co.x + centre[0], co.z + centre[1], -co.y + centre[2]), n, scale)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.location = B(centre)
    o.rotation_euler.z = turn
    return o


MODEL_CACHE = {}


def model(name, at, turn=0.0, scale=1.0, tris=6000, tag=''):
    """A scanned thing, standing on `at`."""
    if name not in MODEL_CACHE:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, name, name + '.gltf'))
        new = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in new if o.type == 'MESH']
        for o in meshes:
            m = o.matrix_world.copy()
            o.parent = None
            o.data = o.data.copy()
            o.data.transform(m)
            o.matrix_world = Matrix()
            for slot in o.material_slots:
                scanned(slot.material)
            if o.data.uv_layers:
                o.data.uv_layers[0].name = 'uv'
            while len(o.data.uv_layers) > 1:
                o.data.uv_layers.remove(o.data.uv_layers[1])
        others = [o.name for o in new if o.type != 'MESH']
        bpy.ops.object.select_all(action='DESELECT')
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        for e in others:
            bpy.data.objects.remove(bpy.data.objects[e])
        co = np.array([v.co[:] for v in o.data.vertices])
        lo, hi = co.min(0), co.max(0)
        o.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
        bpy.context.scene.collection.objects.unlink(o)
        MODEL_CACHE[name] = o.data
        bpy.data.objects.remove(o)
    me = MODEL_CACHE[name].copy()
    o = bpy.data.objects.new(f'{name}{tag}', me)
    bpy.context.scene.collection.objects.link(o)
    have = sum(len(p.vertices) - 2 for p in me.polygons)
    if have > tris:
        mod = o.modifiers.new('less', 'DECIMATE')
        mod.ratio = tris / have
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mod.name)
    o.scale = (scale,) * 3
    o.location = B(at)
    o.rotation_euler.z = turn
    return o


# ---- the architecture ------------------------------------------------------------------------------------------
def architecture():
    material('wall', (0.90, 0.88, 0.85), tex='concrete_wall_008', normal=1.0)
    material('ceiling', (0.80, 0.79, 0.77), tex='concrete_wall_008')
    material('floor', (0.80, 0.78, 0.76), tex='concrete_floor_worn_001', rough_scale=0.55, rough_add=0.04, normal=0.6)
    material('oak', (0.92, 0.86, 0.80), tex='oak_veneer_01', rough_scale=0.75, rough_add=0.08, normal=0.7)
    material('outside', (0.55, 0.52, 0.48), tex='concrete_wall_008')
    material('ground', (0.20, 0.18, 0.15), rough=0.9)
    material('frame', (0.028, 0.024, 0.020), rough=0.38, metal=1.0)
    material('steel', (0.020, 0.021, 0.023), rough=0.42)
    material('niche', (0.012, 0.011, 0.010), rough=0.8)

    floor = Quads('floor', 2048, 1856)
    rect(floor, (X0, 0, Z1), (X1 - X0, 0, 0), (0, 0, Z0 - Z1), 'floor', scale=3.0)

    q = Quads('shell', 2048, 2048)
    W = X1 - X0
    D = Z1 - Z0
    # back wall in two pours, front wall, right wall, ceiling
    rect(q, (X0, 0, Z0), (W, 0, 0), (0, H, 0), 'wall')
    rect(q, (X1, 0, Z1), (-W, 0, 0), (0, H, 0), 'wall', offset=(0.31, 0.11))
    rect(q, (X1, 0, Z0), (0, 0, D), (0, H, 0), 'wall', offset=(0.57, 0.43))
    rect(q, (X0, H, Z0), (W, 0, 0), (0, 0, D), 'ceiling', offset=(0.2, 0.7))
    # the window wall, around its opening, and the reveal of the opening
    w0, w1, y0, y1, deep = WIN['z0'], WIN['z1'], WIN['y0'], WIN['y1'], WIN['deep']
    rect(q, (X0, 0, Z1), (0, 0, w1 - Z1), (0, H, 0), 'wall', offset=(0.73, 0.2))
    rect(q, (X0, 0, w0), (0, 0, Z0 - w0), (0, H, 0), 'wall', offset=(0.13, 0.55))
    rect(q, (X0, 0, w1), (0, 0, w0 - w1), (0, y0, 0), 'wall')
    rect(q, (X0, y1, w1), (0, 0, w0 - w1), (0, H - y1, 0), 'wall')
    out = X0 - deep
    rect(q, (out, y0, w0), (0, 0, w1 - w0), (deep, 0, 0), 'wall')       # sill, facing up
    rect(q, (X0, y1, w0), (0, 0, w1 - w0), (-deep, 0, 0), 'wall')       # lintel, facing down
    rect(q, (out, y0, w0), (deep, 0, 0), (0, y1 - y0, 0), 'wall')       # jambs
    rect(q, (X0, y0, w1), (-deep, 0, 0), (0, y1 - y0, 0), 'wall')
    # two dropped beams under the ceiling
    for bz in (-1.35, 1.55):
        t, h = 0.26, 0.30
        rect(q, (X0, H - h, bz + t / 2), (W, 0, 0), (0, h, 0), 'ceiling')
        rect(q, (X1, H - h, bz - t / 2), (-W, 0, 0), (0, h, 0), 'ceiling')
        rect(q, (X0, H - h, bz - t / 2), (W, 0, 0), (0, 0, t), 'ceiling')
    # a doorway into the dark on the right wall
    rect(q, (X1 - 0.004, 0, 2.3), (0, 0, 1.05), (0, 2.35, 0), 'niche')
    objects = [floor, q]
    built = [o.build() for o in objects]

    parts = []
    # mullions and transom of the window
    zs = np.linspace(w0, w1, 6)
    for i, z in enumerate(zs):
        parts.append(box(f'mullion{i}', (X0 - deep + 0.05, (y0 + y1) / 2, z), (0.07, y1 - y0, 0.055), 'frame', bevel=0.004))
    for i, y in enumerate((y0 + 0.028, 2.38, y1 - 0.028)):
        parts.append(box(f'transom{i}', (X0 - deep + 0.05, y, (w0 + w1) / 2), (0.075, 0.056, w1 - w0), 'frame', bevel=0.004))
    for i, (z, hh) in enumerate(((2.3, 1.19), (3.35, 1.19))):
        parts.append(box(f'jamb{i}', (X1 - 0.03, hh, z), (0.06, 2.38, 0.06), 'frame'))
    parts.append(box('doorhead', (X1 - 0.03, 2.38, 2.825), (0.06, 0.06, 1.11), 'frame'))

    # outside: the yard and its wall, seen through the glass
    outside = []
    g = box('yard', (X0 - 6.4, -0.45, 0), (12, 0.1, 22), 'ground', bevel=0, scale=2.4, cell=1.5)
    g2 = box('yardwall', (X0 - 4.6, 0.75, 0), (0.3, 2.4, 18), 'outside', bevel=0.01, scale=2.4, cell=0.6)
    outside += [g, g2]
    for i, (z, s) in enumerate(((-3.6, 1.3), (-1.0, 0.9), (1.9, 1.5), (3.4, 1.0))):
        outside.append(model('potted_plant_01', (X0 - 1.5 - (i % 2) * 0.7, -0.4, z), turn=i * 1.7, scale=s, tris=9000, tag=f'.out{i}'))
    return built, parts, outside


def room_things():
    """What stands against the walls."""
    out = []
    add = out.append
    z = Z0 + 0.30
    for i, x in enumerate((-2.7, -1.5, 2.4)):
        add(model('steel_frame_shelves_01', (x, 0, z), scale=0.1, tris=4400, tag=f'.{i}'))
    levels = [0.215, 0.665, 1.12, 1.575, 2.03]
    rnd = random.Random(11)
    things = [('book_encyclopedia_set_01', 1.0, 3200), ('cardboard_box_01', 1.0, 900), ('brass_pot_01', 1.0, 1400),
              ('ceramic_vase_03', 1.0, 900), ('metal_toolbox', 1.0, 2000), ('potted_plant_04', 1.35, 1800),
              ('wooden_crate_02', 0.55, 1000), ('binder_notebook', 1.0, 700)]
    k = 0
    for i, x in enumerate((-2.7, -1.5, 2.4)):
        for li, y in enumerate(levels[:4]):
            picks = rnd.sample(range(len(things)), 2)
            for side, t in zip((-0.24, 0.24), picks):
                if rnd.random() < 0.22:
                    continue
                name, s, tris = things[t]
                if name == 'book_encyclopedia_set_01' and side > 0:
                    continue
                turn = math.pi / 2 if name == 'wooden_crate_02' else rnd.uniform(-0.25, 0.25)
                add(model(name, (x + (0 if name == 'book_encyclopedia_set_01' else side), y, z + rnd.uniform(-0.05, 0.08)), turn=turn, scale=s, tris=tris, tag=f'.s{k}'))
                k += 1
    add(model('drawer_cabinet', (X1 - 0.29, 0, -1.9), turn=-math.pi / 2, tris=5000))
    add(model('drawer_cabinet', (X1 - 0.29, 0, -0.66), turn=-math.pi / 2, tris=5000, tag='.2'))
    add(model('metal_toolbox', (X1 - 0.3, 1.89, -1.9), turn=-1.4, tris=2500, tag='.top'))
    add(model('wooden_crate_02', (X1 - 0.45, 0, 0.75), turn=0.12, tris=2500, tag='.floor'))
    add(model('wooden_crate_02', (X1 - 0.48, 0.46, 0.72), turn=-0.2, scale=0.8, tris=2000, tag='.floor2'))
    add(model('cardboard_box_01', (3.9, 0, Z0 + 0.45), turn=0.3, tris=1500, tag='.floor'))
    add(model('cardboard_box_01', (4.33, 0, Z0 + 0.52), turn=1.4, scale=1.15, tris=1500, tag='.floor2'))
    add(model('potted_plant_01', (-3.95, 0, Z0 + 0.6), turn=0.6, scale=1.25, tris=22000, tag='.in'))
    add(model('potted_plant_01', (X1 - 0.55, 0, Z0 + 0.6), turn=2.6, scale=1.05, tris=14000, tag='.in2'))
    add(model('potted_plant_01', (-3.9, 0, 3.7), turn=4.0, scale=0.9, tris=10000, tag='.in3'))
    add(model('hanging_industrial_lamp', (LAMPS[0][0], H - 1.33, LAMPS[0][1]), tris=4000))
    add(model('hanging_industrial_lamp', (LAMPS[1][0], H - 1.33, LAMPS[1][1]), tris=4000, tag='.2'))
    add(model('metal_stool_01', (-3.4, 0, -2.6), turn=1.0, tris=3000, tag='.wall'))
    return out


def table(k):
    """One bench with its things. Returns (lightmapped top, the rest)."""
    cx, cz = TABLES[k]
    rnd = random.Random(100 + k)
    q = Quads(f'top{k}', 1024, 640)
    hw, hd, c = TABLE_W / 2, TABLE_D / 2, 0.006
    y, b = TOP, TOP - SLAB
    off = (rnd.random(), rnd.random())
    kw = dict(scale=1.25, offset=off)
    ix, iz = hw - c, hd - c
    # the top, its four soft edges, its four sides and the underside
    q.add([(cx - ix, y, cz + iz), (cx + ix, y, cz + iz), (cx + ix, y, cz - iz), (cx - ix, y, cz - iz)], 'oak', **kw)
    ring_in = [(-ix, iz), (ix, iz), (ix, -iz), (-ix, -iz)]
    ring_out = [(-hw, hd), (hw, hd), (hw, -hd), (-hw, -hd)]
    for i in range(4):
        j = (i + 1) % 4
        a, bb, co, do = ring_in[i], ring_in[j], ring_out[j], ring_out[i]
        q.add([(cx + do[0], y - c, cz + do[1]), (cx + co[0], y - c, cz + co[1]), (cx + bb[0], y, cz + bb[1]), (cx + a[0], y, cz + a[1])], 'oak', **kw)
        q.add([(cx + do[0], b, cz + do[1]), (cx + co[0], b, cz + co[1]), (cx + co[0], y - c, cz + co[1]), (cx + do[0], y - c, cz + do[1])], 'oak', **kw)
    q.add([(cx - hw, b, cz - hd), (cx + hw, b, cz - hd), (cx + hw, b, cz + hd), (cx - hw, b, cz + hd)], 'oak', **kw)
    top = q.build()

    parts = []
    add = parts.append
    lx, lz = hw - 0.13, hd - 0.11
    for i, (sx, sz) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        add(box(f'leg{k}{i}', (cx + sx * lx, b / 2 + 0.004, cz + sz * lz), (0.055, b - 0.008, 0.055), 'steel'))
        add(box(f'foot{k}{i}', (cx + sx * lx, 0.008, cz + sz * lz), (0.075, 0.016, 0.075), 'steel', bevel=0.003))
    for i, sz in enumerate((-1, 1)):
        add(box(f'apron{k}{i}', (cx, b - 0.04, cz + sz * lz), (lx * 2, 0.08, 0.028), 'steel', bevel=0.003))
    for i, sx in enumerate((-1, 1)):
        add(box(f'side{k}{i}', (cx + sx * lx, b - 0.04, cz), (0.028, 0.08, lz * 2), 'steel', bevel=0.003))
        add(box(f'low{k}{i}', (cx + sx * lx, 0.17, cz), (0.03, 0.03, lz * 2), 'steel', bevel=0.003))
    add(box(f'shelf{k}', (cx, 0.20, cz), (lx * 2 - 0.02, 0.028, lz * 1.25), 'oak', bevel=0.005, scale=1.25))
    # under the bench
    below = [('wooden_crate_02', 0.62, 1600), ('cardboard_box_01', 1.0, 900), ('metal_toolbox', 1.0, 1800)]
    for i, x in enumerate(rnd.sample((-0.72, -0.05, 0.66), 2)):
        name, s, tris = below[(k + i) % len(below)]
        add(model(name, (cx + x, 0.214, cz), turn=(math.pi / 2 if name == 'wooden_crate_02' else 0) + rnd.uniform(-0.2, 0.2), scale=s, tris=tris, tag=f'.t{k}{i}'))
    # on the bench: what there is room for at both ends
    end = -1 if k % 2 == 0 else 1
    add(model('desk_lamp_arm_01', (cx + end * 1.08, TOP + 0.045, cz - 0.30), turn=(-2.3 if end > 0 else 2.3), scale=0.78, tris=5200, tag=f'.t{k}'))
    add(model('binder_notebook', (cx - end * 1.02, TOP, cz + 0.27), turn=end * 1.45 + rnd.uniform(-0.2, 0.2), scale=0.62, tris=1200, tag=f'.t{k}'))
    add(model('potted_plant_04', (cx - end * 1.10, TOP, cz - 0.36), turn=rnd.uniform(0, 6), scale=1.05, tris=2200, tag=f'.t{k}'))
    if k % 3 != 2:
        add(model('ceramic_vase_03', (cx - end * 0.96, TOP, cz - 0.42), turn=rnd.uniform(0, 6), scale=0.55, tris=700, tag=f'.t{k}'))
    if k % 2 == 0:
        add(model('brass_pot_01', (cx + end * 1.07, TOP, cz + 0.28), turn=rnd.uniform(0, 6), scale=0.55, tris=1200, tag=f'.t{k}'))
    # pencils, and a few magnets lying about
    material('pencil', (0.55, 0.30, 0.04), rough=0.35)
    material('lead', (0.015, 0.015, 0.016), rough=0.3, metal=1.0)
    material('paper', (0.62, 0.60, 0.55), rough=0.85)
    for i in range(3):
        add(box(f'pencil{k}{i}', (cx - end * (1.02 - i * 0.022) + rnd.uniform(-0.01, 0.01), TOP + 0.0045, cz + 0.02 + rnd.uniform(-0.03, 0.05)),
                (0.008, 0.008, 0.17), 'pencil', bevel=0.002, turn=rnd.uniform(-0.35, 0.35)))
    for i in range(4):
        add(box(f'magnet{k}{i}', (cx + end * (0.99 + rnd.uniform(-0.04, 0.12)), TOP + 0.011, cz + 0.02 + rnd.uniform(-0.1, 0.12)),
                (0.022, 0.022, 0.022), 'lead', bevel=0.004, turn=rnd.uniform(0, 1.5)))
    for i in range(3):
        add(box(f'sheet{k}{i}', (cx - end * 0.98 + rnd.uniform(-0.03, 0.03), TOP + 0.0006 * (i + 1), cz - 0.12 + rnd.uniform(-0.02, 0.02)),
                (0.15, 0.0005, 0.21), 'paper', bevel=0, turn=rnd.uniform(-0.3, 0.3)))
    # a stool or two, drawn back from the bench
    for i, (sx, sz, t) in enumerate(((-0.55, 0.78, 0.4), (0.7, -0.82, 2.0))[: 2 if k in (0, 3) else 1]):
        add(model('metal_stool_01', (cx + sx + rnd.uniform(-0.1, 0.1), 0, cz + sz), turn=t + rnd.random(), scale=0.82, tris=3000, tag=f'.t{k}{i}'))
    return top, parts


# ---- baking ----------------------------------------------------------------------------------------------------
def select(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def bake_passes(scene, sun, samples, **kw):
    """The light that lands on a surface, but for the sun straight from the window: the page draws that itself."""
    yield_ = []
    for kind, sun_on, n in (('INDIRECT', True, samples), ('DIRECT', False, max(64, samples // 3))):
        sun.hide_render = not sun_on
        scene.cycles.samples = n
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={kind}, **kw)
        yield_.append(kind)
        yield kind
    sun.hide_render = False


def bake_image(scene, sun, o, width, height, samples):
    """Bakes into the layer "lm" of one object; returns (height, width, 3) linear."""
    total = None
    img = bpy.data.images.new(o.name + '.lm', width, height, float_buffer=True, alpha=True)
    nodes = []
    for slot in o.material_slots:
        nt = slot.material.node_tree
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = img
        nt.nodes.active = t
        nodes.append((nt, t))
    o.data.uv_layers.active = o.data.uv_layers['lm']
    select([o])
    for _ in bake_passes(scene, sun, samples, margin=4, margin_type='EXTEND', use_clear=True):
        a = np.empty(width * height * 4, np.float32)
        img.pixels.foreach_get(a)
        a = a.reshape(height, width, 4)[..., :3].copy()
        total = a if total is None else total + a
    for nt, t in nodes:
        nt.nodes.remove(t)
    bpy.data.images.remove(img)
    return total


def bake_vertices(scene, sun, objects, samples):
    """Bakes what lands on every vertex of these objects into their attribute "vl"."""
    for o in objects:
        me = o.data
        a = me.color_attributes.get('vl') or me.color_attributes.new('vl', 'FLOAT_COLOR', 'POINT')
        me.color_attributes.active_color = a
    select(objects)
    totals = {}
    for _ in bake_passes(scene, sun, samples, target='VERTEX_COLORS'):
        for o in objects:
            a = np.empty(len(o.data.vertices) * 4, np.float32)
            o.data.color_attributes['vl'].data.foreach_get('color', a)
            totals[o.name] = totals.get(o.name, 0) + a.reshape(-1, 4)[:, :3].copy()
    return totals


def blur_rects(a, rects, sigma):
    """Takes the grain out of a lightmap, face by face, without letting one bleed into another."""
    r = max(1, int(sigma * 2.5))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    out = a.copy()
    for x, y, w, h in rects.values():
        part = a[y:y + h, x:x + w]
        # outliers first: a lone bright texel is noise
        pad = np.pad(part, ((1, 1), (1, 1), (0, 0)), mode='edge')
        stack = np.stack([pad[i:i + h, j:j + w] for i in range(3) for j in range(3)])
        med = np.median(stack, axis=0)
        part = np.where(np.abs(part - med) > 0.35 * med + 0.02, med, part)
        for axis in (0, 1):
            padded = np.pad(part, [(r, r) if ax == axis else (0, 0) for ax in range(3)], mode='edge')
            part = sum(k[i] * np.take(padded, range(i, i + part.shape[axis]), axis=axis) for i in range(len(k)))
        x0, y0, x1, y1 = max(0, x - 3), max(0, y - 3), min(a.shape[1], x + w + 3), min(a.shape[0], y + h + 3)
        out[y0:y1, x0:x1] = np.pad(part, ((y - y0, y1 - y - h), (x - x0, x1 - x - w), (0, 0)), mode='edge')
    return out


# ---- the last of the grain -------------------------------------------------------------------------------------
def denoise(path):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import denoise as d
    d.clean(path)


# ---- writing ---------------------------------------------------------------------------------------------------
def save_pixels(path, a, quality=92):
    """a: (h, w, 3) in 0..1, first row at the bottom, as Blender keeps it."""
    h, w = a.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=True)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :a.shape[2]] = np.clip(a, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    s = bpy.context.scene.render.image_settings
    png = path.endswith('.png')
    s.file_format = 'PNG' if png else 'JPEG'
    s.color_mode = 'RGBA' if png else 'RGB'
    s.quality = quality
    img.filepath_raw = path
    img.file_format = s.file_format
    img.save(quality=quality)
    bpy.data.images.remove(img)
    size = os.path.getsize(path)
    if size > 990_000 and not png:
        return save_pixels(path, a, quality - 6)


def save_hdr(path, a, quality=92):
    """Light as a picture: the cube root of the value over the largest one. Returns that largest one."""
    top = float(max(np.percentile(a.max(axis=2), 99.9), 0.05))
    save_pixels(path, np.cbrt(np.clip(a / top, 0, 1)), quality)
    return top


def pixels(img, size):
    c = img.copy()
    if max(c.size) > size:
        k = size / max(c.size)
        c.scale(max(1, int(c.size[0] * k)), max(1, int(c.size[1] * k)))
    w, h = c.size
    a = np.empty(w * h * 4, np.float32)
    c.pixels.foreach_get(a)
    bpy.data.images.remove(c)
    return a.reshape(h, w, 4)


def resample(a, w, h):
    yi = (np.arange(h) * a.shape[0] / h).astype(int)
    xi = (np.arange(w) * a.shape[1] / w).astype(int)
    return a[yi][:, xi]


def save_materials():
    out = {}
    big = {'wall': 1024, 'floor': 1024, 'oak': 1024}
    for name, m in MATS.items():
        size = big.get(name, 1024 if name.startswith(('drawer', 'steel_frame', 'wooden_crate', 'metal_')) else 512)
        e = dict(color=[round(v, 4) for v in m['color']], rough=round(m['rough'], 3), metal=m['metal'])
        safe = name.replace(' ', '_').replace('.', '_')
        if m['d']:
            d = pixels(m['d'], size)
            if m['alpha']:
                e['d'], e['alpha'] = f'm_{safe}_d.png', True
                save_pixels(os.path.join(OUT, e['d']), d[..., :4])
            else:
                e['d'] = f'm_{safe}_d.jpg'
                save_pixels(os.path.join(OUT, e['d']), d[..., :3], 88)
        if m['n'] or m['r']:
            r = pixels(m['r'][0], min(size, 512 if name != 'floor' else 1024)) if m['r'] else None
            n = pixels(m['n'], min(size, 1024 if name in big else 512)) if m['n'] else None
            h, w = (n if n is not None else r).shape[:2]
            nr = np.zeros((h, w, 3), np.float32)
            nr[..., 0:2] = (n[..., 0:2] - 0.5) * m['normal'] + 0.5 if n is not None else 0.5
            nr[..., 2] = resample(r, w, h)[..., m['r'][1]] * m['rough_scale'] + m['rough_add'] if r is not None else m['rough']
            e['n'] = f'm_{safe}_n.jpg'
            save_pixels(os.path.join(OUT, e['n']), nr, 90)
        if m.get('m'):
            # a model can be metal in places only: wooden boards on a steel frame
            a = pixels(m['m'][0], min(size, 1024))[..., m['m'][1]]
            e['m'] = f'm_{safe}_m.jpg'
            save_pixels(os.path.join(OUT, e['m']), np.repeat(a[..., None], 3, axis=2), 90)
        out[name] = e
    return out


class Bin:
    """The numbers of the meshes, in chunks small enough to keep in git."""

    def __init__(self):
        self.data = bytearray()

    def add(self, a):
        while len(self.data) % 4:
            self.data.append(0)
        at = len(self.data)
        self.data += a.tobytes()
        return [at, len(a)]

    def save(self):
        n, step = 0, 900_000
        for i in range(0, len(self.data), step):
            with open(os.path.join(OUT, f'geo-{n}.bin'), 'wb') as f:
                f.write(self.data[i:i + step])
            n += 1
        return n


def mesh_arrays(o, vl=None):
    """Triangles of an object in page coordinates, grouped by material."""
    me = o.data
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    loops = np.empty(n * 3, np.int32)
    me.loop_triangles.foreach_get('loops', loops)
    mats = np.empty(n, np.int32)
    me.loop_triangles.foreach_get('material_index', mats)
    lv = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', lv)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    normals = np.empty(len(me.corner_normals) * 3, np.float32)
    me.corner_normals.foreach_get('vector', normals)
    normals = normals.reshape(-1, 3)
    m = np.array(o.matrix_basis, np.float32)
    world = co @ m[:3, :3].T + m[:3, 3]
    rot = np.array(o.matrix_basis.to_3x3().inverted_safe().transposed(), np.float32)
    wn = normals @ rot.T
    wn /= np.maximum(np.linalg.norm(wn, axis=1, keepdims=True), 1e-9)
    swap = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], axis=1)
    vi = lv[loops]
    out = dict(p=swap(world[vi]), n=swap(wn[loops]))
    for name, layer in (('uv', 'uv'), ('lm', 'lm')):
        l = me.uv_layers.get(layer)
        if l:
            a = np.empty(len(me.loops) * 2, np.float32)
            l.data.foreach_get('uv', a)
            out[name] = a.reshape(-1, 2)[loops]
    if vl is not None:
        out['vl'] = vl[vi]
    names = [s.material.name for s in o.material_slots]
    return {names[i]: {k: v[np.repeat(mats == i, 3)] for k, v in out.items()} for i in range(len(names)) if (mats == i).any()}


def write_meshes(bin_, meshes):
    """meshes: list of (group, material, dict of arrays). Welds equal corners and writes them."""
    out = []
    for group, mat, a in meshes:
        cols = [a['p'], a['n']]
        uv = a.get('uv')
        cols.append(uv if uv is not None else np.zeros((len(a['p']), 2), np.float32))
        second = a['lm'] if 'lm' in a else a.get('vl')
        cols.append(second)
        key = np.concatenate([np.round(c * s).astype(np.int64) for c, s in zip(cols, (2000, 60, 4000, 2000))], axis=1)
        _, first, index = np.unique(key, axis=0, return_index=True, return_inverse=True)
        e = dict(group=group, mat=mat, count=int(len(first)))
        e['p'] = bin_.add(a['p'][first].astype(np.float32).ravel())
        nn = np.zeros((len(first), 4), np.int8)
        nn[:, :3] = np.round(a['n'][first] * 127)
        e['n'] = bin_.add(nn.ravel())
        e['uv'] = bin_.add(cols[2][first].astype(np.float32).ravel())
        if 'lm' in a:
            e['lm'] = bin_.add(np.round(np.clip(a['lm'][first], 0, 1) * 65535).astype(np.uint16).ravel())
        else:
            v = np.ones((len(first), 4), np.float16)
            v[:, :3] = a['vl'][first]
            e['vl'] = bin_.add(v.ravel())
        e['i'] = bin_.add(index.astype(np.uint32).ravel())
        out.append(e)
    return out


def merged(pairs):
    """Joins the meshes that share a group and a material."""
    bag = {}
    for group, o, vl in pairs:
        for mat, arrays in mesh_arrays(o, vl).items():
            if vl is not None:
                arrays.pop('lm', None)
            bag.setdefault((group, mat), []).append(arrays)
    return [(g, m, {k: np.concatenate([x[k] for x in l]) for k in l[0]}) for (g, m), l in bag.items()]


def agx_lut(n=33):
    """Blender's own AgX, as a table: the page develops its picture with the same curve as the reference."""
    scene = bpy.context.scene
    grid = 2.0 ** (np.linspace(0, 1, n) * 16 - 10)
    a = np.ones((n, n * n, 4), np.float32)
    for b in range(n):
        a[:, b * n:(b + 1) * n, 0] = grid[None, :]
        a[:, b * n:(b + 1) * n, 1] = grid[:, None]
        a[:, b * n:(b + 1) * n, 2] = grid[b]
    img = bpy.data.images.new('lut', n * n, n, float_buffer=True, alpha=True)
    img.pixels.foreach_set(a.ravel())
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'None'
    s = scene.render.image_settings
    s.file_format, s.color_mode, s.color_depth = 'PNG', 'RGB', '8'
    img.save_render(os.path.join(OUT, 'lut.png'), scene=scene)
    bpy.data.images.remove(img)


def panorama(scene, sun, width=1024):
    """What a mirror on the middle bench would see."""
    cam = bpy.data.cameras.new('pano')
    cam.type = 'PANO'
    cam.panorama_type = 'EQUIRECTANGULAR'
    o = bpy.data.objects.new('pano', cam)
    scene.collection.objects.link(o)
    o.location = B(CAMERA_ENV)
    o.rotation_euler = (math.pi / 2, 0, 0)
    scene.camera = o
    scene.render.resolution_x, scene.render.resolution_y = width, width // 2
    scene.cycles.samples = 24 if DRAFT else 256
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'Raw'
    path = os.path.join(TMP, 'env.exr')
    s = scene.render.image_settings
    s.file_format, s.color_mode, s.color_depth = 'OPEN_EXR', 'RGB', '16'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    scene.cycles.use_denoising = False
    img = bpy.data.images.load(path)
    a = np.empty(width * (width // 2) * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    bpy.data.objects.remove(o)
    return a.reshape(width // 2, width, 4)[..., :3]


def main():
    t0 = time.time()
    log = lambda *a: print('ROOM', f'{time.time() - t0:6.0f}s', *a, flush=True)
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(TMP, exist_ok=True)
    scene = reset()
    sun = lights(scene)
    built, parts, outside = architecture()
    floor, shell = built
    things = room_things()
    tables = [table(k) for k in range(len(TABLES))]
    log('built')

    if REF is not None:
        return reference(scene, *REF)

    everything = [o for t in tables for o in [t[0], *t[1]]]

    def show(k=None):
        for i, (top, rest) in enumerate(tables):
            for o in [top, *rest]:
                o.hide_render = i != k
    # metals keep no diffuse light: take the metal out of them while the light is measured
    for m in MATS.values():
        b = m['mat'].node_tree.nodes['Principled BSDF']
        for l in list(b.inputs['Metallic'].links):
            m['mat'].node_tree.links.remove(l)
        b.inputs['Metallic'].default_value = 0

    S = 48 if DRAFT else 420
    maps, rects = {}, {}
    show(None)
    for o, q in ((floor, (2048, 1856)), (shell, (2048, 2048))):
        maps[o.name] = bake_image(scene, sun, o, *q, S)
        log('baked', o.name)
    solid = [*parts, *outside, *things]
    vl = bake_vertices(scene, sun, solid, 32 if DRAFT else 640)
    log('baked room vertices', len(solid))

    # the floor under each bench: what the bench takes away, as a ratio over the bare floor
    material('patch', (0.5, 0.5, 0.5), rough=1.0)
    shade = {}
    for k, (top, rest) in enumerate(tables):
        cx, cz = TABLES[k]
        q = Quads(f'patch{k}', 256, 160)
        q.add([(cx - 1.9, 0.0015, cz + 1.2), (cx + 1.9, 0.0015, cz + 1.2), (cx + 1.9, 0.0015, cz - 1.2), (cx - 1.9, 0.0015, cz - 1.2)], 'patch')
        patch = q.build()
        r = q.rects[0]
        got = []
        for on in (None, k):
            show(on)
            got.append(bake_image(scene, sun, patch, 256, 160, 48 if DRAFT else 500))
        x, y, w, h = r
        a, b = (blur_rects(g, q.rects, 2.0)[y:y + h, x:x + w] for g in got)
        ratio = np.clip((b.sum(axis=2) + 1e-4) / (a.sum(axis=2) + 1e-4), 0, 1)
        # fade to nothing at the rim, so no edge of the patch can show
        yy, xx = np.mgrid[0:h, 0:w]
        edge = np.clip(np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)) / 18, 0, 1)
        shade[k] = 1 - (1 - ratio) * edge
        bpy.data.objects.remove(patch)
        log('floor shade', k)
    atlas = np.concatenate([np.repeat(shade[k][..., None], 3, axis=2) for k in shade], axis=1)
    save_pixels(os.path.join(OUT, 'l_shade.jpg'), atlas, 92)

    tops = []
    for k, (top, rest) in enumerate(tables):
        show(k)
        maps[top.name] = bake_image(scene, sun, top, 1024, 640, S)
        vl.update(bake_vertices(scene, sun, rest, 32 if DRAFT else 640))
        log('baked table', k)

    show(None)
    for o in everything:
        o.hide_render = o not in [tables[0][0], *tables[0][1]]
    env = panorama(scene, sun)
    log('panorama')

    # ---- write
    for f in os.listdir(OUT):
        if f != 'l_shade.jpg':
            os.remove(os.path.join(OUT, f))
    light = {}
    for name, a in maps.items():
        o = bpy.data.objects[name]
        a = blur_rects(a, rects_of(o, a.shape[1], a.shape[0]), 1.3)
        light[name] = dict(f=f'l_{name}.jpg', x=save_hdr(os.path.join(OUT, f'l_{name}.jpg'), a))
    env_top = save_hdr(os.path.join(OUT, 'env.jpg'), env, 94)
    for name in light:
        if name.startswith(('floor', 'shell', 'top')):
            denoise(os.path.join(OUT, light[name]['f']))
    agx_lut()
    materials = save_materials()
    bin_ = Bin()
    pairs = [('floor', floor, None), ('shell', shell, None)]
    pairs += [('room', o, vl[o.name]) for o in [*parts, *things]]
    pairs += [('out', o, vl[o.name]) for o in outside]
    for k, (top, rest) in enumerate(tables):
        pairs += [(f'top{k}', top, None)]
        pairs += [(f't{k}', o, vl[o.name]) for o in rest]
    meshes = write_meshes(bin_, merged(pairs))
    chunks = bin_.save()
    manifest = dict(
        room=[X0, X1, Z0, Z1, H], window=WIN, top=TOP, table=[TABLE_W, TABLE_D], tables=TABLES, trays=TRAYS, trayR=TRAY_R,
        sun=dict(dir=list(Vector(SUN['dir']).normalized()), color=[c * SUN['strength'] for c in SUN['color']]),
        sky=[c * SKY['strength'] for c in SKY['color']], env=dict(f='env.jpg', x=env_top, at=list(CAMERA_ENV)),
        light=light, materials=materials, meshes=meshes, chunks=chunks)
    with open(os.path.join(OUT, 'room.json'), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'))
    log('written', sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) / 1e6, 'MB',
        sum(m['i'][1] for m in meshes) // 3, 'triangles')


def rects_of(o, width, height):
    """The rectangle of every face of a lightmapped object, in texels."""
    lm = o.data.uv_layers['lm']
    out = {}
    for p in o.data.polygons:
        uv = np.array([lm.data[i].uv[:] for i in p.loop_indices]) * (width, height)
        lo, hi = uv.min(0), uv.max(0)
        x, y = int(round(lo[0])), int(round(lo[1]))
        out[p.index] = (x, y, max(1, int(round(hi[0])) - x), max(1, int(round(hi[1])) - y))
    return out


def reference(scene, shot, out, samples='160'):
    """The same room from the camera of a page shot, traced all the way."""
    d = json.load(open(shot))
    for i in range(len(TABLES)):
        if i >= d.get('tables', 1):
            for o in list(bpy.data.objects):
                if o.name in (f'top{i}',) or o.name.endswith(f'.t{i}') or o.name.endswith((f'.t{i}0', f'.t{i}1')) or any(o.name.startswith(f'{p}{i}') for p in ('leg', 'foot', 'apron', 'side', 'low', 'shelf', 'pencil', 'magnet', 'sheet')):
                    o.hide_render = True
    cam = bpy.data.cameras.new('cam')
    cam.sensor_fit, cam.angle_y = 'VERTICAL', math.radians(d['fov'])
    o = bpy.data.objects.new('cam', cam)
    scene.collection.objects.link(o)
    o.location = B(d['pos'])
    o.rotation_euler = (B(d['target']) - o.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = o
    scene.render.resolution_x, scene.render.resolution_y = d['size']
    scene.cycles.samples = int(samples)
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = d.get('exposure', 0)
    scene.render.filepath = os.path.abspath(out)
    bpy.ops.render.render(write_still=True)


main()
