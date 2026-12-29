// @vitest-environment jsdom
import { afterAll, describe, expect, it, type RunnerTask } from 'vitest'
import type { ImportFile, ParamValue } from './define'
import { draftPrepare } from './draft'
import { defaultParams, visibleParams } from './params'
import { importTool } from './registry'
import { hashOf, sha, specRow } from './test-variants'

/**
 * Hashes of today's behaviour of Import, recorded before its node was rewritten. They use the compiled tool of the
 * registry and never look into the prepared data: always `prepare` -> `lineArt`. A changed hash means the plot output
 * (pens and line order included) or the panel changed. The files are read by the XML parser of jsdom.
 *
 * To regenerate (never, unless a change is intended): run
 * `PINNED_PRINT=1 mise exec -- pnpm --filter @xpen/tools exec vitest run import.pinned --silent=false`, then paste the
 * printed objects over `PINNED`, `KEYS` and `DEPS`.
 */
const PINNED: Record<string, string> = {
    'import lineArt no file': 'e3b0c44298fc1c14',
    'import lineArt no file hatch': 'e3b0c44298fc1c14',
    'import lineArt shapes fillStyle off drawOutlines true': '72b51743771fdf95',
    'import lineArt shapes fillStyle off drawOutlines false': '72b51743771fdf95',
    'import lineArt shapes fillStyle hatch drawOutlines true': 'b3adb0272a5cefeb',
    'import lineArt shapes fillStyle hatch drawOutlines false': 'fd60ed7c2ec8375e',
    'import lineArt shapes fillStyle cross drawOutlines true': '0c3fcaa95f826bba',
    'import lineArt shapes fillStyle cross drawOutlines false': '417199a91f5ae167',
    'import lineArt shapes fit fit fillStyle off hatchSpacing 1.5': '72b51743771fdf95',
    'import lineArt shapes fit fit fillStyle hatch hatchSpacing 1.5': '36f7226af56ca784',
    'import lineArt shapes fit actual fillStyle off hatchSpacing 1.5': 'ec90256946842b3a',
    'import lineArt shapes fit actual fillStyle hatch hatchSpacing 1.5': '7fab86faec95503d',
    'import lineArt shapes fit scale fillStyle off hatchSpacing 1.5': 'ec90256946842b3a',
    'import lineArt shapes fit scale fillStyle hatch hatchSpacing 1.5': '7fab86faec95503d',
    'import lineArt shapes scalePct 37 off': 'e6e6b4d31095ca89',
    'import lineArt shapes scalePct 37 hatch': '16029ad461fd5f10',
    'import lineArt shapes rotation 0 fillStyle off hatchSpacing 2': '72b51743771fdf95',
    'import lineArt shapes rotation 0 fillStyle cross hatchSpacing 2': '38d68f9bd581de30',
    'import lineArt shapes rotation 90 fillStyle off hatchSpacing 2': '220b6fb0032ec9cb',
    'import lineArt shapes rotation 90 fillStyle cross hatchSpacing 2': '618eab91272d03e5',
    'import lineArt shapes rotation 180 fillStyle off hatchSpacing 2': 'fe05bc4073dbaff6',
    'import lineArt shapes rotation 180 fillStyle cross hatchSpacing 2': 'bcd40a31211b30d2',
    'import lineArt shapes rotation 270 fillStyle off hatchSpacing 2': '6182895e3341417a',
    'import lineArt shapes rotation 270 fillStyle cross hatchSpacing 2': '888f15b7a7f26d89',
    'import lineArt shapes position': 'bebac7bda8ff6b1e',
    'import lineArt shapes position cross': '02282535482693a5',
    'import lineArt shapes border': '2b8c5bbff3a23b9a',
    'import lineArt shapes border hatch': '82f154335dc526cb',
    'import lineArt shapes 267x180': '5f786951aba63307',
    'import lineArt shapes 267x180 hatch': '4c79beecd888d3fb',
    'import lineArt shapes layer pens multi': '28a74c0bfd9e2a3e',
    'import lineArt shapes layer pens multi off': 'bae0e0dc7e40b1c2',
    'import lineArt shapes layer pens single': 'f7ccb5632c19d117',
    'import lineArt shapes default pens multi': '36f7226af56ca784',
    'import lineArt shapes hidden layer-1': 'c44167168d8f3a77',
    'import lineArt shapes hidden layer-1 hatch': 'f104da3cb50aba3c',
    'import lineArt layers fillStyle off drawOutlines true': '4dbeba5d0cb9583f',
    'import lineArt layers fillStyle off drawOutlines false': '4dbeba5d0cb9583f',
    'import lineArt layers fillStyle hatch drawOutlines true': '1a7f06abf9cb91cd',
    'import lineArt layers fillStyle hatch drawOutlines false': '03a3d8a7018c414e',
    'import lineArt layers fillStyle cross drawOutlines true': 'd4a0cf5606fba406',
    'import lineArt layers fillStyle cross drawOutlines false': '0cab0716919d6f01',
    'import lineArt layers fit fit fillStyle off hatchSpacing 1.5': '4dbeba5d0cb9583f',
    'import lineArt layers fit fit fillStyle hatch hatchSpacing 1.5': '709713aa920fb1af',
    'import lineArt layers fit actual fillStyle off hatchSpacing 1.5': '97aed0920bc3b20d',
    'import lineArt layers fit actual fillStyle hatch hatchSpacing 1.5': '044a7ea3d0b910b8',
    'import lineArt layers fit scale fillStyle off hatchSpacing 1.5': '97aed0920bc3b20d',
    'import lineArt layers fit scale fillStyle hatch hatchSpacing 1.5': '044a7ea3d0b910b8',
    'import lineArt layers scalePct 37 off': '61fb4a04585dd0a3',
    'import lineArt layers scalePct 37 hatch': 'd151e240e5178ee2',
    'import lineArt layers rotation 0 fillStyle off hatchSpacing 2': '4dbeba5d0cb9583f',
    'import lineArt layers rotation 0 fillStyle cross hatchSpacing 2': '6611ce3b18de49b9',
    'import lineArt layers rotation 90 fillStyle off hatchSpacing 2': '24b7fc07585197d8',
    'import lineArt layers rotation 90 fillStyle cross hatchSpacing 2': '5b42d4680a631675',
    'import lineArt layers rotation 180 fillStyle off hatchSpacing 2': 'b2e2d5aa53ea0003',
    'import lineArt layers rotation 180 fillStyle cross hatchSpacing 2': '85e77bdfa2991d36',
    'import lineArt layers rotation 270 fillStyle off hatchSpacing 2': '4bb6408fb3ddbc21',
    'import lineArt layers rotation 270 fillStyle cross hatchSpacing 2': '7f91192c871e38bd',
    'import lineArt layers position': '39ce8d7db0a3b833',
    'import lineArt layers position cross': '04940309094c4a98',
    'import lineArt layers border': 'cd038becb6d048e4',
    'import lineArt layers border hatch': 'ac9a1a978472ef67',
    'import lineArt layers 267x180': '3c2ba2c7c7ab01ee',
    'import lineArt layers 267x180 hatch': 'f5d29c3e8f934d9b',
    'import lineArt layers layer pens multi': '032b7fee73d73f7b',
    'import lineArt layers layer pens multi off': '3a2bcd7bedf519b6',
    'import lineArt layers layer pens single': '9231f287832b5498',
    'import lineArt layers default pens multi': '709713aa920fb1af',
    'import lineArt layers hidden layer-1': 'c6cd284594084e33',
    'import lineArt layers hidden layer-1 hatch': '271df439720de295',
    'import lineArt px fillStyle off drawOutlines true': '8788a2d4f991a6da',
    'import lineArt px fillStyle off drawOutlines false': '8788a2d4f991a6da',
    'import lineArt px fillStyle hatch drawOutlines true': 'cbce418fecacd823',
    'import lineArt px fillStyle hatch drawOutlines false': 'eb72e3fe1c856640',
    'import lineArt px fillStyle cross drawOutlines true': 'e5626992761cccd3',
    'import lineArt px fillStyle cross drawOutlines false': '637c1d8f974fb823',
    'import lineArt px fit fit fillStyle off hatchSpacing 1.5': '8788a2d4f991a6da',
    'import lineArt px fit fit fillStyle hatch hatchSpacing 1.5': 'd0f8886c0949ec6e',
    'import lineArt px fit actual fillStyle off hatchSpacing 1.5': '8f330e56509cc0c7',
    'import lineArt px fit actual fillStyle hatch hatchSpacing 1.5': 'a48446cc50e7d95e',
    'import lineArt px fit scale fillStyle off hatchSpacing 1.5': '8f330e56509cc0c7',
    'import lineArt px fit scale fillStyle hatch hatchSpacing 1.5': 'a48446cc50e7d95e',
    'import lineArt px scalePct 37 off': 'dfc63e64dcc88741',
    'import lineArt px scalePct 37 hatch': '16b62b72280fc848',
    'import lineArt px rotation 0 fillStyle off hatchSpacing 2': '8788a2d4f991a6da',
    'import lineArt px rotation 0 fillStyle cross hatchSpacing 2': '8cf7c9b592bc11a1',
    'import lineArt px rotation 90 fillStyle off hatchSpacing 2': '270417abd5998df4',
    'import lineArt px rotation 90 fillStyle cross hatchSpacing 2': 'c44728d739a61868',
    'import lineArt px rotation 180 fillStyle off hatchSpacing 2': 'e3ba2b98eca7363b',
    'import lineArt px rotation 180 fillStyle cross hatchSpacing 2': '01ff93ade0338c36',
    'import lineArt px rotation 270 fillStyle off hatchSpacing 2': '0372e5ebb894d279',
    'import lineArt px rotation 270 fillStyle cross hatchSpacing 2': 'b149f475b3150b72',
    'import lineArt px position': 'ce4046b3768148f4',
    'import lineArt px position cross': '5d49d21849bf4aea',
    'import lineArt px border': 'b052fc867a23a655',
    'import lineArt px border hatch': '0224628ee7a11ab3',
    'import lineArt px 267x180': 'b361e57a737cc37d',
    'import lineArt px 267x180 hatch': '69e3d15e0b8651fb',
    'import lineArt px layer pens multi': '940038c49c2ac059',
    'import lineArt px layer pens multi off': '19b612fc6a8baa15',
    'import lineArt px layer pens single': '6be7cd8e79fbcfde',
    'import lineArt px default pens multi': 'd0f8886c0949ec6e',
    'import lineArt px hidden layer-1': 'e0738948b8e09eb6',
    'import lineArt px hidden layer-1 hatch': '8f2237f912b64e6b',
    'import lineArt pens fillStyle off drawOutlines true': 'daa33f06e4d3e727',
    'import lineArt pens fillStyle off drawOutlines false': 'daa33f06e4d3e727',
    'import lineArt pens fillStyle hatch drawOutlines true': 'daa33f06e4d3e727',
    'import lineArt pens fillStyle hatch drawOutlines false': 'daa33f06e4d3e727',
    'import lineArt pens fillStyle cross drawOutlines true': 'daa33f06e4d3e727',
    'import lineArt pens fillStyle cross drawOutlines false': 'daa33f06e4d3e727',
    'import lineArt pens fit fit fillStyle off hatchSpacing 1.5': 'daa33f06e4d3e727',
    'import lineArt pens fit fit fillStyle hatch hatchSpacing 1.5': 'daa33f06e4d3e727',
    'import lineArt pens fit actual fillStyle off hatchSpacing 1.5': '4c4a3b9988173b88',
    'import lineArt pens fit actual fillStyle hatch hatchSpacing 1.5': '4c4a3b9988173b88',
    'import lineArt pens fit scale fillStyle off hatchSpacing 1.5': '4c4a3b9988173b88',
    'import lineArt pens fit scale fillStyle hatch hatchSpacing 1.5': '4c4a3b9988173b88',
    'import lineArt pens scalePct 37 off': '3135aff0ed1b88bf',
    'import lineArt pens scalePct 37 hatch': '3135aff0ed1b88bf',
    'import lineArt pens rotation 0 fillStyle off hatchSpacing 2': 'daa33f06e4d3e727',
    'import lineArt pens rotation 0 fillStyle cross hatchSpacing 2': 'daa33f06e4d3e727',
    'import lineArt pens rotation 90 fillStyle off hatchSpacing 2': '5fae8c0fdeb30f1c',
    'import lineArt pens rotation 90 fillStyle cross hatchSpacing 2': '5fae8c0fdeb30f1c',
    'import lineArt pens rotation 180 fillStyle off hatchSpacing 2': '06a25fd30b744595',
    'import lineArt pens rotation 180 fillStyle cross hatchSpacing 2': '06a25fd30b744595',
    'import lineArt pens rotation 270 fillStyle off hatchSpacing 2': '242503abe718cdbd',
    'import lineArt pens rotation 270 fillStyle cross hatchSpacing 2': '242503abe718cdbd',
    'import lineArt pens position': '54995f14b53f061d',
    'import lineArt pens position cross': '2518cd9b6b07cbbd',
    'import lineArt pens border': 'c4eb7f14cbbe498f',
    'import lineArt pens border hatch': 'c4eb7f14cbbe498f',
    'import lineArt pens 267x180': 'b1647efdfeeb3d57',
    'import lineArt pens 267x180 hatch': 'b1647efdfeeb3d57',
    'import lineArt pens layer pens multi': '33238693a1015520',
    'import lineArt pens layer pens multi off': '33238693a1015520',
    'import lineArt pens layer pens single': 'df2d3f34457644db',
    'import lineArt pens default pens multi': 'a178d694a567ab72',
    'import lineArt pens hidden layer-1': 'fdf256dfc62fa320',
    'import lineArt pens hidden layer-1 hatch': 'fdf256dfc62fa320',
    'import lineArt layers align top-left fit actual': 'b1835c1aad5caebd',
    'import lineArt layers align top fit actual': '76acdf8354b7c8f1',
    'import lineArt layers align top-right fit actual': '190db89cb511a53c',
    'import lineArt layers align left fit actual': 'fda0a12e3dd99ec4',
    'import lineArt layers align center fit actual': '97aed0920bc3b20d',
    'import lineArt layers align right fit actual': 'd95a23f5205b24e1',
    'import lineArt layers align bottom-left fit actual': '76bf30cade891108',
    'import lineArt layers align bottom fit actual': 'cad7c2d0c3470a3f',
    'import lineArt layers align bottom-right fit actual': '944c394149ff926c',
    'import lineArt layers align top-left fit fit rotation 90': '92bb270e9a45a1fa',
    'import lineArt layers align top fit fit rotation 90': '92bb270e9a45a1fa',
    'import lineArt layers align top-right fit fit rotation 90': '92bb270e9a45a1fa',
    'import lineArt layers align left fit fit rotation 90': '24b7fc07585197d8',
    'import lineArt layers align center fit fit rotation 90': '24b7fc07585197d8',
    'import lineArt layers align right fit fit rotation 90': '24b7fc07585197d8',
    'import lineArt layers align bottom-left fit fit rotation 90': '1af245c619347a96',
    'import lineArt layers align bottom fit fit rotation 90': '1af245c619347a96',
    'import lineArt layers align bottom-right fit fit rotation 90': '1af245c619347a96',
    'import lineArt layers hatchSpacing 0.3 fillStyle hatch': '212e6b479168d942',
    'import lineArt layers hatchSpacing 0.3 fillStyle cross': '0b0c80f264995edc',
    'import lineArt layers hatchSpacing 5 fillStyle hatch': '1da24f11f3dd681a',
    'import lineArt layers hatchSpacing 5 fillStyle cross': 'fe6ba2e38c94e6ad',
    'import lineArt layers hatchAngle 0 fillStyle hatch': 'e248fef607825a2d',
    'import lineArt layers hatchAngle 0 fillStyle cross': '7da3f57237e8b84d',
    'import lineArt layers hatchAngle 30 fillStyle hatch': '1660f999a31f0c6c',
    'import lineArt layers hatchAngle 30 fillStyle cross': '2a449c15561e0283',
    'import lineArt layers hatchAngle 90 fillStyle hatch': '8f0792ee158b4978',
    'import lineArt layers hatchAngle 90 fillStyle cross': 'c2bb3f10fd45391a',
    'import lineArt layers hatchAngle 180 fillStyle hatch': '9d2b600da1d1e2ce',
    'import lineArt layers hatchAngle 180 fillStyle cross': '9481f8ff96bc5ae2',
    'import lineArt layers hidden fill-layer-1 hatch': 'd9ece445010abc93',
    'import lineArt layers hidden fill-layer-1 off': '4dbeba5d0cb9583f',
    'import lineArt layers hidden layers pens hatch': '39ed12229578b5b7',
    'import lineArt layers hidden every layer': 'e3b0c44298fc1c14',
    'import lineArt layers only fill layers': '3348376bb1842bfc',
    'import lineArt layers position 50 turn -30 hatch': '08fc910a60fb4868',
    'import lineArt layers position fit scale hatch': '488d387735e4a7c3',
    'import lineArt layers position hatch no outlines': '5941bd272337dfbe',
    'import lineArt layers border position pens cross': '894f5e074cffda0e',
    'import lineArt layers scalePct 1000': 'e0048100e0db938f',
    'import lineArt warnings hatch': 'cb4d1b6a148dcbdc',
    'import lineArt upper case extension': 'd0f8886c0949ec6e',
    'import lineArt hpgl extension': 'daa33f06e4d3e727',
    'import lineArt bad file': 'e3b0c44298fc1c14',
    'import draft layers hatch coarse': 'false',
    'import draft layers hatch lineArt': '709713aa920fb1af',
    'import messages no file': '["Open an SVG or HPGL file to start."]',
    'import messages no file hatch hidden layer': '["Open an SVG or HPGL file to start."]',
    'import messages shapes': '[]',
    'import messages shapes hatch': '[]',
    'import messages shapes all hidden': '["All layers are hidden."]',
    'import messages layers': '[]',
    'import messages layers hatch': '[]',
    'import messages layers all hidden': '["All layers are hidden."]',
    'import messages px': '[]',
    'import messages px hatch': '[]',
    'import messages px all hidden': '["All layers are hidden."]',
    'import messages pens': '["Ignored HPGL commands: LB, VS, CI."]',
    'import messages pens hatch': '["Ignored HPGL commands: LB, VS, CI."]',
    'import messages pens all hidden': '["Ignored HPGL commands: LB, VS, CI.","All layers are hidden."]',
    'import messages outline layers hidden hatch': '[]',
    'import messages warnings':
        '["Non-uniform viewBox scaling; preserveAspectRatio is ignored.","Nested <svg> viewBox ignored.","2 text element(s) skipped \u2014 convert text to paths in your editor.","1 <image> element(s) skipped.","1 <use> element(s) skipped.","1 <path> element(s) with unreadable data skipped."]',
    'import messages warnings hatch':
        '["Non-uniform viewBox scaling; preserveAspectRatio is ignored.","Nested <svg> viewBox ignored.","2 text element(s) skipped \u2014 convert text to paths in your editor.","1 <image> element(s) skipped.","1 <use> element(s) skipped.","1 <path> element(s) with unreadable data skipped.","This SVG contains gradients, patterns, clipping, masks or CSS stylesheets that the import does not apply."]',
    'import messages warnings all hidden':
        '["Non-uniform viewBox scaling; preserveAspectRatio is ignored.","Nested <svg> viewBox ignored.","2 text element(s) skipped \u2014 convert text to paths in your editor.","1 <image> element(s) skipped.","1 <use> element(s) skipped.","1 <path> element(s) with unreadable data skipped.","All layers are hidden."]',
    'import messages svg empty text': '[{"text":"This file is not a readable SVG.","tone":"error"}]',
    'import messages svg broken': '[{"text":"This file is not a readable SVG.","tone":"error"}]',
    'import messages svg other root': '[{"text":"This file is not a readable SVG.","tone":"error"}]',
    'import messages svg no shapes': '["No drawable shapes found."]',
    'import messages plt binary': '[{"text":"This file is not readable HPGL.","tone":"error"}]',
    'import messages plt no command': '[{"text":"This file is not readable HPGL.","tone":"error"}]',
    'import messages plt no lines': '["No drawable shapes found."]',
    'import messages plt many other commands': '["Ignored HPGL commands: AA, AB, AC, AD, AE, AF, AG, AH and 2 more."]',
    'import messages other type': '[{"text":"Unsupported file type: .png (use SVG or HPGL).","tone":"error"}]',
    'import messages no extension': '[{"text":"Unsupported file type (use SVG or HPGL).","tone":"error"}]',
    'import messages unreadable': '[{"text":"Could not read a.plt.","tone":"error"}]',
    'import options no file': '{"hiddenLayers":[],"layerPens":[]}',
    'import options bad file': '{"hiddenLayers":[],"layerPens":[]}',
    'import options shapes':
        '{"hiddenLayers":[{"value":"layer-1","label":"#112233 (10)"},{"value":"layer-2","label":"#abcdef (1)"},{"value":"layer-3","label":"red (2)"},{"value":"layer-4","label":"No stroke (1)"},{"value":"layer-5","label":"blue (3)"},{"value":"layer-6","label":"#00ff00 (1)"}],"layerPens":[{"value":"layer-1","label":"#112233 (10)","defaultPen":1},{"value":"layer-2","label":"#abcdef (1)","defaultPen":1},{"value":"layer-3","label":"red (2)","defaultPen":1},{"value":"layer-4","label":"No stroke (1)","defaultPen":1},{"value":"layer-5","label":"blue (3)","defaultPen":1},{"value":"layer-6","label":"#00ff00 (1)","defaultPen":1}]}',
    'import options shapes hatch':
        '{"hiddenLayers":[{"value":"layer-1","label":"#112233 (10)"},{"value":"layer-2","label":"#abcdef (1)"},{"value":"layer-3","label":"red (2)"},{"value":"layer-4","label":"No stroke (1)"},{"value":"layer-5","label":"blue (3)"},{"value":"layer-6","label":"#00ff00 (1)"},{"value":"fill-layer-1","label":"Fill #ffcc00 (12)"},{"value":"fill-layer-2","label":"Fill #00aa00 (1)"},{"value":"fill-layer-3","label":"Fill #0000ff (1)"}],"layerPens":[{"value":"layer-1","label":"#112233 (10)","defaultPen":1},{"value":"layer-2","label":"#abcdef (1)","defaultPen":1},{"value":"layer-3","label":"red (2)","defaultPen":1},{"value":"layer-4","label":"No stroke (1)","defaultPen":1},{"value":"layer-5","label":"blue (3)","defaultPen":1},{"value":"layer-6","label":"#00ff00 (1)","defaultPen":1},{"value":"fill-layer-1","label":"Fill #ffcc00 (12)","defaultPen":1},{"value":"fill-layer-2","label":"Fill #00aa00 (1)","defaultPen":1},{"value":"fill-layer-3","label":"Fill #0000ff (1)","defaultPen":1}]}',
    'import options layers':
        '{"hiddenLayers":[{"value":"layer-1","label":"Sky (2)"},{"value":"layer-2","label":"Clouds (1)"},{"value":"layer-3","label":"ground (5)"},{"value":"layer-4","label":"#0000ff (3)"},{"value":"layer-5","label":"No stroke (1)"},{"value":"layer-6","label":"#00cc00 (3)"}],"layerPens":[{"value":"layer-1","label":"Sky (2)","defaultPen":1},{"value":"layer-2","label":"Clouds (1)","defaultPen":1},{"value":"layer-3","label":"ground (5)","defaultPen":1},{"value":"layer-4","label":"#0000ff (3)","defaultPen":1},{"value":"layer-5","label":"No stroke (1)","defaultPen":1},{"value":"layer-6","label":"#00cc00 (3)","defaultPen":1}]}',
    'import options layers hatch':
        '{"hiddenLayers":[{"value":"layer-1","label":"Sky (2)"},{"value":"layer-2","label":"Clouds (1)"},{"value":"layer-3","label":"ground (5)"},{"value":"layer-4","label":"#0000ff (3)"},{"value":"layer-5","label":"No stroke (1)"},{"value":"layer-6","label":"#00cc00 (3)"},{"value":"fill-layer-1","label":"Fill Sky (2)"},{"value":"fill-layer-2","label":"Fill Clouds (1)"},{"value":"fill-layer-3","label":"Fill ground (5)"},{"value":"fill-layer-4","label":"Fill #aa5522 (2)"}],"layerPens":[{"value":"layer-1","label":"Sky (2)","defaultPen":1},{"value":"layer-2","label":"Clouds (1)","defaultPen":1},{"value":"layer-3","label":"ground (5)","defaultPen":1},{"value":"layer-4","label":"#0000ff (3)","defaultPen":1},{"value":"layer-5","label":"No stroke (1)","defaultPen":1},{"value":"layer-6","label":"#00cc00 (3)","defaultPen":1},{"value":"fill-layer-1","label":"Fill Sky (2)","defaultPen":1},{"value":"fill-layer-2","label":"Fill Clouds (1)","defaultPen":1},{"value":"fill-layer-3","label":"Fill ground (5)","defaultPen":1},{"value":"fill-layer-4","label":"Fill #aa5522 (2)","defaultPen":1}]}',
    'import options px':
        '{"hiddenLayers":[{"value":"layer-1","label":"#000000 (1)"},{"value":"layer-2","label":"No stroke (1)"}],"layerPens":[{"value":"layer-1","label":"#000000 (1)","defaultPen":1},{"value":"layer-2","label":"No stroke (1)","defaultPen":1}]}',
    'import options px hatch':
        '{"hiddenLayers":[{"value":"layer-1","label":"#000000 (1)"},{"value":"layer-2","label":"No stroke (1)"},{"value":"fill-layer-1","label":"Fill #ff00ff (1)"},{"value":"fill-layer-2","label":"Fill #00ffff (1)"}],"layerPens":[{"value":"layer-1","label":"#000000 (1)","defaultPen":1},{"value":"layer-2","label":"No stroke (1)","defaultPen":1},{"value":"fill-layer-1","label":"Fill #ff00ff (1)","defaultPen":1},{"value":"fill-layer-2","label":"Fill #00ffff (1)","defaultPen":1}]}',
    'import options pens':
        '{"hiddenLayers":[{"value":"layer-1","label":"Pen 1 (2)"},{"value":"layer-2","label":"Pen 2 (2)"},{"value":"layer-3","label":"Pen 9 (1)"}],"layerPens":[{"value":"layer-1","label":"Pen 1 (2)","defaultPen":1},{"value":"layer-2","label":"Pen 2 (2)","defaultPen":2},{"value":"layer-3","label":"Pen 9 (1)","defaultPen":8}]}',
    'import options pens hatch':
        '{"hiddenLayers":[{"value":"layer-1","label":"Pen 1 (2)"},{"value":"layer-2","label":"Pen 2 (2)"},{"value":"layer-3","label":"Pen 9 (1)"}],"layerPens":[{"value":"layer-1","label":"Pen 1 (2)","defaultPen":1},{"value":"layer-2","label":"Pen 2 (2)","defaultPen":2},{"value":"layer-3","label":"Pen 9 (1)","defaultPen":8}]}',
    'import canvas default': '[{"kind":"scale","label":"Drawing scale","key":"scalePct"}]',
    'import canvas scale': '[{"kind":"scale","label":"Drawing scale","key":"scalePct"}]',
    'import canvas position border 267x180':
        '[{"kind":"scale","label":"Drawing scale","key":"scalePct","center":{"x":143.5,"y":90}}]',
    'import specs': '573767b7c6247d92',
    'import other spec fields': 'file.accept [".svg",".hpgl",".plt",".hpg"]',
    'import fixed in copies': 'placeRotation placeScale placeX placeY',
    'import visible file none fillStyle off fit fit penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file none fillStyle off fit fit penMode single color': '47c6bd50f9b4e21c',
    'import visible file none fillStyle off fit fit penMode multi lineArt': '345be7f3c383b230',
    'import visible file none fillStyle off fit fit penMode multi color': '345be7f3c383b230',
    'import visible file none fillStyle off fit actual penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file none fillStyle off fit actual penMode single color': '47c6bd50f9b4e21c',
    'import visible file none fillStyle off fit actual penMode multi lineArt': '345be7f3c383b230',
    'import visible file none fillStyle off fit actual penMode multi color': '345be7f3c383b230',
    'import visible file none fillStyle off fit scale penMode single lineArt': 'c46c7966fca1f74b',
    'import visible file none fillStyle off fit scale penMode single color': 'c46c7966fca1f74b',
    'import visible file none fillStyle off fit scale penMode multi lineArt': '1525d3b81186dcb0',
    'import visible file none fillStyle off fit scale penMode multi color': '1525d3b81186dcb0',
    'import visible file none fillStyle hatch fit fit penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file none fillStyle hatch fit fit penMode single color': '47c6bd50f9b4e21c',
    'import visible file none fillStyle hatch fit fit penMode multi lineArt': '345be7f3c383b230',
    'import visible file none fillStyle hatch fit fit penMode multi color': '345be7f3c383b230',
    'import visible file none fillStyle hatch fit actual penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file none fillStyle hatch fit actual penMode single color': '47c6bd50f9b4e21c',
    'import visible file none fillStyle hatch fit actual penMode multi lineArt': '345be7f3c383b230',
    'import visible file none fillStyle hatch fit actual penMode multi color': '345be7f3c383b230',
    'import visible file none fillStyle hatch fit scale penMode single lineArt': 'c46c7966fca1f74b',
    'import visible file none fillStyle hatch fit scale penMode single color': 'c46c7966fca1f74b',
    'import visible file none fillStyle hatch fit scale penMode multi lineArt': '1525d3b81186dcb0',
    'import visible file none fillStyle hatch fit scale penMode multi color': '1525d3b81186dcb0',
    'import visible file none fillStyle cross fit fit penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file none fillStyle cross fit fit penMode single color': '47c6bd50f9b4e21c',
    'import visible file none fillStyle cross fit fit penMode multi lineArt': '345be7f3c383b230',
    'import visible file none fillStyle cross fit fit penMode multi color': '345be7f3c383b230',
    'import visible file none fillStyle cross fit actual penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file none fillStyle cross fit actual penMode single color': '47c6bd50f9b4e21c',
    'import visible file none fillStyle cross fit actual penMode multi lineArt': '345be7f3c383b230',
    'import visible file none fillStyle cross fit actual penMode multi color': '345be7f3c383b230',
    'import visible file none fillStyle cross fit scale penMode single lineArt': 'c46c7966fca1f74b',
    'import visible file none fillStyle cross fit scale penMode single color': 'c46c7966fca1f74b',
    'import visible file none fillStyle cross fit scale penMode multi lineArt': '1525d3b81186dcb0',
    'import visible file none fillStyle cross fit scale penMode multi color': '1525d3b81186dcb0',
    'import visible file svg fillStyle off fit fit penMode single lineArt': '5d20a7701d492ba2',
    'import visible file svg fillStyle off fit fit penMode single color': '5d20a7701d492ba2',
    'import visible file svg fillStyle off fit fit penMode multi lineArt': 'd92d8358751e5a4c',
    'import visible file svg fillStyle off fit fit penMode multi color': 'd92d8358751e5a4c',
    'import visible file svg fillStyle off fit actual penMode single lineArt': '5d20a7701d492ba2',
    'import visible file svg fillStyle off fit actual penMode single color': '5d20a7701d492ba2',
    'import visible file svg fillStyle off fit actual penMode multi lineArt': 'd92d8358751e5a4c',
    'import visible file svg fillStyle off fit actual penMode multi color': 'd92d8358751e5a4c',
    'import visible file svg fillStyle off fit scale penMode single lineArt': 'f2f385e3cf2d5906',
    'import visible file svg fillStyle off fit scale penMode single color': 'f2f385e3cf2d5906',
    'import visible file svg fillStyle off fit scale penMode multi lineArt': '2216411574eb0d24',
    'import visible file svg fillStyle off fit scale penMode multi color': '2216411574eb0d24',
    'import visible file svg fillStyle hatch fit fit penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file svg fillStyle hatch fit fit penMode single color': 'b05ee0d904a408e0',
    'import visible file svg fillStyle hatch fit fit penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle hatch fit fit penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle hatch fit actual penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file svg fillStyle hatch fit actual penMode single color': 'b05ee0d904a408e0',
    'import visible file svg fillStyle hatch fit actual penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle hatch fit actual penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle hatch fit scale penMode single lineArt': '99798fe444454ac6',
    'import visible file svg fillStyle hatch fit scale penMode single color': '99798fe444454ac6',
    'import visible file svg fillStyle hatch fit scale penMode multi lineArt': 'e76b6192cf2711d0',
    'import visible file svg fillStyle hatch fit scale penMode multi color': 'e76b6192cf2711d0',
    'import visible file svg fillStyle cross fit fit penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file svg fillStyle cross fit fit penMode single color': 'b05ee0d904a408e0',
    'import visible file svg fillStyle cross fit fit penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle cross fit fit penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle cross fit actual penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file svg fillStyle cross fit actual penMode single color': 'b05ee0d904a408e0',
    'import visible file svg fillStyle cross fit actual penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle cross fit actual penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file svg fillStyle cross fit scale penMode single lineArt': '99798fe444454ac6',
    'import visible file svg fillStyle cross fit scale penMode single color': '99798fe444454ac6',
    'import visible file svg fillStyle cross fit scale penMode multi lineArt': 'e76b6192cf2711d0',
    'import visible file svg fillStyle cross fit scale penMode multi color': 'e76b6192cf2711d0',
    'import visible file SVG fillStyle off fit fit penMode single lineArt': '5d20a7701d492ba2',
    'import visible file SVG fillStyle off fit fit penMode single color': '5d20a7701d492ba2',
    'import visible file SVG fillStyle off fit fit penMode multi lineArt': 'd92d8358751e5a4c',
    'import visible file SVG fillStyle off fit fit penMode multi color': 'd92d8358751e5a4c',
    'import visible file SVG fillStyle off fit actual penMode single lineArt': '5d20a7701d492ba2',
    'import visible file SVG fillStyle off fit actual penMode single color': '5d20a7701d492ba2',
    'import visible file SVG fillStyle off fit actual penMode multi lineArt': 'd92d8358751e5a4c',
    'import visible file SVG fillStyle off fit actual penMode multi color': 'd92d8358751e5a4c',
    'import visible file SVG fillStyle off fit scale penMode single lineArt': 'f2f385e3cf2d5906',
    'import visible file SVG fillStyle off fit scale penMode single color': 'f2f385e3cf2d5906',
    'import visible file SVG fillStyle off fit scale penMode multi lineArt': '2216411574eb0d24',
    'import visible file SVG fillStyle off fit scale penMode multi color': '2216411574eb0d24',
    'import visible file SVG fillStyle hatch fit fit penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle hatch fit fit penMode single color': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle hatch fit fit penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle hatch fit fit penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle hatch fit actual penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle hatch fit actual penMode single color': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle hatch fit actual penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle hatch fit actual penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle hatch fit scale penMode single lineArt': '99798fe444454ac6',
    'import visible file SVG fillStyle hatch fit scale penMode single color': '99798fe444454ac6',
    'import visible file SVG fillStyle hatch fit scale penMode multi lineArt': 'e76b6192cf2711d0',
    'import visible file SVG fillStyle hatch fit scale penMode multi color': 'e76b6192cf2711d0',
    'import visible file SVG fillStyle cross fit fit penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle cross fit fit penMode single color': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle cross fit fit penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle cross fit fit penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle cross fit actual penMode single lineArt': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle cross fit actual penMode single color': 'b05ee0d904a408e0',
    'import visible file SVG fillStyle cross fit actual penMode multi lineArt': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle cross fit actual penMode multi color': 'c2c6ea9b2d78f15f',
    'import visible file SVG fillStyle cross fit scale penMode single lineArt': '99798fe444454ac6',
    'import visible file SVG fillStyle cross fit scale penMode single color': '99798fe444454ac6',
    'import visible file SVG fillStyle cross fit scale penMode multi lineArt': 'e76b6192cf2711d0',
    'import visible file SVG fillStyle cross fit scale penMode multi color': 'e76b6192cf2711d0',
    'import visible file plt fillStyle off fit fit penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle off fit fit penMode single color': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle off fit fit penMode multi lineArt': '345be7f3c383b230',
    'import visible file plt fillStyle off fit fit penMode multi color': '345be7f3c383b230',
    'import visible file plt fillStyle off fit actual penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle off fit actual penMode single color': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle off fit actual penMode multi lineArt': '345be7f3c383b230',
    'import visible file plt fillStyle off fit actual penMode multi color': '345be7f3c383b230',
    'import visible file plt fillStyle off fit scale penMode single lineArt': 'c46c7966fca1f74b',
    'import visible file plt fillStyle off fit scale penMode single color': 'c46c7966fca1f74b',
    'import visible file plt fillStyle off fit scale penMode multi lineArt': '1525d3b81186dcb0',
    'import visible file plt fillStyle off fit scale penMode multi color': '1525d3b81186dcb0',
    'import visible file plt fillStyle hatch fit fit penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle hatch fit fit penMode single color': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle hatch fit fit penMode multi lineArt': '345be7f3c383b230',
    'import visible file plt fillStyle hatch fit fit penMode multi color': '345be7f3c383b230',
    'import visible file plt fillStyle hatch fit actual penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle hatch fit actual penMode single color': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle hatch fit actual penMode multi lineArt': '345be7f3c383b230',
    'import visible file plt fillStyle hatch fit actual penMode multi color': '345be7f3c383b230',
    'import visible file plt fillStyle hatch fit scale penMode single lineArt': 'c46c7966fca1f74b',
    'import visible file plt fillStyle hatch fit scale penMode single color': 'c46c7966fca1f74b',
    'import visible file plt fillStyle hatch fit scale penMode multi lineArt': '1525d3b81186dcb0',
    'import visible file plt fillStyle hatch fit scale penMode multi color': '1525d3b81186dcb0',
    'import visible file plt fillStyle cross fit fit penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle cross fit fit penMode single color': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle cross fit fit penMode multi lineArt': '345be7f3c383b230',
    'import visible file plt fillStyle cross fit fit penMode multi color': '345be7f3c383b230',
    'import visible file plt fillStyle cross fit actual penMode single lineArt': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle cross fit actual penMode single color': '47c6bd50f9b4e21c',
    'import visible file plt fillStyle cross fit actual penMode multi lineArt': '345be7f3c383b230',
    'import visible file plt fillStyle cross fit actual penMode multi color': '345be7f3c383b230',
    'import visible file plt fillStyle cross fit scale penMode single lineArt': 'c46c7966fca1f74b',
    'import visible file plt fillStyle cross fit scale penMode single color': 'c46c7966fca1f74b',
    'import visible file plt fillStyle cross fit scale penMode multi lineArt': '1525d3b81186dcb0',
    'import visible file plt fillStyle cross fit scale penMode multi color': '1525d3b81186dcb0',
}

const KEYS: string[] = [
    'file',
    'fillStyle',
    'hatchSpacing',
    'hatchAngle',
    'drawOutlines',
    'fit',
    'scalePct',
    'rotation',
    'align',
    'hiddenLayers',
    'layerPens',
    'placeRotation',
    'placeScale',
    'placeX',
    'placeY',
    'penMode',
    'pen',
    'borderPen',
    'border',
    'borderInset',
    'borderColor',
]

/** The compiled `prepareDeps`, sorted. */
const DEPS: string[] = ['file', 'fillStyle']

const SVG = 'xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"'

/** Every drawn element, every transform, arcs and all curve commands, in mm with an offset `viewBox`. */
const SHAPES = `<?xml version="1.0"?>
<svg ${SVG} width="120mm" height="90mm" viewBox="-10 -5 240 180" stroke="#123" fill="#fc0">
  <rect x="0" y="0" width="30" height="20"/>
  <rect x="40" y="0" width="30" height="20" rx="6"/>
  <rect x="80" y="0" width="30" height="20" rx="4" ry="40" stroke="#ABCDEF"/>
  <circle cx="15" cy="45" r="14" stroke="red"/>
  <ellipse cx="60" cy="45" rx="25" ry="10" transform="rotate(20 60 45)"/>
  <line x1="100" y1="30" x2="5mm" y2="60" stroke="red"/>
  <polyline points="120,0 130,20 140,0 150,20 160,0" fill="none"/>
  <polygon points="170,0 190,5 200,25 180,30 165,20" stroke="none"/>
  <g transform="translate(120 40) scale(1.5 0.8)">
    <path d="M0 0 C10 -20 30 20 40 0 S70 20 80 0 L80 20 Q60 40 40 20 T0 20 Z"/>
    <g transform="skewX(15) skewY(-5)"><rect x="5" y="40" width="20" height="15" fill="#0a0"/></g>
  </g>
  <path transform="matrix(0.9 0.3 -0.2 1.1 10 80)" d="M0 0 h30 v20 h-30 z m40 0 a12 8 30 1 0 20 10 a12 8 30 0 1 20 10 z l5 5 l0 9"/>
  <path d="M120 120 A30 20 15 0 1 180 130 A30 20 15 1 1 121 125 M200 120 q10 -15 20 0 t-5 30 M205 160" stroke="blue"/>
  <a transform="translate(20) rotate(-10)"><path d="M10 140c20-30 40 30 60 0s20-20 30 0" style="stroke: #0F0; fill: none"/></a>
  <svg x="60" y="100"><circle r="9" cx="12" cy="12" fill="#00f"/></svg>
</svg>`

/** Two Inkscape layers and free elements; fills with a hole, an open path, no stroke, inherited and invisible fills. */
const LAYERS = `<svg ${SVG} width="100mm" height="80mm" viewBox="0 0 100 80">
  <g inkscape:groupmode="layer" inkscape:label="Sky" fill="#08f">
    <rect x="5" y="5" width="40" height="20" stroke="#000"/>
    <circle cx="65" cy="16" r="11" stroke="#f00" fill="#ff0"/>
    <g inkscape:groupmode="layer" inkscape:label="Clouds"><ellipse cx="87" cy="12" rx="8" ry="5"/></g>
  </g>
  <g inkscape:groupmode="layer" id="ground">
    <path fill="#0a0" fill-rule="evenodd" stroke="#000" d="M5 35H45V70H5Z M15 42H35V62H15Z M20 47H30V57H20Z"/>
    <path fill="#0a0" stroke="#000" d="M50 35H70V50H50Z M55 38H65V47H55Z"/>
  </g>
  <path d="M55 72 L60 55 L75 58 L80 72" fill="#A52" stroke="#00f"/>
  <path d="M78 30 h16 v16 h-16 z" fill="#a52"/>
  <rect x="82" y="50" width="12" height="9" fill="none" stroke="#00f"/>
  <rect x="82" y="62" width="12" height="9" fill="#333" fill-opacity="0" stroke="#00f"/>
  <rect x="50" y="74" width="12" height="4" fill="#333" style="opacity: 0" stroke="#0c0"/>
  <rect x="66" y="74" width="12" height="4" fill="url(#g)" stroke="#0c0"/>
  <line x1="5" y1="76" x2="45" y2="74" fill="#333" stroke="#0c0"/>
  <g display="none"><rect x="-50" y="-50" width="300" height="300" fill="#333"/></g>
  <rect x="-50" y="-50" width="300" height="300" style="visibility: hidden"/>
</svg>`

/** No size and no `viewBox`: 96 px per inch. */
const PX = `<svg ${SVG}><path d="M20 30 C60 0 100 60 140 30 L140 90 L20 90 Z" stroke="#000" fill="#f0f"/>
  <rect x="1in" y="2cm" width="50" height="20" fill="#0ff"/></svg>`

/** Skipped elements, bad data, a nested and a stretched `viewBox`, a gradient: one warning each. */
const WARNINGS = `<svg ${SVG} width="100mm" height="50mm" viewBox="0 0 100 100">
  <defs><linearGradient id="g"/></defs>
  <text x="1" y="1">a</text><text x="1" y="9">b</text><image width="5" height="5"/><use href="#g"/>
  <path d="M0 0 L oops" stroke="#000"/>
  <svg viewBox="0 0 10 10"><rect width="10" height="10" stroke="#000"/></svg>
</svg>`

/** A square of 40 m: too large to hatch. */
const HUGE = `<svg ${SVG} width="40000mm" height="40000mm" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`

/** Pens 1, 2, 9 (starts on pen 8) and 0 (draws nothing); absolute and relative moves, dots, a label, other commands. */
const PENS =
    'IN;DF;SP1;PA0,0;PD4000,0,4000,2000;PD0,2000;PU;SP2;PU400,400;PD;PR800,0,0,800;PD-800,0,0,-800;PU;PA2000,1000;PD;PU;' +
    'LBPD0,0;SP5;\x03VS10;CI400;SP9;PU3000,400;PD3600,1600,2600,900;PU;SP0;PU0,0;PD9000,9000;PU;sp1;pu2400,300;pd2400,300;' +
    'PD2800 1700;SP;PD100,100'

const FILES: Record<string, ImportFile> = {
    shapes: { name: 'shapes.svg', text: SHAPES },
    layers: { name: 'layers.svg', text: LAYERS },
    px: { name: 'px.svg', text: PX },
    pens: { name: 'pens.plt', text: PENS },
}
const { shapes, layers, px, pens } = FILES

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

const BIG = { w: 180, h: 267 }
const WIDE = { w: 267, h: 180 }
const ANCHORS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right']

const HATCH = { fillStyle: 'hatch', hatchSpacing: 1.5 }
const CROSS = { fillStyle: 'cross', hatchSpacing: 1.5 }
const BORDER = { border: true, borderInset: 12 }
const PLACE = { placeScale: 200, placeRotation: 45 }
/** Ids of outline layers and of fill layers; the ids that a file lacks do nothing. */
const LAYER_PENS = { 'layer-1': 2, 'layer-2': 3, 'layer-3': 4, 'fill-layer-1': 5, 'fill-layer-2': 6, 'fill-layer-3': 7 }
const EVERY_LAYER = ['', 'fill-'].flatMap((kind) => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${kind}layer-${n}`))

const valuesOf = (over: Values): Values => ({ ...defaultParams(importTool.params), ...over })

/** Every combination of the values of each key, as cases named by their values. */
function product(axes: Record<string, ParamValue[]>): Case[] {
    let out: Values[] = [{}]
    for (const [key, values] of Object.entries(axes)) out = out.flatMap((o) => values.map((v) => ({ ...o, [key]: v })))
    return out.map((over) => ({ name: Object.entries(over).flat().join(' '), over }))
}

/** The cases with a file, named `<file> <case>`. */
const withFile = (id: string, cases: Case[]): Case[] =>
    cases.map((c) => ({ ...c, name: `${id} ${c.name}`, over: { file: FILES[id], ...c.over } }))

const LINE_ART: Case[] = [
    { name: 'no file', over: {} },
    { name: 'no file hatch', over: HATCH },
    ...Object.keys(FILES).flatMap((id) =>
        withFile(id, [
            // the default hatch spacing and angle
            ...product({ fillStyle: ['off', 'hatch', 'cross'], drawOutlines: [true, false] }),
            // a fill layer takes part in the fit, so each fit is tried with Fill off and on
            ...product({ fit: ['fit', 'actual', 'scale'], fillStyle: ['off', 'hatch'], hatchSpacing: [1.5] }),
            ...[{}, HATCH].map((fill, i) => ({
                name: `scalePct 37 ${i === 0 ? 'off' : 'hatch'}`,
                over: { fit: 'scale', scalePct: 37, ...fill },
            })),
            ...product({ rotation: ['0', '90', '180', '270'], fillStyle: ['off', 'cross'], hatchSpacing: [2] }),
            { name: 'position', over: { ...PLACE, placeX: 10, placeY: -5 } },
            { name: 'position cross', over: { ...PLACE, ...CROSS } },
            { name: 'border', over: BORDER },
            { name: 'border hatch', over: { ...BORDER, ...HATCH } },
            { name: '267x180', over: {}, frame: WIDE },
            { name: '267x180 hatch', over: HATCH, frame: WIDE },
            { name: 'layer pens multi', over: { ...HATCH, layerPens: LAYER_PENS, penMode: 'multi' } },
            { name: 'layer pens multi off', over: { layerPens: LAYER_PENS, penMode: 'multi' } },
            { name: 'layer pens single', over: { ...HATCH, layerPens: LAYER_PENS, penMode: 'single', pen: 3 } },
            { name: 'default pens multi', over: { ...HATCH, penMode: 'multi' } },
            { name: 'hidden layer-1', over: { hiddenLayers: ['layer-1'] } },
            { name: 'hidden layer-1 hatch', over: { ...HATCH, hiddenLayers: ['layer-1'] } },
        ])
    ),
    ...withFile('layers', [
        ...product({ align: ANCHORS, fit: ['actual'] }),
        ...product({ align: ANCHORS, fit: ['fit'], rotation: ['90'] }),
        ...product({ hatchSpacing: [0.3, 5], fillStyle: ['hatch', 'cross'] }),
        ...product({ hatchAngle: [0, 30, 90, 180], fillStyle: ['hatch', 'cross'] }),
        { name: 'hidden fill-layer-1 hatch', over: { ...HATCH, hiddenLayers: ['fill-layer-1'] } },
        // the fill layers are not there with Fill off
        { name: 'hidden fill-layer-1 off', over: { hiddenLayers: ['fill-layer-1'] } },
        {
            name: 'hidden layers pens hatch',
            over: {
                ...HATCH,
                hiddenLayers: ['layer-2', 'fill-layer-3', 'no-such-layer'],
                layerPens: LAYER_PENS,
                penMode: 'multi',
            },
        },
        { name: 'hidden every layer', over: { ...HATCH, hiddenLayers: EVERY_LAYER } },
        { name: 'only fill layers', over: { ...HATCH, hiddenLayers: EVERY_LAYER.slice(0, 8) } },
        { name: 'position 50 turn -30 hatch', over: { ...HATCH, placeScale: 50, placeRotation: -30 } },
        { name: 'position fit scale hatch', over: { ...HATCH, ...PLACE, fit: 'scale', scalePct: 60, rotation: '270' } },
        { name: 'position hatch no outlines', over: { ...HATCH, ...PLACE, drawOutlines: false } },
        {
            name: 'border position pens cross',
            over: { ...BORDER, ...PLACE, ...CROSS, layerPens: LAYER_PENS, penMode: 'multi', borderPen: 8 },
        },
        // larger than the sheet: not cut here
        { name: 'scalePct 1000', over: { fit: 'scale', scalePct: 1000 } },
    ]),
    { name: 'warnings hatch', over: { file: { name: 'w.svg', text: WARNINGS }, ...HATCH } },
    { name: 'upper case extension', over: { file: { name: 'PX.SVG', text: PX }, ...HATCH } },
    { name: 'hpgl extension', over: { file: { name: 'pens.HPGL', text: PENS } } },
    { name: 'bad file', over: { file: { name: 'a.png', text: PX } } },
]

const file = (name: string, text: string): Values => ({ file: { name, text } })
const MESSAGES: Case[] = [
    { name: 'no file', over: {} },
    { name: 'no file hatch hidden layer', over: { ...HATCH, hiddenLayers: ['layer-1'] } },
    ...Object.entries(FILES).flatMap(([id, value]): Case[] => [
        { name: id, over: { file: value } },
        { name: `${id} hatch`, over: { file: value, ...HATCH } },
        { name: `${id} all hidden`, over: { file: value, hiddenLayers: EVERY_LAYER } },
    ]),
    // Fill on adds fill layers, which are not hidden
    { name: 'outline layers hidden hatch', over: { file: layers, ...HATCH, hiddenLayers: EVERY_LAYER.slice(0, 8) } },
    { name: 'warnings', over: file('w.svg', WARNINGS) },
    { name: 'warnings hatch', over: { ...file('w.svg', WARNINGS), ...HATCH } },
    { name: 'warnings all hidden', over: { ...file('w.svg', WARNINGS), hiddenLayers: EVERY_LAYER } },
    { name: 'svg empty text', over: file('a.svg', '') },
    { name: 'svg broken', over: file('a.svg', `<svg ${SVG}><g></svg>`) },
    { name: 'svg other root', over: file('a.svg', '<html/>') },
    { name: 'svg no shapes', over: file('a.svg', `<svg ${SVG}/>`) },
    { name: 'plt binary', over: file('a.plt', 'IN;\x00\x01') },
    { name: 'plt no command', over: file('a.plt', 'hello') },
    { name: 'plt no lines', over: file('a.plt', 'IN;SP1;') },
    { name: 'plt many other commands', over: file('a.plt', 'IN;AA;AB;AC;AD;AE;AF;AG;AH;AI;AJ;PU;PD1,1;') },
    { name: 'other type', over: file('photo.png', PX) },
    { name: 'no extension', over: file('README', PX) },
]

/** The values that the `visibleWhen` rules read. */
const SHOWN: Case[] = Object.entries({ none: null, svg: px, SVG: { name: 'PX.SVG', text: PX }, plt: pens }).flatMap(
    ([id, value]) =>
        product({
            fillStyle: ['off', 'hatch', 'cross'],
            fit: ['fit', 'actual', 'scale'],
            penMode: ['single', 'multi'],
        }).map((c) => ({ name: `file ${id} ${c.name}`, over: { file: value, ...c.over } }))
)

describe('import pinned', () => {
    it.each(LINE_ART)('line art: $name', { timeout: 30_000 }, async ({ name, over, frame = BIG }) => {
        const p = valuesOf(over)
        const data = await importTool.prepare!(p, { frame })
        check(`import lineArt ${name}`, hashOf(importTool.lineArt(p, { frame }, data)))
    })

    it('a too large hatch fails in line art, not in prepare', async () => {
        const p = valuesOf({
            file: { name: 'huge.svg', text: HUGE },
            fillStyle: 'hatch',
            hatchSpacing: 0.3,
            fit: 'actual',
        })
        const data = await importTool.prepare!(p, { frame: BIG })
        const lineArt = () => importTool.lineArt(p, { frame: BIG }, data)
        expect(lineArt).toThrow(RangeError)
        expect(lineArt).toThrow(
            /^Hatch is too large or detailed\. Reduce the drawing size or increase hatch spacing\.$/
        )
    })

    it('a draft is the full result', async () => {
        const p = valuesOf({ file: layers, ...HATCH })
        const draft = draftPrepare(() => importTool.prepare!(p, { frame: BIG }))
        const data = await draft.value
        check('import draft layers hatch coarse', String(draft.coarse))
        check('import draft layers hatch lineArt', hashOf(importTool.lineArt(p, { frame: BIG }, data)))
    })

    it.each(MESSAGES)('messages: $name', async ({ name, over }) => {
        const p = valuesOf(over)
        const data = await importTool.prepare!(p, { frame: BIG })
        check(`import messages ${name}`, JSON.stringify(importTool.messages!(p, data)))
    })

    it('message of a file that cannot be read', async () => {
        // not text: reading it throws an error that is not an ImportError
        const text = {
            toString() {
                throw new Error('no text')
            },
        }
        const p = valuesOf(file('a.plt', text as unknown as string))
        const data = await importTool.prepare!(p, { frame: BIG })
        check('import messages unreadable', JSON.stringify(importTool.messages!(p, data)))
        expect(importTool.lineArt(p, { frame: BIG }, data)).toEqual([])
    })

    it.each([
        { name: 'no file', over: {} },
        { name: 'bad file', over: file('a.png', '') },
        ...Object.entries(FILES).flatMap(([id, value]): Case[] => [
            { name: id, over: { file: value } },
            { name: `${id} hatch`, over: { file: value, ...HATCH } },
        ]),
    ] as Case[])('options: $name', async ({ name, over }) => {
        const data = await importTool.prepare!(valuesOf(over), { frame: BIG })
        check(`import options ${name}`, JSON.stringify(importTool.dynamicOptions!(data)))
    })

    it.each([
        { name: 'default', over: {} },
        { name: 'scale', over: { file: shapes, fit: 'scale', scalePct: 37 } },
        { name: 'position border 267x180', over: { ...PLACE, placeX: 10, ...BORDER, fit: 'scale' }, frame: WIDE },
    ] as Case[])('gestures: $name', ({ name, over, frame = BIG }) => {
        check(`import canvas ${name}`, JSON.stringify(importTool.canvas!(valuesOf(over), frame, undefined)))
    })

    it('schema', () => {
        if (!print) expect(Object.keys(importTool.params)).toEqual(KEYS)
    })

    it('schema specs', () => {
        const rows = Object.keys(importTool.params).map((key) => specRow(key, importTool.params[key]))
        check('import specs', sha(JSON.stringify(rows)))
    })

    it('schema fields that specRow leaves out', () => {
        const rows = Object.entries<object>(importTool.params).flatMap(([key, spec]) =>
            Object.entries(spec)
                .filter(([field, value]) => !IN_SPEC_ROW.has(field) && value !== undefined)
                .map(([field, value]) => `${key}.${field} ${JSON.stringify(value)}`)
        )
        check('import other spec fields', rows.sort().join('; '))
        check('import fixed in copies', [...(importTool.fixedInCopies ?? [])].sort().join(' '))
    })

    it('file types', () => {
        expect(importTool.params.file).toMatchObject({ kind: 'file', accept: ['.svg', '.hpgl', '.plt', '.hpg'] })
    })

    it.each(SHOWN.flatMap((c) => (['lineArt', 'color'] as const).map((mode) => ({ ...c, mode }))))(
        'visible: $name $mode',
        ({ name, over, mode }) => {
            const list = visibleParams(importTool.params, valuesOf(over), mode)
            check(`import visible ${name} ${mode}`, sha(JSON.stringify(list)))
        }
    )

    it('fields', () => {
        if (!print) expect([...(importTool.prepareDeps ?? [])].sort()).toEqual(DEPS)
        expect({
            worker: importTool.worker,
            prepareUsesFrame: importTool.prepareUsesFrame,
            gpuPreview: importTool.gpuPreview,
            clipToFrame: importTool.clipToFrame,
            color: typeof importTool.color,
            canvas: typeof importTool.canvas,
            messages: typeof importTool.messages,
            dynamicOptions: typeof importTool.dynamicOptions,
        }).toEqual({
            worker: false,
            prepareUsesFrame: false,
            gpuPreview: false,
            clipToFrame: false,
            color: 'undefined',
            canvas: 'function',
            messages: 'function',
            dynamicOptions: 'function',
        })
    })
})

/** True when a filter (`-t`) left out a test; the timing block is always out in a normal run. */
const filtered = (tasks: readonly RunnerTask[]): boolean =>
    tasks.some((t) => (t.type === 'suite' ? filtered(t.tasks) : t.mode === 'skip' && t.name !== 'timing'))

// After all cases, in any order: a pin without a case fails the file. Only a run of the whole file can tell.
afterAll(({}, file) => {
    if (print) {
        console.log(JSON.stringify(printed, null, 4))
        console.log(JSON.stringify(Object.keys(importTool.params), null, 4))
        console.log(JSON.stringify([...(importTool.prepareDeps ?? [])].sort(), null, 4))
    } else if (!filtered(file.tasks)) {
        expect(Object.keys(printed).sort()).toEqual(Object.keys(PINNED).sort())
    }
})

/** Medians of 5 runs at 180x267, after one run that does not count: `prepare` + `lineArt`. Prints, no assertion. */
it.skipIf(!process.env.LAST_CORES_TIMING)('timing', { timeout: 300_000 }, async () => {
    const frame = BIG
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
        { label: 'layers fill off', over: { file: layers } },
        { label: 'layers cross-hatch', over: { file: layers, fillStyle: 'cross' } },
    ]
    for (const { label, over } of cases) {
        const p = valuesOf(over)
        const art = await median(async () => importTool.lineArt(p, { frame }, await importTool.prepare!(p, { frame })))
        console.log(`LAST_CORES_TIMING import ${label} prepare+lineArt: ${art} ms`)
    }
})
