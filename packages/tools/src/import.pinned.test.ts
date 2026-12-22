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
    'import lineArt shapes fillStyle off drawOutlines true': 'c79c1455aa973e3b',
    'import lineArt shapes fillStyle off drawOutlines false': 'c79c1455aa973e3b',
    'import lineArt shapes fillStyle hatch drawOutlines true': '5fdff0b2c2ae985b',
    'import lineArt shapes fillStyle hatch drawOutlines false': '4446fa34dc49133c',
    'import lineArt shapes fillStyle cross drawOutlines true': '918828adf5cc0bb1',
    'import lineArt shapes fillStyle cross drawOutlines false': '3f42c0578d2349f1',
    'import lineArt shapes fit fit fillStyle off hatchSpacing 1.5': 'c79c1455aa973e3b',
    'import lineArt shapes fit fit fillStyle hatch hatchSpacing 1.5': '5de56c6295cc4093',
    'import lineArt shapes fit actual fillStyle off hatchSpacing 1.5': '650560d3bcf01d9f',
    'import lineArt shapes fit actual fillStyle hatch hatchSpacing 1.5': '66b8673c23588221',
    'import lineArt shapes fit scale fillStyle off hatchSpacing 1.5': '650560d3bcf01d9f',
    'import lineArt shapes fit scale fillStyle hatch hatchSpacing 1.5': '66b8673c23588221',
    'import lineArt shapes scalePct 37 off': 'c62dd5af270b8179',
    'import lineArt shapes scalePct 37 hatch': '928c133ce33edce9',
    'import lineArt shapes rotation 0 fillStyle off hatchSpacing 2': 'c79c1455aa973e3b',
    'import lineArt shapes rotation 0 fillStyle cross hatchSpacing 2': '871991629e0a893b',
    'import lineArt shapes rotation 90 fillStyle off hatchSpacing 2': '40fe812c4b35ac81',
    'import lineArt shapes rotation 90 fillStyle cross hatchSpacing 2': '8460d8a12daa9570',
    'import lineArt shapes rotation 180 fillStyle off hatchSpacing 2': '1cbfc05a2f8dc21a',
    'import lineArt shapes rotation 180 fillStyle cross hatchSpacing 2': '076cd8bcd3adee90',
    'import lineArt shapes rotation 270 fillStyle off hatchSpacing 2': '8239e580bfc0b02c',
    'import lineArt shapes rotation 270 fillStyle cross hatchSpacing 2': '59de6ac98ed39e7b',
    'import lineArt shapes position': '18f795229c9268bb',
    'import lineArt shapes position cross': 'e2fce0c04a7c3c4d',
    'import lineArt shapes border': '6579c6f9caa84865',
    'import lineArt shapes border hatch': 'f42cb33fdc99f5ec',
    'import lineArt shapes 267x180': '4e15773709aa7523',
    'import lineArt shapes 267x180 hatch': 'ef38e5750c084d7e',
    'import lineArt shapes layer pens multi': 'c6b55a6878906197',
    'import lineArt shapes layer pens multi off': '57b6b461e4360115',
    'import lineArt shapes layer pens single': '496707a29f37e09c',
    'import lineArt shapes default pens multi': '5de56c6295cc4093',
    'import lineArt shapes hidden layer-1': '35e38554f8774d11',
    'import lineArt shapes hidden layer-1 hatch': '958742d375989c77',
    'import lineArt layers fillStyle off drawOutlines true': '1d618d70020ab423',
    'import lineArt layers fillStyle off drawOutlines false': '1d618d70020ab423',
    'import lineArt layers fillStyle hatch drawOutlines true': '47aeff1df5297451',
    'import lineArt layers fillStyle hatch drawOutlines false': '1835593e811ef631',
    'import lineArt layers fillStyle cross drawOutlines true': '7f4632e268164708',
    'import lineArt layers fillStyle cross drawOutlines false': '0212f3fc2ae1a0d3',
    'import lineArt layers fit fit fillStyle off hatchSpacing 1.5': '1d618d70020ab423',
    'import lineArt layers fit fit fillStyle hatch hatchSpacing 1.5': '92803edba854974c',
    'import lineArt layers fit actual fillStyle off hatchSpacing 1.5': '36953db96ee2e266',
    'import lineArt layers fit actual fillStyle hatch hatchSpacing 1.5': 'ecc0444a7f1cd009',
    'import lineArt layers fit scale fillStyle off hatchSpacing 1.5': '36953db96ee2e266',
    'import lineArt layers fit scale fillStyle hatch hatchSpacing 1.5': 'ecc0444a7f1cd009',
    'import lineArt layers scalePct 37 off': 'd22446feb765ffc4',
    'import lineArt layers scalePct 37 hatch': '9453679db89bd56d',
    'import lineArt layers rotation 0 fillStyle off hatchSpacing 2': '1d618d70020ab423',
    'import lineArt layers rotation 0 fillStyle cross hatchSpacing 2': '685af1786aba6aed',
    'import lineArt layers rotation 90 fillStyle off hatchSpacing 2': '4fcbdfd425563946',
    'import lineArt layers rotation 90 fillStyle cross hatchSpacing 2': '49cd8eff97ec329a',
    'import lineArt layers rotation 180 fillStyle off hatchSpacing 2': '19f4edd4d1f5b1ff',
    'import lineArt layers rotation 180 fillStyle cross hatchSpacing 2': '46455bc0cd64a7dc',
    'import lineArt layers rotation 270 fillStyle off hatchSpacing 2': '1bf23941cc2b3c72',
    'import lineArt layers rotation 270 fillStyle cross hatchSpacing 2': '8d8140b99754dc47',
    'import lineArt layers position': '389269af6536f11d',
    'import lineArt layers position cross': 'c0a1f182c901622b',
    'import lineArt layers border': '4154a7913fa58362',
    'import lineArt layers border hatch': '4c4f7cbec8987aca',
    'import lineArt layers 267x180': 'af7c0a909b67e369',
    'import lineArt layers 267x180 hatch': '2d391ad1752058af',
    'import lineArt layers layer pens multi': '48bd9d1588228359',
    'import lineArt layers layer pens multi off': 'd92b0adfd8c86ac7',
    'import lineArt layers layer pens single': '9c2fd59c9776f365',
    'import lineArt layers default pens multi': '92803edba854974c',
    'import lineArt layers hidden layer-1': 'a11ae97683cac23e',
    'import lineArt layers hidden layer-1 hatch': '852f35e28e47819a',
    'import lineArt px fillStyle off drawOutlines true': '5c2ad75da35f5066',
    'import lineArt px fillStyle off drawOutlines false': '5c2ad75da35f5066',
    'import lineArt px fillStyle hatch drawOutlines true': '472fde91aec75780',
    'import lineArt px fillStyle hatch drawOutlines false': 'aca0fbbd498c34fb',
    'import lineArt px fillStyle cross drawOutlines true': 'ac6afcd4f058fb5f',
    'import lineArt px fillStyle cross drawOutlines false': 'fa3fd0490331cdd3',
    'import lineArt px fit fit fillStyle off hatchSpacing 1.5': '5c2ad75da35f5066',
    'import lineArt px fit fit fillStyle hatch hatchSpacing 1.5': 'b8b17ecb1868f8dc',
    'import lineArt px fit actual fillStyle off hatchSpacing 1.5': '202abc576d0cf962',
    'import lineArt px fit actual fillStyle hatch hatchSpacing 1.5': '459bb3eff1b64ac1',
    'import lineArt px fit scale fillStyle off hatchSpacing 1.5': '202abc576d0cf962',
    'import lineArt px fit scale fillStyle hatch hatchSpacing 1.5': '459bb3eff1b64ac1',
    'import lineArt px scalePct 37 off': '7b6ed064fc94278f',
    'import lineArt px scalePct 37 hatch': 'f76e5b7171bae1e0',
    'import lineArt px rotation 0 fillStyle off hatchSpacing 2': '5c2ad75da35f5066',
    'import lineArt px rotation 0 fillStyle cross hatchSpacing 2': '54facee419f9b5fa',
    'import lineArt px rotation 90 fillStyle off hatchSpacing 2': '71c14f56dbd7528f',
    'import lineArt px rotation 90 fillStyle cross hatchSpacing 2': '512c40dd4cbffc46',
    'import lineArt px rotation 180 fillStyle off hatchSpacing 2': '2a637b6f7c8325ea',
    'import lineArt px rotation 180 fillStyle cross hatchSpacing 2': '6a9b310778ec247d',
    'import lineArt px rotation 270 fillStyle off hatchSpacing 2': '7f579988d2a46d41',
    'import lineArt px rotation 270 fillStyle cross hatchSpacing 2': '8748ae6ab9aa93bd',
    'import lineArt px position': '52f65e108adb560a',
    'import lineArt px position cross': 'd2bf20131f65212d',
    'import lineArt px border': 'e9290446cdd0f46c',
    'import lineArt px border hatch': 'aec0460f5998f583',
    'import lineArt px 267x180': '3d172e936a27ac35',
    'import lineArt px 267x180 hatch': '659b47415caffb02',
    'import lineArt px layer pens multi': 'c4f243dfd46b0524',
    'import lineArt px layer pens multi off': '9ef41b5ed69b998d',
    'import lineArt px layer pens single': '32c3de8726495eac',
    'import lineArt px default pens multi': 'b8b17ecb1868f8dc',
    'import lineArt px hidden layer-1': 'e0738948b8e09eb6',
    'import lineArt px hidden layer-1 hatch': '15f79269da6107e8',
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
    'import lineArt layers align top-left fit actual': 'cddfa43e7b1d7e1a',
    'import lineArt layers align top fit actual': 'd48e13be3b36c72f',
    'import lineArt layers align top-right fit actual': '9326013874ea2add',
    'import lineArt layers align left fit actual': '44519adeda2d0f65',
    'import lineArt layers align center fit actual': '36953db96ee2e266',
    'import lineArt layers align right fit actual': '2d424fc2da9007d6',
    'import lineArt layers align bottom-left fit actual': '595e534be5273943',
    'import lineArt layers align bottom fit actual': '6dbdb2c01b09e326',
    'import lineArt layers align bottom-right fit actual': '31118a949f28b5fe',
    'import lineArt layers align top-left fit fit rotation 90': '3e966514c95a1441',
    'import lineArt layers align top fit fit rotation 90': '3e966514c95a1441',
    'import lineArt layers align top-right fit fit rotation 90': '3e966514c95a1441',
    'import lineArt layers align left fit fit rotation 90': '4fcbdfd425563946',
    'import lineArt layers align center fit fit rotation 90': '4fcbdfd425563946',
    'import lineArt layers align right fit fit rotation 90': '4fcbdfd425563946',
    'import lineArt layers align bottom-left fit fit rotation 90': 'b18e4c6d172efedd',
    'import lineArt layers align bottom fit fit rotation 90': 'b18e4c6d172efedd',
    'import lineArt layers align bottom-right fit fit rotation 90': 'b18e4c6d172efedd',
    'import lineArt layers hatchSpacing 0.3 fillStyle hatch': 'd6ef6f6b4e34c085',
    'import lineArt layers hatchSpacing 0.3 fillStyle cross': '138a3cbbca785b61',
    'import lineArt layers hatchSpacing 5 fillStyle hatch': 'd334aafc4eae6a42',
    'import lineArt layers hatchSpacing 5 fillStyle cross': '60ac2456599a4444',
    'import lineArt layers hatchAngle 0 fillStyle hatch': 'b09814d27caff2f9',
    'import lineArt layers hatchAngle 0 fillStyle cross': '4c0f3887aef8492c',
    'import lineArt layers hatchAngle 30 fillStyle hatch': '26ab963e48a7d749',
    'import lineArt layers hatchAngle 30 fillStyle cross': 'b6be53dcdd104b34',
    'import lineArt layers hatchAngle 90 fillStyle hatch': 'b6b137e7c832dcf9',
    'import lineArt layers hatchAngle 90 fillStyle cross': '0ed6cf706ad2b5e8',
    'import lineArt layers hatchAngle 180 fillStyle hatch': 'db5ed102160b94a2',
    'import lineArt layers hatchAngle 180 fillStyle cross': '141cd3beeda2f766',
    'import lineArt layers hidden fill-layer-1 hatch': '3fc7f7275ff633b8',
    'import lineArt layers hidden fill-layer-1 off': '1d618d70020ab423',
    'import lineArt layers hidden layers pens hatch': '7655fbc4d174359a',
    'import lineArt layers hidden every layer': 'e3b0c44298fc1c14',
    'import lineArt layers only fill layers': '2e92463c2da89fc0',
    'import lineArt layers position 50 turn -30 hatch': '99b9b04f1ca09af2',
    'import lineArt layers position fit scale hatch': '9f887a0a0cd3b246',
    'import lineArt layers position hatch no outlines': '2b8c7245a97dbb88',
    'import lineArt layers border position pens cross': 'fdda61238451d17c',
    'import lineArt layers scalePct 1000': 'fdec7426c0dc9a19',
    'import lineArt warnings hatch': 'cb4d1b6a148dcbdc',
    'import lineArt upper case extension': 'b8b17ecb1868f8dc',
    'import lineArt hpgl extension': 'daa33f06e4d3e727',
    'import lineArt bad file': 'e3b0c44298fc1c14',
    'import draft layers hatch coarse': 'false',
    'import draft layers hatch lineArt': '92803edba854974c',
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
