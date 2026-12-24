# El taller de Ferrofluid

La sala que dibuja `front/ferrofluid` se construye y se hornea aquí. Nada de esto hace falta para usar la vista: el resultado está en `front/ferrofluid/assets/`.

```sh
python3 tools/ferrofluid/fetch.py                                  # modelos y materiales, a .cache/ (no se sube)
blender -b -P tools/ferrofluid/room.py                             # construye y hornea (Cycles, cerca de una hora en un M1 Pro)
blender -b -P tools/ferrofluid/room.py -- --draft                  # lo mismo, con ruido, en unos diez minutos
blender -b -P tools/ferrofluid/room.py -- --ref vista.json foto.png   # la misma vista en Cycles, para comparar
```

## Qué es de dónde

Escaneados de [Poly Haven](https://polyhaven.com), licencia [CC0](https://polyhaven.com/license) (uso libre, también publicarlos, sin atribución obligatoria):

- Materiales: `concrete_wall_008`, `concrete_floor_worn_001`, `oak_veneer_01`.
- Modelos: `steel_frame_shelves_01`, `metal_stool_01`, `desk_lamp_arm_01`, `potted_plant_04`, `potted_plant_01`, `book_encyclopedia_set_01`, `ceramic_vase_03`, `hanging_industrial_lamp`, `metal_toolbox`, `drawer_cabinet`, `binder_notebook`, `cardboard_box_01`, `wooden_crate_02`, `brass_pot_01`.

- Foto del jardín tras el ventanal: `studio_garden` (HDRI; `assets/garden.jpg` es un recorte de su JPG revelado).

Hecho con código en `room.py`: la arquitectura, el ventanal, el patio, las mesas y las piezas pequeñas. Los platos, el ferrofluido y las esferas los dibuja la página.
