# Downloads the scanned models and materials of the room from Poly Haven (https://polyhaven.com, all CC0) into
# ./.cache, which is not committed.   python3 tools/ferrofluid/fetch.py
import json, os, urllib.request

CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache')
TEXTURES = ['concrete_wall_008', 'concrete_floor_worn_001', 'oak_veneer_01']
MODELS = ['steel_frame_shelves_01', 'metal_stool_01', 'desk_lamp_arm_01', 'potted_plant_04', 'potted_plant_01',
          'book_encyclopedia_set_01', 'ceramic_vase_03', 'hanging_industrial_lamp', 'metal_toolbox', 'drawer_cabinet',
          'binder_notebook', 'cardboard_box_01', 'wooden_crate_02', 'brass_pot_01']


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=120).read()


def save(rel, url):
    path = os.path.normpath(os.path.join(CACHE, rel))
    if not path.startswith(CACHE + os.sep):
        raise SystemExit('bad path ' + rel)
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = fetch(url)
    with open(path, 'wb') as f:
        f.write(data)


for name in TEXTURES:
    files = json.loads(fetch(f'https://api.polyhaven.com/files/{name}'))
    for key, short in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Rough', 'rough')):
        save(f'{name}/{short}.jpg', files[key]['2k' if short == 'diff' else '1k']['jpg']['url'])
    print(name)
for name in MODELS:
    gltf = json.loads(fetch(f'https://api.polyhaven.com/files/{name}'))['gltf']['1k']['gltf']
    save(f'{name}/{name}.gltf', gltf['url'])
    for rel, item in gltf['include'].items():
        save(f'{name}/{rel}', item['url'])
    print(name)
