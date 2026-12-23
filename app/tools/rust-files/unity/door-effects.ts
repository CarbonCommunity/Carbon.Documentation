/**
 * The effects of doors by GUID. The game's own table of GUIDs leaves them out, so without this they'd be silent.
 * By folder, and there by the name of the prefab.
 */
const FOLDERS: Record<string, Record<string, string>> = {
  'assets/content/sound/monuments/nuclearmissilesilo/effects': {
    'nuclear-missile-silo-elevator-door-close-end': '7930bdb6fd5d347a1a5cec259ffe1960',
    'nuclear-missile-silo-elevator-door-close-start': '86a784b04064f46c880515e2b018e574',
    'nuclear-missile-silo-elevator-door-open-end': 'd3eab45c829ea426eb3548297b0b8795',
    'nuclear-missile-silo-elevator-door-open-start': 'd2c37add3d90049ff838c802e3539700',
    'nuclear-missile-silo-hatch-close-end': 'fdb0d7b1b8aa448da98208c91b3eca3a',
    'nuclear-missile-silo-hatch-close-start': 'ba064f01ba278450e828b36069774e31',
    'nuclear-missile-silo-hatch-open-end': '74f4393153af54481ac958d0cb0e8758',
    'nuclear-missile-silo-hatch-open-start': '4dee382d2212340a0ae76efec4446b2e',
  },
  'assets/content/structures/apartments_complex/sound': {
    'industrial-double-door-close-end': '5e1d795b3d9e32f45ad95c5ec42cec64',
    'industrial-double-door-close-start': '23c6b85a1a5f8de4093830886109b491',
    'industrial-double-door-open-end': '580770cdff010774bbb771b743608865',
    'industrial-double-door-open-start': '6e42a5cf0f6031f4c8aae13d7428af1f',
    'industrial-single-door-open-start': 'e49c20278125ee74b906c3c69504ddf6',
  },
  'assets/content/structures/arctic_base_modules/sound': {
    'arctic-base-garage-door-close-end': 'c37e2b30527964a559fe691fe6110ea0',
    'arctic-base-garage-door-close-start': '739639124bc0344a2a71f5ce78551dbf',
    'arctic-base-garage-door-open-end': 'f2265ed31c172451e969e4771ae82899',
    'arctic-base-garage-door-open-start': '695054ee9932a41cfb8183e8ef346910',
  },
  'assets/content/structures/bunker_hatch/sound': {
    'bunker-hatch-close-end': 'e310fa881c34f4277bfc7d3609426128',
    'bunker-hatch-close-start': 'b03747be826c843bd8667bae9679615c',
    'bunker-hatch-open-end': '9918ea088c675402887d9217bb8e7000',
    'bunker-hatch-open-start': 'a03f47591f5f64f619df4dd7302dc333',
  },
  'assets/content/structures/harbor/cranes/sound': {
    'harbor-container-door-close-end': 'ebe619dda18cb4962a0b711e0db57876',
    'harbor-container-door-close-start': '0a7d00ddd31894e60950272429893977',
    'harbor-container-door-open-end': 'cfaa032f6780d40619d42f2d37c73fd6',
    'harbor-container-door-open-start': 'a3b53c28338af48fcbf476675a24b8da',
  },
  'assets/content/structures/jungle_ziggurat/sound': {
    'ziggurat-door-close-end': '487d10c2dbe8a4888b76149a3ac1ded9',
    'ziggurat-door-close-start': 'bf17395377e82497ea0c749eba9b13c7',
    'ziggurat-door-open-end': 'd6779bc3fec584da88e584b32f681e4a',
    'ziggurat-door-open-start': '74c26a175528b482d8f3f1fb1591d65b',
  },
  'assets/content/structures/office_interiors/effects': {
    'vent-door-close': '769939fe89ed146f3a0e039b5c9c6c6e',
    'vent-door-open': '53cbf96730f3a4b4db3ba52a3d617ce9',
  },
  'assets/prefabs/building/door.double.hinged/effects': {
    'door-double-metal-close-end': '4ac93d060b553473580b9306bc9a96c7',
    'door-double-metal-close-start': '00a396aca3f764be395d686727e16f0c',
    'door-double-metal-open-start': 'b46ca6b1a4006423eabc013d9bd2300d',
    'door-double-wood-close-end': '3de8020a74f9940c4bdd4292d866af45',
    'door-double-wood-close-start': 'c1da976ca672f4203abf6df582b434fc',
    'door-double-wood-open-start': 'fc2ddb0b30ef24238b4a681b6ea91678',
  },
  'assets/prefabs/building/door.hinged/effects': {
    'door-metal-close-end': '4d1aceb0491f6466da9f476cb53a29c8',
    'door-metal-close-start': '9aa238ee01ea144e5abed97a9b8a7f5c',
    'door-metal-open-end': '3496c4e2e6fcf436db3190ab87fd9351',
    'door-metal-open-start': '52bd535cae21749bea7863b7e8ececf3',
    'door-wood-close-end': 'eb6b39acec02a4fabb174c72ac6a3d1e',
    'door-wood-close-start': '5e4152a8043b2ed4390148997e8d1c53',
    'door-wood-open-end': '3bda000617d924a9e9e2286ed5fe88f1',
    'door-wood-open-start': '4be6da8542060ae44a84dbe06438de8e',
    'gate-external-metal-close-end': '416227fdd64f44c8593c9cb1700fae57',
    'gate-external-metal-close-start': 'eb3f428b07d804cd0be435aad937caa3',
    'gate-external-metal-open-end': '817439d11968a4673b0e0e52ab747cc4',
    'gate-external-metal-open-start': '8d7e71069fa6045c8b4bd41958fe0524',
    'gate-external-wood-close-end': '68851dfd8a38e43c9aad8fc078ecb411',
    'gate-external-wood-close-start': '55737eb4e71164bd4b1c0e4649289b97',
    'gate-external-wood-open-end': '9627cddaa2f3d4897a1278fb76c4e464',
    'gate-external-wood-open-start': '5a30fd2090d654a31b15726a3c1405c6',
    'vault-metal-close-end': '431e4d78cb9ea5f4c939f7846c0a535a',
    'vault-metal-close-start': '5988e5c8fe761da40b337151b96a9dac',
    'vault-metal-open-end': '92fa6a58139e218419c57c98334ccd01',
    'vault-metal-open-start': 'fca8394a1d0061f45b0585290361db54',
  },
  'assets/prefabs/building/floor.ladder.hatch/effects': {
    'door-ladder-hatch-close-end': 'c8901a410c3f24c7abd214b5c6bb5d3f',
    'door-ladder-hatch-close-start': '4860dfdf5960e4a6bbdda9d5fbf8bd73',
    'door-ladder-hatch-open-start': 'ea69aba8bb26b4e6a9593b8761042ecc',
  },
  'assets/prefabs/building/wall.frame.cell/effects': {
    'door-cell-metal-close-end': '0fda60a445e9a4e7db19a09a8f6e89a1',
    'door-cell-metal-close-start': 'dde1b7a5c781f4b1dabc3b55d4d1cd51',
    'door-cell-metal-open-start': 'aa3da83f188e440f6881541eee26d1bc',
  },
  'assets/prefabs/building/wall.frame.fence/effects': {
    'door-fence-metal-close-end': '11cb4f83ccac04352bcfb01d02457eef',
    'door-fence-metal-close-start': 'b722957b77d8e464782daa61e18decae',
    'door-fence-metal-open-end': 'b740f396871db4c64b3b82133a4d7230',
    'door-fence-metal-open-start': 'accd5d294c8834d7eb4b335963f5884f',
  },
  'assets/prefabs/building/wall.frame.garagedoor/effects': {
    'garagedoor.movement.begin': 'fdd3d4bc0f358db4bacb888bd18ea135',
    'garagedoor.movement.finish.close': '19f871a81ce93314a8d82fcb88352939',
    'garagedoor.movement.finish.open': '1edf4c4ab34dbd04d9fa95e70c7084c8',
  },
  'assets/prefabs/building/wall.window.shutter/effects': {
    'shutters-wood-close-end': 'c3e92b3ad6eed4b4fa33da847e3b4a93',
    'shutters-wood-close-start': 'c5abbfe1fcaf54ce7bc90dfd7873f4f2',
    'shutters-wood-open-end': 'accfdd1ac5db54d6e8fd8054f7562f14',
    'shutters-wood-open-start': 'e87e03615dd6f4fed8b0a295ae5758df',
  },
  'assets/prefabs/deployable/animal fence/effects': {
    'animal-fence-gate-close': '91430405a8e576640b43e9892b293397',
    'animal-fence-gate-close-hit': 'e17ccb411cb2d554e96b2c3e891385e1',
    'animal-fence-gate-open': '0c75cba38231dd64886afb9b9c0f2c5c',
    'animal-fence-gate-open-hit': 'b310579f90768cf458d019cb7cfa5ca8',
  },
  'assets/prefabs/deployable/elevator/effects': {
    'door-elevator-cage-close-end': '42113ebc6b03f4f6eb65a0e4bb99082d',
    'door-elevator-cage-close-start': '82bb1870befdb4998b95f5e60f3de488',
    'door-elevator-cage-open-end': '0dbc061aa25b14bb58149d37b2dcfe97',
    'door-elevator-cage-open-start': '60b9cc6cac4d042d7b93f08a22c9494b',
  },
  'assets/prefabs/misc/decor_dlc/bardoors/effects': {
    'bar-doors-close': 'e1281cafac2d5424285cb8dcc53e5f5d',
    'bar-doors-open': '936e289cd509a4b5c9132f50160e1a70',
  },
}

export const DOOR_EFFECTS = new Map(Object.entries(FOLDERS).flatMap(([folder, effects]) => Object.entries(effects).map(([name, guid]) => [guid, `${folder}/${name}.prefab`] as const)))
