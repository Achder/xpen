import { afterAll, beforeEach, describe, expect, it, vi, type RunnerTask } from 'vitest'
import type { VectorTarget } from '@xpen/vector/types'
import { DATA_ZOOM, lonLatToWorld, metersPerWorld } from './city/geo'
import { TERRAIN_SIZE, type Building, type CityIo, type CityTile, type Street } from './city/io'
import type { ParamValue } from './define'
import { draftPrepare } from './draft'
import { defaultParams, visibleParams } from './params'
import { cityTool } from './registry'
import { hashOf, recordColor, sha, specRow } from './test-variants'

/**
 * Hashes of today's behaviour of City, recorded before its core was split into a chain of smaller nodes. The map is a
 * made-up city behind a fake `cityIo` (no network). They use the compiled tool of the registry and never look into the
 * prepared data (its shape changes with the split): always `prepare` -> `lineArt` / `color`. A changed hash means the
 * plot output (pens and line order included), the colour calls or the panel changed.
 *
 * To regenerate (never, unless a change is intended): run
 * `PINNED_PRINT=1 mise exec -- pnpm --filter @xpen/tools exec vitest run city.pinned --silent=false`, then paste the
 * printed objects over `PINNED`, `KEYS` and `DEPS`.
 */
const PINNED: Record<string, string> = {
    'city lineArt default': 'b0ac8a94540fba67',
    'city colour default': '3e472c79d803938d',
    'city lineArt default 180x267': '1665675392a933d8',
    'city colour default 180x267': 'a84c246fc2df0748',
    'city lineArt four pens 267x180': '6f3ed73b2bc6acdd',
    'city colour four pens 267x180': '4d76b8bb756e4cb6',
    'city lineArt four pens single pen 3': '44776184fb28bc71',
    'city colour four pens single pen 3': '3e472c79d803938d',
    'city lineArt four pens': '70a664065a0806b6',
    'city colour four pens': '3e472c79d803938d',
    'city lineArt equal pens': 'f40111ec854b52ee',
    'city colour equal pens': '3e472c79d803938d',
    'city lineArt only contours': '1a49271c69c44d27',
    'city colour only contours': 'd1ac789897c87815',
    'city lineArt only streets': '790edceed676f71f',
    'city colour only streets': '3ed4799f57edd1c1',
    'city lineArt only buildings': 'afc44aa4cbac6b44',
    'city colour only buildings': 'fec4aa41396f2a93',
    'city lineArt no layer': 'e3b0c44298fc1c14',
    'city colour no layer': 'c53a0a449c81f85e',
    'city lineArt showContours false': 'aedaced59f95c978',
    'city colour showContours false': '54c710a6d959d67f',
    'city lineArt showStreets false': '8644975385feeab3',
    'city colour showStreets false': '3cd902bb5534c6a3',
    'city lineArt showBuildings false': '443895a05f6516b0',
    'city colour showBuildings false': '272d083f9b1c7da7',
    'city lineArt all classes': '45159e498cb5f8f2',
    'city colour all classes': 'a41789814c9d0b79',
    'city lineArt no classes': '58e273eb91b7b883',
    'city colour no classes': '3cd902bb5534c6a3',
    'city lineArt only motorway': '8db4421d9d0d1440',
    'city colour only motorway': 'c70e2c72a22aaddd',
    'city lineArt only minor': '2c85430e54014965',
    'city colour only minor': '6116266f0ddf8579',
    'city lineArt only service': '34696ead14646676',
    'city colour only service': '108a1b44e6389a73',
    'city lineArt only trunk': 'db7b265b37d131e3',
    'city colour only trunk': '575bb488cbfe5feb',
    'city lineArt only path': '87a597784451bd84',
    'city colour only path': '3dbff0e7af0720d8',
    'city lineArt only primary': '0e69ab9466eb890b',
    'city colour only primary': 'fe2dd770e326198f',
    'city lineArt only rail': '648023b48e164d0d',
    'city colour only rail': 'f225146573e7379d',
    'city lineArt only secondary': 'b4a25c83421f2b55',
    'city colour only secondary': '9e166170c9d79421',
    'city lineArt only tertiary': '6392689046ecc0a1',
    'city colour only tertiary': '5802d2b7062da470',
    'city lineArt classes reversed': 'bd66b50eaae74430',
    'city colour classes reversed': '678489c601f8d08c',
    'city lineArt streetWidth 0.25': '1cbb0e98ef0cab23',
    'city colour streetWidth 0.25': '6858188d328293f7',
    'city lineArt streetWidth 2.5': '6f9fc8488941cc45',
    'city colour streetWidth 2.5': '4389f797526d0ab7',
    'city lineArt hatch false': 'fb99cc08b8ce3d9e',
    'city colour hatch false': '0c9e314078585beb',
    'city lineArt hatchSpacing 0.3': '3c288e0c23c51dbc',
    'city colour hatchSpacing 0.3': '66a11b105a5ab7d0',
    'city lineArt hatchSpacing 5': '4bd41022fda529e8',
    'city colour hatchSpacing 5': '33a5caed7d483a17',
    'city lineArt hatchAngle 0': 'deef9824be326190',
    'city colour hatchAngle 0': '8f0ed50d8e0222bd',
    'city lineArt hatchAngle 20': '6b2d233d28446769',
    'city colour hatchAngle 20': 'bc928c2841ca766e',
    'city lineArt hatchAngle 90': '02941f309176b699',
    'city colour hatchAngle 90': 'd08d7603d58efabe',
    'city lineArt hatchAngle 180': 'b49a1177da23852b',
    'city colour hatchAngle 180': 'f99c489391a24d88',
    'city lineArt interval 0.5': 'bedb866bfcd829ab',
    'city colour interval 0.5': '89f7b4d8b90b803c',
    'city lineArt interval 10': '15e04e53180d2da5',
    'city colour interval 10': 'b43ce45f09ff0689',
    'city lineArt smoothing 0': 'c4104898f02a0d52',
    'city colour smoothing 0': 'fc0bde7c5c8a4975',
    'city lineArt smoothing 4': '02a19fb4fb4fe578',
    'city colour smoothing 4': '89cb8687204f47f3',
    'city lineArt hideUnderBuildings false': '75c9543cf4bfa127',
    'city colour hideUnderBuildings false': '04007be827a97a01',
    'city lineArt no buildings hideUnderBuildings false': '830927b9bc5a549b',
    'city colour no buildings hideUnderBuildings false': '7975ddf6fa4b1101',
    'city lineArt rotation 30 pan': 'e9e0b1037dc7a409',
    'city colour rotation 30 pan': 'ec887710a72552f8',
    'city lineArt rotation -90': 'a82cafd5882f70ed',
    'city colour rotation -90': '9fbaf2fcd046af29',
    'city lineArt panX 900': '4fccb652e47c4c4d',
    'city colour panX 900': 'ad50d9b93935ae58',
    'city lineArt panY -700': 'd28787158eb6200e',
    'city colour panY -700': 'a25e0566b12d8dd4',
    'city lineArt zoom 14.5 all classes': 'da795596d52516d1',
    'city colour zoom 14.5 all classes': '8d0cbc66c53c880b',
    'city lineArt zoom 18': 'd51d1bb964a70fd2',
    'city colour zoom 18': '9d9192207fc9c995',
    'city lineArt zoom 19': '1f720d89ecca5005',
    'city colour zoom 19': '2cfc268b62df2147',
    'city lineArt border 180x267': '0171b28c04857c2a',
    'city colour border 180x267': '04a6ec02c97194cc',
    'city lineArt strokeAlpha 0': 'b0ac8a94540fba67',
    'city colour strokeAlpha 0': 'c53a0a449c81f85e',
    'city lineArt strokeAlpha 0.4': 'b0ac8a94540fba67',
    'city colour strokeAlpha 0.4': '157e09de6bca2784',
    'city lineArt strokeWidth 0': 'b0ac8a94540fba67',
    'city colour strokeWidth 0': 'c53a0a449c81f85e',
    'city lineArt strokeWidth 1': 'b0ac8a94540fba67',
    'city colour strokeWidth 1': 'a24021964aa1107c',
    'city lineArt other colours': 'b0ac8a94540fba67',
    'city colour other colours': '456344c07b7db823',
    'city lineArt upper case': 'b0ac8a94540fba67',
    'city colour upper case': '3e472c79d803938d',
    'city lineArt colorSpace srgb': 'b0ac8a94540fba67',
    'city colour colorSpace srgb': '3e472c79d803938d',
    'city lineArt colorSpace hsl': 'b0ac8a94540fba67',
    'city colour colorSpace hsl': '3e472c79d803938d',
    'city lineArt address empty': 'e3b0c44298fc1c14',
    'city colour address empty': 'c53a0a449c81f85e',
    'city lineArt address blank': 'e3b0c44298fc1c14',
    'city colour address blank': 'c53a0a449c81f85e',
    'city lineArt address with spaces': 'b0ac8a94540fba67',
    'city colour address with spaces': '3e472c79d803938d',
    'city lineArt not found': 'e3b0c44298fc1c14',
    'city colour not found': 'c53a0a449c81f85e',
    'city lineArt too large': 'e3b0c44298fc1c14',
    'city colour too large': '4a161a305a64a7cf',
    'city lineArt offline': 'e3b0c44298fc1c14',
    'city colour offline': 'c53a0a449c81f85e',
    'city messages address empty': '["Type an address to load the map."]',
    'city messages ok':
        '["Map data \u00a9 OpenStreetMap contributors (openstreetmap.org/copyright), \u00a9 OpenMapTiles, OpenFreeMap. Terrain: AWS Terrain Tiles (USGS and others). Add this credit when you publish or sell the map."]',
    'city messages ok no contours':
        '["Map data \u00a9 OpenStreetMap contributors (openstreetmap.org/copyright), \u00a9 OpenMapTiles, OpenFreeMap. Terrain: AWS Terrain Tiles (USGS and others). Add this credit when you publish or sell the map."]',
    'city messages not found': '[{"text":"Address not found: Nowhere 1","tone":"error"}]',
    'city messages too large': '[{"text":"View too large, zoom in.","tone":"error"}]',
    'city messages geocode fails': '[{"text":"Network error: The network is down","tone":"error","retry":true}]',
    'city messages tiles fail': '[{"text":"Network error: HTTP 503","tone":"error","retry":true}]',
    'city messages terrain fails': '[{"text":"Network error: HTTP 404","tone":"error","retry":true}]',
    'city messages terrain fails no contours':
        '["Map data \u00a9 OpenStreetMap contributors (openstreetmap.org/copyright), \u00a9 OpenMapTiles, OpenFreeMap. Terrain: AWS Terrain Tiles (USGS and others). Add this credit when you publish or sell the map."]',
    'city draft four pens coarse': 'false',
    'city draft four pens lineArt': '70a664065a0806b6',
    'city draft four pens colour': '3e472c79d803938d',
    'city specs': '975ba383620febc5',
    'city other spec fields': 'address.commit true; streetClasses.lists "shown"',
    'city fixed in copies': '',
    'city visible penMode single showStreets true hatch true showContours true showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch true showContours true showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets true hatch true showContours true showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch true showContours true showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets true hatch true showContours false showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch true showContours false showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets true hatch true showContours false showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch true showContours false showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets true hatch false showContours true showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch false showContours true showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets true hatch false showContours true showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch false showContours true showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets true hatch false showContours false showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch false showContours false showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets true hatch false showContours false showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets true hatch false showContours false showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch true showContours true showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch true showContours true showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch true showContours true showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch true showContours true showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch true showContours false showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch true showContours false showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch true showContours false showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch true showContours false showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch false showContours true showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch false showContours true showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch false showContours true showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch false showContours true showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch false showContours false showBuildings true lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch false showContours false showBuildings true color':
        '6e2c915ca9e4c96d',
    'city visible penMode single showStreets false hatch false showContours false showBuildings false lineArt':
        '0cb3a8aca59991fd',
    'city visible penMode single showStreets false hatch false showContours false showBuildings false color':
        '6e2c915ca9e4c96d',
    'city visible penMode multi showStreets true hatch true showContours true showBuildings true lineArt':
        '8c97a71a093b2180',
    'city visible penMode multi showStreets true hatch true showContours true showBuildings true color':
        '82e6ba0cebf7ad9a',
    'city visible penMode multi showStreets true hatch true showContours true showBuildings false lineArt':
        'dd2a5dc95cef9380',
    'city visible penMode multi showStreets true hatch true showContours true showBuildings false color':
        'df8ce303948f185d',
    'city visible penMode multi showStreets true hatch true showContours false showBuildings true lineArt':
        'f0dd3a70de8f40a5',
    'city visible penMode multi showStreets true hatch true showContours false showBuildings true color':
        '73532f04fac19afe',
    'city visible penMode multi showStreets true hatch true showContours false showBuildings false lineArt':
        'e1458daed2ef10ca',
    'city visible penMode multi showStreets true hatch true showContours false showBuildings false color':
        '4739df7d57fc4c86',
    'city visible penMode multi showStreets true hatch false showContours true showBuildings true lineArt':
        'dbbe0498c024964a',
    'city visible penMode multi showStreets true hatch false showContours true showBuildings true color':
        'ca9caf4d9e63c42d',
    'city visible penMode multi showStreets true hatch false showContours true showBuildings false lineArt':
        '7240026576371c20',
    'city visible penMode multi showStreets true hatch false showContours true showBuildings false color':
        'b9a444fb2dc65370',
    'city visible penMode multi showStreets true hatch false showContours false showBuildings true lineArt':
        '7e7213890a54c6b2',
    'city visible penMode multi showStreets true hatch false showContours false showBuildings true color':
        '0bb2f6e73d3fd691',
    'city visible penMode multi showStreets true hatch false showContours false showBuildings false lineArt':
        '3e879bf155aedd08',
    'city visible penMode multi showStreets true hatch false showContours false showBuildings false color':
        'f96420038adb08ca',
    'city visible penMode multi showStreets false hatch true showContours true showBuildings true lineArt':
        '110b059a86606e80',
    'city visible penMode multi showStreets false hatch true showContours true showBuildings true color':
        'b5ea02265f5976a4',
    'city visible penMode multi showStreets false hatch true showContours true showBuildings false lineArt':
        '176f3cf703a27fad',
    'city visible penMode multi showStreets false hatch true showContours true showBuildings false color':
        '18f130ca338be5c2',
    'city visible penMode multi showStreets false hatch true showContours false showBuildings true lineArt':
        '2b7b3ce5d47460dd',
    'city visible penMode multi showStreets false hatch true showContours false showBuildings true color':
        'e24c0c31b77f9cb1',
    'city visible penMode multi showStreets false hatch true showContours false showBuildings false lineArt':
        '323238c267f64296',
    'city visible penMode multi showStreets false hatch true showContours false showBuildings false color':
        '55b02123009c089c',
    'city visible penMode multi showStreets false hatch false showContours true showBuildings true lineArt':
        '110b059a86606e80',
    'city visible penMode multi showStreets false hatch false showContours true showBuildings true color':
        'b5ea02265f5976a4',
    'city visible penMode multi showStreets false hatch false showContours true showBuildings false lineArt':
        '176f3cf703a27fad',
    'city visible penMode multi showStreets false hatch false showContours true showBuildings false color':
        '18f130ca338be5c2',
    'city visible penMode multi showStreets false hatch false showContours false showBuildings true lineArt':
        '2b7b3ce5d47460dd',
    'city visible penMode multi showStreets false hatch false showContours false showBuildings true color':
        'e24c0c31b77f9cb1',
    'city visible penMode multi showStreets false hatch false showContours false showBuildings false lineArt':
        '323238c267f64296',
    'city visible penMode multi showStreets false hatch false showContours false showBuildings false color':
        '55b02123009c089c',
    'city canvas default no data':
        '[{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city canvas default':
        '[{"kind":"drag","label":"Pan the map","x":{"key":"panX","per":-8.161598080024945},"y":{"key":"panY","per":8.161598080024945}},{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city canvas zoom 18 moved no data':
        '[{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city canvas zoom 18 moved':
        '[{"kind":"drag","label":"Pan the map","x":{"key":"panX","per":-2.040399520006236},"y":{"key":"panY","per":2.040399520006236}},{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city canvas border 180x267 no data':
        '[{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city canvas border 180x267':
        '[{"kind":"drag","label":"Pan the map","x":{"key":"panX","per":-5.231793641041632},"y":{"key":"panY","per":5.231793641041632}},{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city canvas not found no data':
        '[{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city canvas not found':
        '[{"kind":"rotate","label":"Map rotation","key":"rotation","sign":-1},{"kind":"scale","label":"Map zoom","key":"zoom","log":true}]',
    'city options no data':
        '{"streetClasses":[{"value":"motorway","label":"Motorway"},{"value":"trunk","label":"Trunk"},{"value":"primary","label":"Primary"},{"value":"secondary","label":"Secondary"},{"value":"tertiary","label":"Tertiary"},{"value":"minor","label":"Minor"},{"value":"service","label":"Service"},{"value":"path","label":"Path"},{"value":"rail","label":"Rail"}]}',
    'city options default':
        '{"streetClasses":[{"value":"motorway","label":"Motorway"},{"value":"trunk","label":"Trunk"},{"value":"primary","label":"Primary"},{"value":"secondary","label":"Secondary"},{"value":"tertiary","label":"Tertiary"},{"value":"minor","label":"Minor"},{"value":"service","label":"Service"},{"value":"path","label":"Path"},{"value":"rail","label":"Rail"}]}',
}

const KEYS: string[] = [
    'address',
    'zoom',
    'panX',
    'panY',
    'rotation',
    'showBuildings',
    'showStreets',
    'streetClasses',
    'streetWidth',
    'hatch',
    'hatchSpacing',
    'hatchAngle',
    'showContours',
    'interval',
    'smoothing',
    'hideUnderBuildings',
    'background',
    'buildingColor',
    'contourColor',
    'streetColor',
    'strokeAlpha',
    'strokeWidth',
    'contourPen',
    'streetPen',
    'streetHatchPen',
    'buildingPen',
    'colorSpace',
    'penMode',
    'pen',
    'borderPen',
    'border',
    'borderInset',
    'borderColor',
]

/** The compiled `prepareDeps`, sorted. */
const DEPS: string[] = [
    'address',
    'border',
    'borderInset',
    'hatch',
    'hatchAngle',
    'hatchSpacing',
    'hideUnderBuildings',
    'interval',
    'panX',
    'panY',
    'rotation',
    'showBuildings',
    'showContours',
    'showStreets',
    'smoothing',
    'streetClasses',
    'streetWidth',
    'zoom',
]

// The tool reads the module constant `cityIo`: the mock puts this object in its place, its methods are set below.
const { fakeIo } = vi.hoisted(() => ({ fakeIo: {} as CityIo }))
vi.mock('./city/io', async (original) => ({ ...(await original<typeof import('./city/io')>()), cityIo: fakeIo }))

// No test may reach the network, also not when the mock above stops working.
const noFetch = vi.fn(() => {
    throw new Error('A test used the network')
})
vi.stubGlobal('fetch', noFetch)

const ADDRESS = 'Main Street 1'
/** Found, but its terrain or its map tiles fail. */
const NO_TERRAIN = 'No Terrain 1'
const NO_TILES = 'No Tiles 1'
const NOWHERE = 'Nowhere 1'
const OFFLINE = 'Offline 1'

const CENTER = { lon: 11.5755, lat: 48.1374 }
const TILES = 2 ** DATA_ZOOM
const C0 = lonLatToWorld(CENTER.lon, CENTER.lat)
/** World units per meter at the center. */
const METER = 1 / metersPerWorld(CENTER.lat)
/** Pitch of the city blocks and the part of its neighbours that a tile holds, in meters. */
const [BLOCK_W, BLOCK_H] = [80, 60]
const OVERLAP = 25
const CLASSES = ['motorway', 'minor', 'service', 'trunk', 'path', 'primary', 'rail', 'secondary', 'tertiary']

const mod = (a: number, n: number) => ((a % n) + n) % n
/** Flat points in meters from the center (y down) as world units. */
const toWorld = (m: number[]) => m.map((v, i) => (i % 2 === 0 ? C0.x : C0.y) + v * METER)
/** The crossing of the streets left of block column `i` and above block row `j`, a little off the grid. */
const crossing = (i: number, j: number) => [
    i * BLOCK_W + 4 * Math.sin(i * 1.3 + j),
    j * BLOCK_H + 3 * Math.cos(i - j * 1.7),
]

/** The six buildings of a block, 8 m off the streets: one has a courtyard, one leans, one names its first corner twice. */
function blockBuildings(i: number, j: number): Building[] {
    const out: Building[] = []
    for (let k = 0; k < 6; k++) {
        const x0 = i * BLOCK_W + 10 + (k % 3) * 21
        const y0 = j * BLOCK_H + 9 + (k < 3 ? 0 : 23)
        const [x1, y1] = [x0 + 15 + mod(i + k, 4), y0 + 14 + mod(j + k, 5)]
        const lean = k === 4 ? 3 : 0
        const outer = [x0 + lean, y0, x1 + lean, y0, x1, y1, x0, y1]
        if (k === 2) outer.push(outer[0], outer[1])
        const rings = [toWorld(outer)]
        if (k === 0) rings.push(toWorld([x0 + 4, y0 + 4, x0 + 4, y1 - 4, x1 - 4, y1 - 4, x1 - 4, y0 + 4]))
        out.push({ rings, height: k === 5 ? null : 6 + 3 * k })
    }
    return out
}

/** The part of a closed ring with x (axis 0) or y (axis 1) on one side of `at`. */
function cutRing(ring: number[], axis: 0 | 1, at: number, keepAbove: boolean): number[] {
    const out: number[] = []
    const inside = (k: number) => (keepAbove ? ring[k + axis] >= at : ring[k + axis] <= at)
    for (let k = 0; k < ring.length; k += 2) {
        const n = (k + 2) % ring.length
        if (inside(k)) out.push(ring[k], ring[k + 1])
        if (inside(k) === inside(n)) continue
        const t = (at - ring[k + axis]) / (ring[n + axis] - ring[k + axis])
        const other = ring[k + 1 - axis] + t * (ring[n + 1 - axis] - ring[k + 1 - axis])
        out.push(...(axis === 0 ? [at, other] : [other, at]))
    }
    return out
}

/**
 * One tile of the city, from the world position only, so neighbours fit. A tile holds what touches it and its overlap.
 * Tiles with an even x have the overlap and whole buildings; the others have buildings cut exactly at the tile edge, so the cut
 * edges lie on it (the tool must not draw those).
 */
function makeTile(x: number, y: number): CityTile {
    const cut = x % 2 !== 0
    const pad = OVERLAP * METER
    const [x0, y0, x1, y1] = [x / TILES, y / TILES, (x + 1) / TILES, (y + 1) / TILES]
    const touches = (line: number[]) => {
        const xs = line.filter((_, i) => i % 2 === 0)
        const ys = line.filter((_, i) => i % 2 === 1)
        return (
            Math.max(...xs) >= x0 - pad &&
            Math.min(...xs) <= x1 + pad &&
            Math.max(...ys) >= y0 - pad &&
            Math.min(...ys) <= y1 + pad
        )
    }
    const [i0, i1] = [x0, x1].map((v) => Math.floor((v - C0.x) / METER / BLOCK_W))
    const [j0, j1] = [y0, y1].map((v) => Math.floor((v - C0.y) / METER / BLOCK_H))
    const buildings: Building[] = []
    const streets: Street[] = []
    for (let j = j0 - 1; j <= j1 + 1; j++) {
        for (let i = i0 - 1; i <= i1 + 1; i++) {
            for (const b of blockBuildings(i, j)) {
                if (!touches(b.rings[0])) continue
                if (!cut) {
                    buildings.push(b)
                    continue
                }
                const rings = b.rings
                    .map((r) => cutRing(cutRing(r, 0, x0, true), 0, x1, false))
                    .map((r) => cutRing(cutRing(r, 1, y0, true), 1, y1, false))
                    .filter((r) => r.length > 0)
                if (rings.length > 0) buildings.push({ ...b, rings })
            }
            const [a, right, down] = [crossing(i, j), crossing(i + 1, j), crossing(i, j + 1)]
            const row = { cls: CLASSES[mod(j, 9)], line: toWorld([...a, ...right]) }
            const column = { cls: CLASSES[mod(i * 2 + 4, 9)], line: toWorld([...a, ...down]) }
            streets.push(...[row, column].filter((s) => touches(s.line)))
        }
    }
    return { buildings, streets }
}

/** Sine hills of about 60 m, from the world position of each pixel. */
function makeTerrain(x: number, y: number): Float32Array {
    const out = new Float32Array(TERRAIN_SIZE * TERRAIN_SIZE)
    for (let j = 0; j < TERRAIN_SIZE; j++) {
        const my = ((y + (j + 0.5) / TERRAIN_SIZE) / TILES - C0.y) / METER
        for (let i = 0; i < TERRAIN_SIZE; i++) {
            const mx = ((x + (i + 0.5) / TERRAIN_SIZE) / TILES - C0.x) / METER
            out[j * TERRAIN_SIZE + i] =
                520 + 30 * Math.sin(mx / 170) * Math.cos(my / 230) + 9 * Math.sin((mx + my) / 60)
        }
    }
    return out
}

/** What the tool asked the fake for since the start of the test. */
const asked = { addresses: [] as string[], tiles: 0, terrain: 0 }
/** Set by the timing block only. No other test keeps a tile, so no case depends on the ones before it. */
let cache: Map<string, unknown> | null = null
/** The address of the last search: some addresses have tiles that fail. */
let found = ''

function made<T>(key: string, make: () => T): T {
    if (!cache) return make()
    if (!cache.has(key)) cache.set(key, make())
    return cache.get(key) as T
}

Object.assign(fakeIo, {
    async geocode(address) {
        asked.addresses.push(address)
        found = address
        if (address === NOWHERE) return null
        if (address === OFFLINE) throw new Error('The network is down')
        if (![ADDRESS, NO_TERRAIN, NO_TILES].includes(address)) throw new Error(`Unexpected address: ${address}`)
        return { ...CENTER }
    },
    async tile(x, y) {
        asked.tiles++
        // not an Error: the tool shows it as text
        if (found === NO_TILES) throw 'HTTP 503'
        return made(`tile ${x}/${y}`, () => makeTile(x, y))
    },
    async terrain(x, y) {
        asked.terrain++
        if (found === NO_TERRAIN) throw new Error('HTTP 404')
        return made(`terrain ${x}/${y}`, () => makeTerrain(x, y))
    },
} satisfies CityIo)

beforeEach(() => {
    Object.assign(asked, { addresses: [], tiles: 0, terrain: 0 })
})

/** The spec fields that `specRow` holds, and `visibleWhen`, which the `visible` pins hold. */
const IN_SPEC_ROW = new Set(
    (
        'kind label section default min max step reset only hint unit control visual tint pair options maxLength ' +
        'visibleWhen'
    ).split(' ')
)

const print = Boolean(process.env.PINNED_PRINT)
const printed: Record<string, string> = {}

function check(name: string, hash: string) {
    if (Object.hasOwn(printed, name)) throw new Error(`Two pins are named "${name}"`)
    printed[name] = hash
    if (!print) expect(hash).toBe(PINNED[name])
}

type Values = Record<string, ParamValue>
interface Case {
    name: string
    over: Values
    frame?: { w: number; h: number }
}

const SMALL = { w: 100, h: 150 }
const BIG = { w: 180, h: 267 }
const WIDE = { w: 267, h: 180 }
/** So high that a view at the lowest zoom needs more tiles than the tool loads. */
const NARROW = { w: 20, h: 267 }

const FOUR_PENS = { penMode: 'multi', contourPen: 2, streetPen: 3, streetHatchPen: 4, buildingPen: 5 }
const EQUAL_PENS = { penMode: 'multi', contourPen: 4, streetPen: 4, streetHatchPen: 4, buildingPen: 4 }
const ALL_CLASSES = { streetClasses: [...CLASSES] }
const BORDER = { border: true, borderInset: 12 }
const TOO_LARGE = { zoom: 14, rotation: 45 }
const OFF = { showBuildings: false, showStreets: false, showContours: false }

/** The defaults with an address: the default address is empty and loads nothing. */
const valuesOf = (over: Values): Values => ({ ...defaultParams(cityTool.params), address: ADDRESS, ...over })

const each = (key: string, values: ParamValue[], more: Values = {}, prefix = ''): Case[] =>
    values.map((v) => ({ name: `${prefix}${key} ${v}`, over: { ...more, [key]: v } }))

/** Every combination of the values of each key, as cases named by their values. */
function product(axes: Record<string, ParamValue[]>): Case[] {
    let out: Values[] = [{}]
    for (const [key, values] of Object.entries(axes)) out = out.flatMap((o) => values.map((v) => ({ ...o, [key]: v })))
    return out.map((over) => ({ name: Object.entries(over).flat().join(' '), over }))
}

/** Each case is pinned as line art and as colour calls. Frame 100x150 unless a case names another. */
const CASES: Case[] = [
    { name: 'default', over: {} },
    { name: 'default 180x267', over: {}, frame: BIG },
    { name: 'four pens 267x180', over: FOUR_PENS, frame: WIDE },
    // pens
    { name: 'four pens single pen 3', over: { ...FOUR_PENS, penMode: 'single', pen: 3 } },
    { name: 'four pens', over: FOUR_PENS },
    { name: 'equal pens', over: EQUAL_PENS },
    // layers
    { name: 'only contours', over: { ...OFF, showContours: true, ...FOUR_PENS } },
    { name: 'only streets', over: { ...OFF, showStreets: true, ...FOUR_PENS } },
    { name: 'only buildings', over: { ...OFF, showBuildings: true, ...FOUR_PENS } },
    { name: 'no layer', over: OFF },
    ...each('showContours', [false], FOUR_PENS),
    ...each('showStreets', [false], FOUR_PENS),
    ...each('showBuildings', [false], FOUR_PENS),
    // streets
    { name: 'all classes', over: { ...ALL_CLASSES, ...FOUR_PENS } },
    { name: 'no classes', over: { streetClasses: [] } },
    ...CLASSES.map((cls) => ({ name: `only ${cls}`, over: { ...OFF, showStreets: true, streetClasses: [cls] } })),
    { name: 'classes reversed', over: { streetClasses: ['rail', 'minor', 'primary'] } },
    ...each('streetWidth', [0.25, 2.5], FOUR_PENS),
    ...each('hatch', [false], FOUR_PENS),
    ...each('hatchSpacing', [0.3, 5], FOUR_PENS),
    ...each('hatchAngle', [0, 20, 90, 180], FOUR_PENS),
    // terrain
    ...each('interval', [0.5, 10]),
    ...each('smoothing', [0, 4]),
    ...each('hideUnderBuildings', [false]),
    ...each('hideUnderBuildings', [false], { showBuildings: false }, 'no buildings '),
    // view
    { name: 'rotation 30 pan', over: { rotation: 30, panX: 300, panY: -200, ...FOUR_PENS } },
    ...each('rotation', [-90]),
    ...each('panX', [900]),
    ...each('panY', [-700]),
    { name: 'zoom 14.5 all classes', over: { zoom: 14.5, ...ALL_CLASSES } },
    ...each('zoom', [18, 19], FOUR_PENS),
    // Border
    { name: 'border 180x267', over: { ...BORDER, ...FOUR_PENS, borderPen: 7 }, frame: BIG },
    // colour params (the line art must not change with them)
    ...each('strokeAlpha', [0, 0.4]),
    ...each('strokeWidth', [0, 1]),
    {
        name: 'other colours',
        over: { background: '#ffffff', buildingColor: '#ff0000', contourColor: '#00ff00', streetColor: '#0000ff' },
    },
    {
        name: 'upper case',
        over: { background: '#0D0B14', buildingColor: '#F2EDE4', contourColor: '#FF7A45', streetColor: '#8FA3B8' },
    },
    ...each('colorSpace', ['srgb', 'hsl']),
    // no map
    { name: 'address empty', over: { address: '' } },
    { name: 'address blank', over: { address: '  ' } },
    { name: 'address with spaces', over: { address: `  ${ADDRESS} ` } },
    { name: 'not found', over: { address: NOWHERE } },
    { name: 'too large', over: TOO_LARGE, frame: NARROW },
    { name: 'offline', over: { address: OFFLINE } },
]

/** One case per state of the tool, and the network calls that it makes. */
const STATES: (Case & { tiles: number; terrain: number })[] = [
    { name: 'address empty', over: { address: '' }, tiles: 0, terrain: 0 },
    { name: 'ok', over: {}, tiles: 4, terrain: 4 },
    // no contours: no terrain is loaded
    { name: 'ok no contours', over: { showContours: false }, tiles: 4, terrain: 0 },
    { name: 'not found', over: { address: ` ${NOWHERE} ` }, tiles: 0, terrain: 0 },
    { name: 'too large', over: TOO_LARGE, frame: NARROW, tiles: 0, terrain: 0 },
    { name: 'geocode fails', over: { address: OFFLINE }, tiles: 0, terrain: 0 },
    { name: 'tiles fail', over: { address: NO_TILES }, tiles: 4, terrain: 4 },
    { name: 'terrain fails', over: { address: NO_TERRAIN }, tiles: 4, terrain: 4 },
    { name: 'terrain fails no contours', over: { address: NO_TERRAIN, showContours: false }, tiles: 4, terrain: 0 },
]

describe('city pinned', () => {
    it.each(CASES)('line art and colour: $name', { timeout: 30_000 }, async ({ name, over, frame = SMALL }) => {
        const p = valuesOf(over)
        const data = await cityTool.prepare!(p, { frame })
        const address = (p.address as string).trim()
        expect(asked.addresses).toEqual(address === '' ? [] : [address])
        check(`city lineArt ${name}`, hashOf(cityTool.lineArt(p, { frame }, data)))
        check(`city colour ${name}`, recordColor(cityTool, p, { frame }, data))
        expect(noFetch).not.toHaveBeenCalled()
    })

    it.each(STATES)('messages: $name', async ({ name, over, frame = SMALL, tiles, terrain }) => {
        const p = valuesOf(over)
        const data = await cityTool.prepare!(p, { frame })
        check(`city messages ${name}`, JSON.stringify(cityTool.messages!(p, data)))
        expect(asked).toMatchObject({ tiles, terrain })
        expect(noFetch).not.toHaveBeenCalled()
    })

    it('a draft is the full result', async () => {
        const frame = SMALL
        const p = valuesOf(FOUR_PENS)
        const draft = draftPrepare(() => cityTool.prepare!(p, { frame }))
        const data = await draft.value
        check('city draft four pens coarse', String(draft.coarse))
        check('city draft four pens lineArt', hashOf(cityTool.lineArt(p, { frame }, data)))
        check('city draft four pens colour', recordColor(cityTool, p, { frame }, data))
    })

    it('schema', () => {
        if (!print) expect(Object.keys(cityTool.params)).toEqual(KEYS)
    })

    it('schema specs', () => {
        const rows = Object.keys(cityTool.params).map((key) => specRow(key, cityTool.params[key]))
        check('city specs', sha(JSON.stringify(rows)))
    })

    it('schema fields that specRow leaves out', () => {
        const rows = Object.entries<object>(cityTool.params).flatMap(([key, spec]) =>
            Object.entries(spec)
                .filter(([field, value]) => !IN_SPEC_ROW.has(field) && value !== undefined)
                .map(([field, value]) => `${key}.${field} ${JSON.stringify(value)}`)
        )
        check('city other spec fields', rows.sort().join('; '))
        check('city fixed in copies', [...(cityTool.fixedInCopies ?? [])].sort().join(' '))
    })

    it.each(
        product({
            penMode: ['single', 'multi'],
            showStreets: [true, false],
            hatch: [true, false],
            showContours: [true, false],
            showBuildings: [true, false],
        }).flatMap((c) => (['lineArt', 'color'] as const).map((mode) => ({ ...c, mode })))
    )('visible: $name $mode', ({ name, over, mode }) => {
        const list = visibleParams(cityTool.params, valuesOf(over), mode)
        check(`city visible ${name} ${mode}`, sha(JSON.stringify(list)))
    })

    it('fields', () => {
        if (!print) expect([...(cityTool.prepareDeps ?? [])].sort()).toEqual(DEPS)
        expect({
            worker: cityTool.worker,
            prepareUsesFrame: cityTool.prepareUsesFrame,
            gpuPreview: cityTool.gpuPreview,
            clipToFrame: cityTool.clipToFrame,
            color: typeof cityTool.color,
            canvas: typeof cityTool.canvas,
            messages: typeof cityTool.messages,
            dynamicOptions: typeof cityTool.dynamicOptions,
        }).toEqual({
            worker: true,
            prepareUsesFrame: true,
            gpuPreview: false,
            clipToFrame: undefined,
            color: 'function',
            canvas: 'function',
            messages: 'function',
            dynamicOptions: 'function',
        })
    })

    it.each([
        { name: 'default', over: {} },
        { name: 'zoom 18 moved', over: { zoom: 18, panX: 300, panY: -200, rotation: 30 } },
        { name: 'border 180x267', over: BORDER, frame: BIG },
        { name: 'not found', over: { address: NOWHERE } },
    ] as Case[])('gestures: $name', async ({ name, over, frame = SMALL }) => {
        const p = valuesOf(over)
        check(`city canvas ${name} no data`, JSON.stringify(cityTool.canvas!(p, frame, undefined)))
        const data = await cityTool.prepare!(p, { frame })
        check(`city canvas ${name}`, JSON.stringify(cityTool.canvas!(p, frame, data)))
    })

    it('options', async () => {
        check('city options no data', JSON.stringify(cityTool.dynamicOptions!(undefined)))
        const data = await cityTool.prepare!(valuesOf({}), { frame: SMALL })
        check('city options default', JSON.stringify(cityTool.dynamicOptions!(data)))
    })
})

/** True when a filter (`-t`) left out a test; the timing block is always out in a normal run. */
const filtered = (tasks: readonly RunnerTask[]): boolean =>
    tasks.some((t) => (t.type === 'suite' ? filtered(t.tasks) : t.mode === 'skip' && t.name !== 'timing'))

// After all cases, in any order: a pin without a case fails the file. Only a run of the whole file can tell.
afterAll(({}, file) => {
    if (print) {
        console.log(JSON.stringify(printed, null, 4))
        console.log(JSON.stringify(Object.keys(cityTool.params), null, 4))
        console.log(JSON.stringify([...(cityTool.prepareDeps ?? [])].sort(), null, 4))
    } else if (!filtered(file.tasks)) {
        expect(Object.keys(printed).sort()).toEqual(Object.keys(PINNED).sort())
    }
})

/**
 * Medians of 5 runs at 180x267, after one run that does not count (it fills the cache of the fake, as the real one
 * has): `prepare` + `lineArt`, and `color` on data prepared once, drawn on a target that only counts calls. Prints,
 * no assertion.
 */
it.skipIf(!process.env.LAST_CORES_TIMING)('timing', { timeout: 300_000 }, async () => {
    const frame = BIG
    cache = new Map()
    let calls = 0
    const target = new Proxy({} as VectorTarget, { get: () => () => calls++ })
    const median = async (run: () => unknown) => {
        const times: number[] = []
        for (let i = 0; i < 6; i++) {
            const start = performance.now()
            await run()
            if (i > 0) times.push(performance.now() - start)
        }
        return times.sort((a, b) => a - b)[2].toFixed(2)
    }
    const cases: { label: string; over: Values }[] = [
        { label: 'default', over: {} },
        { label: 'all classes', over: ALL_CLASSES },
    ]
    for (const { label, over } of cases) {
        const p = valuesOf(over)
        const art = await median(async () => cityTool.lineArt(p, { frame }, await cityTool.prepare!(p, { frame })))
        const data = await cityTool.prepare!(p, { frame })
        const colour = await median(() => cityTool.color!(target, p, { frame }, data))
        console.log(`LAST_CORES_TIMING city ${label} prepare+lineArt: ${art} ms`)
        console.log(`LAST_CORES_TIMING city ${label} color: ${colour} ms`)
    }
    cache = null
})
