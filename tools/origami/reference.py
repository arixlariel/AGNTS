# The reference: the page's own scene, path traced from the page's own camera.
import json, os, sys, bpy, numpy as np
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import lights, material, mesh, scene_setup

args = sys.argv[sys.argv.index('--') + 1:]
src = args[0]
data = json.load(open(os.path.join(src, 'scene.json')))
look = json.load(open(os.path.join(src, 'look.json')))
scene = scene_setup(int(args[1]) if len(args) > 1 else 192)
lights(look, scene)

made = {}
for i, part in enumerate(data['parts']):
    name, color = part['material'], part['color']
    own = color if name in ('dye', 'wax', 'ink') else None
    key = (name, own)
    if key not in made:
        made[key] = material(look, 'paper' if name == 'lanternOff' else name, own)
    mesh(f'{name}{i}', part['position'], part['normal'], part['uv'], made[key])
s, y = 400, look['FLOOR']
mesh('floor', [-s, y, -s, -s, y, s, s, y, s, -s, y, -s, s, y, s, s, y, -s], [0, 1, 0] * 6, [0] * 12, material(look, 'ground'))

cam = bpy.data.cameras.new('cam')
cam.sensor_fit = 'VERTICAL'
cam.angle_y = np.radians(data['camera']['fov'])
cam.clip_end = 5000
o = bpy.data.objects.new('cam', cam)
scene.collection.objects.link(o)
flip = lambda p: Vector((p[0], -p[2], p[1]))
o.location = flip(data['camera']['position'])
o.rotation_euler = (flip(data['camera']['target']) - o.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = o
scene.render.resolution_x, scene.render.resolution_y = data['size']
scene.view_settings.view_transform = 'Khronos PBR Neutral'
scene.cycles.use_denoising = True
scene.render.filepath = os.path.join(src, 'cycles.png')
bpy.ops.render.render(write_still=True)
