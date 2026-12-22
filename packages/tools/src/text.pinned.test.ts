import { afterAll, describe, expect, it, type RunnerTask } from 'vitest'
import type { VectorTarget } from '@xpen/vector/types'
import type { ParamValue } from './define'
import { draftPrepare } from './draft'
import { defaultParams, visibleParams } from './params'
import { textTool } from './registry'
import { hashOf, recordColor, sha, specRow } from './test-variants'

/**
 * Hashes of today's behaviour of Text, recorded before its core was split into a chain of smaller nodes. They use the
 * compiled tool of the registry and never look into the prepared data (its shape changes with the split): always
 * `prepare` -> `lineArt` / `color`. A changed hash means the plot output (pens and line order included), the colour
 * calls or the panel changed.
 *
 * To regenerate (never, unless a change is intended): run
 * `PINNED_PRINT=1 mise exec -- pnpm --filter @xpen/tools exec vitest run text.pinned --silent=false`, then paste the
 * printed objects over `PINNED`, `KEYS` and `DEPS`.
 */
const PINNED: Record<string, string> = {
    'text lineArt default': '6cdc9b92aab316ac',
    'text colour default': '22d01c2d7136b887',
    'text lineArt default 100x150': '5d6c3fbd74889fee',
    'text colour default 100x150': '8e535fecb7a3ecf7',
    'text lineArt default 267x180': '5583b78bcf4ccd53',
    'text colour default 267x180': '84900e736be15386',
    'text lineArt headingStyle hatch': '25903a9d3db76933',
    'text colour headingStyle hatch': '22d01c2d7136b887',
    'text lineArt headingStyle cross': '77a6b2daee767e3d',
    'text colour headingStyle cross': '22d01c2d7136b887',
    'text lineArt headingStyle hatchOnly': '93d49306e2a3d925',
    'text colour headingStyle hatchOnly': '22d01c2d7136b887',
    'text lineArt hatch hatchSpacing 0.3': '9b5a8fd325b0c7df',
    'text colour hatch hatchSpacing 0.3': '22d01c2d7136b887',
    'text lineArt hatch hatchSpacing 5': 'b29f8d82fe823566',
    'text colour hatch hatchSpacing 5': '22d01c2d7136b887',
    'text lineArt hatch hatchAngle 0': '4c7fae16d8cb8910',
    'text colour hatch hatchAngle 0': '22d01c2d7136b887',
    'text lineArt hatch hatchAngle 180': '8722afba7bc5402a',
    'text colour hatch hatchAngle 180': '22d01c2d7136b887',
    'text lineArt cross hatchSpacing 0.3': '126f5ced1a4f0b67',
    'text colour cross hatchSpacing 0.3': '22d01c2d7136b887',
    'text lineArt cross hatchSpacing 5': '193477d2653775b3',
    'text colour cross hatchSpacing 5': '22d01c2d7136b887',
    'text lineArt cross hatchAngle 0': '67f2f366f9872eeb',
    'text colour cross hatchAngle 0': '22d01c2d7136b887',
    'text lineArt cross hatchAngle 20': 'f6df3ee28ffd5115',
    'text colour cross hatchAngle 20': '22d01c2d7136b887',
    'text lineArt cross hatchAngle 180': 'f5ec91e4afd1044f',
    'text colour cross hatchAngle 180': '22d01c2d7136b887',
    'text lineArt outline hatchSpacing 0.3 hatchAngle 10': '6cdc9b92aab316ac',
    'text colour outline hatchSpacing 0.3 hatchAngle 10': '22d01c2d7136b887',
    'text lineArt shadow 3 shadowAngle 0': 'c2e05bfd8dd9ea23',
    'text colour shadow 3 shadowAngle 0': 'ed683d9cc3180bc3',
    'text lineArt shadow 3 shadowAngle 45': '79191afe7f5b689a',
    'text colour shadow 3 shadowAngle 45': 'af43b8ce2b3e5a3a',
    'text lineArt shadow 3 shadowAngle 200': '15054bbb79f062f3',
    'text colour shadow 3 shadowAngle 200': '56c15c5f0b446677',
    'text lineArt shadow 8': '06dd3ff915965786',
    'text colour shadow 8': 'f1edb27741b0675b',
    'text lineArt shadow hatch': 'f89b0c9d3a718fe7',
    'text colour shadow hatch': 'af43b8ce2b3e5a3a',
    'text lineArt shadow hatchOnly': 'c7164139c75ab06c',
    'text colour shadow hatchOnly': 'af43b8ce2b3e5a3a',
    'text lineArt shadow cross two rows': '6efa5af5e2494fe2',
    'text colour shadow cross two rows': 'a8415f22aa0d7cdc',
    'text lineArt underline line': '96e67e6a3f13bbe6',
    'text colour underline line': 'e52d73bf122abb45',
    'text lineArt underline double': '232c2b6a92b9b5e5',
    'text colour underline double': '9ec73ca6a538b216',
    'text lineArt underline wave': 'd4c0ce6b7066f082',
    'text colour underline wave': '99c914dffb63ffc3',
    'text lineArt frame box': '961d720e0ab6ef07',
    'text colour frame box': '6808edfeafde4a53',
    'text lineArt frame double': 'e044cd8faf54a211',
    'text colour frame double': 'f65b695703505c02',
    'text lineArt frame brackets': '8376473becddaf31',
    'text colour frame brackets': 'eb7ce39e47512c58',
    'text lineArt box framePadding 0': '8434ba59a0f3368a',
    'text colour box framePadding 0': '52a112fd1b4d4174',
    'text lineArt box framePadding 30': 'cecd8f5a263bd8c6',
    'text colour box framePadding 30': 'bb663f9343af8a0b',
    'text lineArt divider none': 'f5db428d91f7f6f6',
    'text colour divider none': '4b30339d86f149c8',
    'text lineArt divider line': 'e57782fe342a4db8',
    'text colour divider line': '835f0f94fc18cae1',
    'text lineArt divider double': 'b3a393edcbce16a0',
    'text colour divider double': 'b11f66113877dac5',
    'text lineArt divider dots': 'e1ba79d5045c28b6',
    'text colour divider dots': '6036360926982fde',
    'text lineArt divider wave': '9f8331b49594eada',
    'text colour divider wave': '7423ed986e5c6e2a',
    'text lineArt dividerGap 0': 'abbeee4c29b5ecf3',
    'text colour dividerGap 0': 'c7c977ceff3b583c',
    'text lineArt dividerGap 60': 'bf931ff3638bea2c',
    'text colour dividerGap 60': 'd972a475a65453db',
    'text lineArt underline double frame double shadow': '2ca37749c97eadf0',
    'text colour underline double frame double shadow': 'ffa8d4f9a5b9878c',
    'text lineArt underline through descenders': '3cd399c1308db562',
    'text colour underline through descenders': '245e548f283297cd',
    'text lineArt underline two rows': 'b3bc76590b1030b6',
    'text colour underline two rows': '51e8f9b225579e62',
    'text lineArt no divider no decoration body blank': 'a39c57402322a6ec',
    'text colour no divider no decoration body blank': '590e16eba5a8def2',
    'text lineArt width 1.4': 'f9bf750f648fffbe',
    'text colour width 1.4': 'f7d1f39b6cf45909',
    'text lineArt skew 20': 'a5e1b1d7223159ca',
    'text colour skew 20': 'ad223aab38839406',
    'text lineArt taper 0.5': 'd9cce5efb92b051c',
    'text colour taper 0.5': '63e92a2fab2c7a5d',
    'text lineArt waveAmplitude 6': '329bd4aa52e14720',
    'text colour waveAmplitude 6': '4391e629c428ec9b',
    'text lineArt bend 0.6': '49a071727757ea3a',
    'text colour bend 0.6': '60ab9960775f6974',
    'text lineArt rotation -25': '762ea048a0bc07b2',
    'text colour rotation -25': '2a456d425ce9fcfc',
    'text lineArt width 0.3': 'c2098e9ad8c7b23f',
    'text colour width 0.3': '92c359ae777bd328',
    'text lineArt taper -0.5': '69851229d91291eb',
    'text colour taper -0.5': 'af9d4b90430292ae',
    'text lineArt bend -0.6': '6faf5b9ba5d934a5',
    'text colour bend -0.6': '9e88f0cbc6b88779',
    'text lineArt waveAmplitude 6 waveLength 20': 'd3020762b051097d',
    'text colour waveAmplitude 6 waveLength 20': 'd8b3b3d2da15d989',
    'text lineArt warp all': '7e4af938e2cefdbb',
    'text colour warp all': 'a520ead040da2468',
    'text lineArt warp all cross': '30b73953bf8baa40',
    'text colour warp all cross': 'a520ead040da2468',
    'text lineArt warp all every part': '5ff9edb7428f7f7f',
    'text colour warp all every part': 'bbf2dbfe72f7e29e',
    'text lineArt warp all every part hershey': 'd86337059c420baa',
    'text colour warp all every part hershey': 'bb6a6f021efb0278',
    'text lineArt align left': '5e6054e93137bc1c',
    'text colour align left': '9ccf4b7d63cf6afc',
    'text lineArt align right': '4fcfd16185820a6a',
    'text colour align right': '9b22b6c15275dbc5',
    'text lineArt two rows align left': '6b4d120c566134fc',
    'text colour two rows align left': 'c904d4b23060bbf5',
    'text lineArt two rows align center': 'dc7a897b9adbb11c',
    'text colour two rows align center': '7bb93f818122e05e',
    'text lineArt two rows align right': '9f08dc10c6f88c11',
    'text colour two rows align right': 'eb4508cdd29751b4',
    'text lineArt letterSpacing -0.2': 'ae6efa9793596c10',
    'text colour letterSpacing -0.2': 'ca559a8b382f0fef',
    'text lineArt letterSpacing 1': 'e7024d5dbf7d9393',
    'text colour letterSpacing 1': 'f19d8d5b0804b701',
    'text lineArt hershey letterSpacing -0.2': '0b1ff2eec4814920',
    'text colour hershey letterSpacing -0.2': 'daf966a25aee3822',
    'text lineArt hershey letterSpacing 1': '0e70b1f0524382f3',
    'text colour hershey letterSpacing 1': '3b3774b41e3bcca4',
    'text lineArt two rows headingLeading 0.6': '25079df881c60d00',
    'text colour two rows headingLeading 0.6': 'f9d3b3cd84e3e817',
    'text lineArt two rows headingLeading 2': 'edfc520ad10727dc',
    'text colour two rows headingLeading 2': 'abc26573728bf05b',
    'text lineArt headingSize 4': 'bb9d989330210828',
    'text colour headingSize 4': '95a1d49f9a478927',
    'text lineArt headingSize 60': 'e0dba41535df6e0c',
    'text colour headingSize 60': '2bf917a9e0d68aa8',
    'text lineArt bodySize 2': '2b7fcb1f4a9137ad',
    'text colour bodySize 2': '4b9a6de358072000',
    'text lineArt bodySize 12': '5109a008c0684260',
    'text colour bodySize 12': '883c4c3c0f874d8e',
    'text lineArt bodyLeading 0.8': 'a7ddbf138e748737',
    'text colour bodyLeading 0.8': '03e1a24fb727f9b5',
    'text lineArt bodyLeading 3': '56931b52d6acd8b9',
    'text colour bodyLeading 3': '12007d5b1ecf9e2e',
    'text lineArt bodyWidth 0.1': 'bb7a0f0991d52b39',
    'text colour bodyWidth 0.1': '2be4a435038f0f02',
    'text lineArt bodyWidth 1': '78aec9b534212410',
    'text colour bodyWidth 1': 'a87921c8511e349f',
    'text lineArt positions 0': 'c0bc164842a45930',
    'text colour positions 0': 'a501c2c718c6946a',
    'text lineArt positions 1': 'f9667794ac8823cc',
    'text colour positions 1': '96cfa49a7c93bb46',
    'text lineArt positions 0.3 0.6': '85765ff9f4e92c7e',
    'text colour positions 0.3 0.6': 'a52596bbbda072e5',
    'text lineArt body over the heading shadow': '44bba8847eb01c61',
    'text colour body over the heading shadow': '2cb6e219e33dab94',
    'text lineArt hershey heading': 'e2055dbacf638206',
    'text colour hershey heading': '172c969a88a7ba09',
    'text lineArt hershey headingStyle hatch': 'e2055dbacf638206',
    'text colour hershey headingStyle hatch': '172c969a88a7ba09',
    'text lineArt hershey headingStyle cross': 'e2055dbacf638206',
    'text colour hershey headingStyle cross': '172c969a88a7ba09',
    'text lineArt hershey headingStyle hatchOnly': 'e2055dbacf638206',
    'text colour hershey headingStyle hatchOnly': '172c969a88a7ba09',
    'text lineArt hershey hatchOnly shadow': 'e2055dbacf638206',
    'text colour hershey hatchOnly shadow': '172c969a88a7ba09',
    'text lineArt outline body': 'f02ebce9fe4dd647',
    'text colour outline body': '8a79e5a181bd4a1c',
    'text lineArt outline body hershey heading every part': 'c2f8ee29e6672f8a',
    'text colour outline body hershey heading every part': '34cc086989859fdd',
    'text lineArt outline body every part': '005d1c16f7f7033a',
    'text colour outline body every part': '5ad24a6002362e35',
    'text lineArt other fonts': 'bdb41073a878ac3d',
    'text colour other fonts': 'ef542ec510991526',
    'text lineArt heading blank': '027ad61e1a0cb622',
    'text colour heading blank': '09f81dc60d208fb8',
    'text lineArt heading empty outline body': '1a1c1a6c320cd204',
    'text colour heading empty outline body': '34bac6ff6ad2c586',
    'text lineArt body blank': 'aca80cf3129b8890',
    'text colour body blank': '4238c0d43f1da7e9',
    'text lineArt body blank every part': '0feee12b84e55328',
    'text colour body blank every part': '5cc35aba9a615b77',
    'text lineArt both blank': 'e3b0c44298fc1c14',
    'text colour both blank': 'c29f1771011114b8',
    'text lineArt both blank every part': 'e3b0c44298fc1c14',
    'text colour both blank every part': 'c29f1771011114b8',
    'text lineArt body with empty lines': '379de63dd95a8804',
    'text colour body with empty lines': '864ce1a555a39e84',
    'text lineArt heading with an empty row': '477b5b600d1363c6',
    'text colour heading with an empty row': '370f77604fe48c74',
    'text lineArt missing characters': 'ba9b8e2a35d09677',
    'text colour missing characters': '62559ed5b6dee6e2',
    'text lineArt missing characters swapped fonts': '75912160ccfefccd',
    'text colour missing characters swapped fonts': '7f96f9841166f807',
    'text lineArt only missing characters': '41586bbdc5e3796c',
    'text colour only missing characters': 'e92863e2294f354a',
    'text lineArt untrusted text': 'dcc0cb2b7b852ec4',
    'text colour untrusted text': '15346174d5f2288c',
    'text lineArt untrusted text swapped fonts': 'b753d4d877244770',
    'text colour untrusted text swapped fonts': 'df3b2efc49370f6a',
    'text lineArt every part single pen 3': 'fb0a697fd33e3c0c',
    'text colour every part single pen 3': 'd2dd0ed154bdd523',
    'text lineArt every part five pens': '9443a7adf19513e7',
    'text colour every part five pens': 'd2dd0ed154bdd523',
    'text lineArt every part five pens cross': '7c1f6e14f239a857',
    'text colour every part five pens cross': 'd2dd0ed154bdd523',
    'text lineArt every part five pens hatchOnly': 'b6ade3bec331a361',
    'text colour every part five pens hatchOnly': 'd2dd0ed154bdd523',
    'text lineArt every part five pens hershey': '38e21051515740d4',
    'text colour every part five pens hershey': '6574c131daac1108',
    'text lineArt every part equal pens': 'b16be49ec39bffc8',
    'text colour every part equal pens': 'd2dd0ed154bdd523',
    'text lineArt default five pens': '1beff9e9c0241079',
    'text colour default five pens': '22d01c2d7136b887',
    'text lineArt every part 267x180': 'b59a58677485f6c8',
    'text colour every part 267x180': '1bebb588d215f0bf',
    'text lineArt every part 100x150': '62dbb59033ac9428',
    'text colour every part 100x150': '24327d514a4ce95e',
    'text lineArt border': '97c7acee5dcf342c',
    'text colour border': '8b4539eeb591adf6',
    'text lineArt border every part': 'e0ebf7ccc6836bb7',
    'text colour border every part': '737ad60f6127f471',
    'text lineArt upper case': 'a3efeb744be33a4f',
    'text colour upper case': '88fb4dddee5a9944',
    'text lineArt five colours': 'a3efeb744be33a4f',
    'text colour five colours': '3f8c7cfc66f29904',
    'text lineArt five colours swapped fonts': 'c2f8ee29e6672f8a',
    'text colour five colours swapped fonts': '81d2744869f1257f',
    'text lineArt strokeWidth 0.1': '6cdc9b92aab316ac',
    'text colour strokeWidth 0.1': 'c4f3911657b12b82',
    'text lineArt strokeWidth 2': '6cdc9b92aab316ac',
    'text colour strokeWidth 2': 'e414d1bb7034ca4b',
    'text lineArt hershey strokeWidth 0.1': 'a7d5d24335e3b085',
    'text colour hershey strokeWidth 0.1': '93582121e5a7a4a1',
    'text lineArt hershey strokeWidth 2': 'a7d5d24335e3b085',
    'text colour hershey strokeWidth 2': '65aa4f5f3d7fc3fe',
    'text lineArt strokeWidth 2 100x150': '5d6c3fbd74889fee',
    'text colour strokeWidth 2 100x150': 'e7f8b792f2815dc1',
    'text draft default coarse': 'false',
    'text draft default lineArt': '6cdc9b92aab316ac',
    'text draft default colour': '22d01c2d7136b887',
    'text draft shadow coarse': 'true',
    'text draft shadow lineArt': 'eecd99f25a7ef129',
    'text draft shadow colour': 'af43b8ce2b3e5a3a',
    'text draft shadow hatch coarse': 'true',
    'text draft shadow hatch lineArt': 'c83b14a3b0b9c985',
    'text draft shadow hatch colour': 'af43b8ce2b3e5a3a',
    'text draft hatch coarse': 'false',
    'text draft hatch lineArt': '25903a9d3db76933',
    'text draft hatch colour': '22d01c2d7136b887',
    'text draft hershey shadow coarse': 'false',
    'text draft hershey shadow lineArt': 'e2055dbacf638206',
    'text draft hershey shadow colour': '172c969a88a7ba09',
    'text specs': '5476e6e04c2fc694',
    'text other spec fields': 'body.multiline true; heading.multiline true',
    'text fixed in copies': '',
    'text visible penMode single headingFont abril-fatface headingStyle outline shadow 0 lineArt': 'e43a6481b6d87d40',
    'text visible penMode single headingFont abril-fatface headingStyle outline shadow 0 color': '770eb951f2cb4772',
    'text visible penMode single headingFont abril-fatface headingStyle outline shadow 2 lineArt': 'cf934d1cec9551a1',
    'text visible penMode single headingFont abril-fatface headingStyle outline shadow 2 color': '2d41e0a0a05bddec',
    'text visible penMode single headingFont abril-fatface headingStyle hatch shadow 0 lineArt': 'a5d77b61fa6b8387',
    'text visible penMode single headingFont abril-fatface headingStyle hatch shadow 0 color': '5d3a1e755401abad',
    'text visible penMode single headingFont abril-fatface headingStyle hatch shadow 2 lineArt': 'cf570fbd856617d9',
    'text visible penMode single headingFont abril-fatface headingStyle hatch shadow 2 color': '7d765d3288389212',
    'text visible penMode single headingFont abril-fatface headingStyle cross shadow 0 lineArt': 'a5d77b61fa6b8387',
    'text visible penMode single headingFont abril-fatface headingStyle cross shadow 0 color': '5d3a1e755401abad',
    'text visible penMode single headingFont abril-fatface headingStyle cross shadow 2 lineArt': 'cf570fbd856617d9',
    'text visible penMode single headingFont abril-fatface headingStyle cross shadow 2 color': '7d765d3288389212',
    'text visible penMode single headingFont abril-fatface headingStyle hatchOnly shadow 0 lineArt': 'a5d77b61fa6b8387',
    'text visible penMode single headingFont abril-fatface headingStyle hatchOnly shadow 0 color': '5d3a1e755401abad',
    'text visible penMode single headingFont abril-fatface headingStyle hatchOnly shadow 2 lineArt': 'cf570fbd856617d9',
    'text visible penMode single headingFont abril-fatface headingStyle hatchOnly shadow 2 color': '7d765d3288389212',
    'text visible penMode single headingFont futural headingStyle outline shadow 0 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle outline shadow 0 color': '830ad3069b7f5cdb',
    'text visible penMode single headingFont futural headingStyle outline shadow 2 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle outline shadow 2 color': '830ad3069b7f5cdb',
    'text visible penMode single headingFont futural headingStyle hatch shadow 0 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle hatch shadow 0 color': '830ad3069b7f5cdb',
    'text visible penMode single headingFont futural headingStyle hatch shadow 2 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle hatch shadow 2 color': '830ad3069b7f5cdb',
    'text visible penMode single headingFont futural headingStyle cross shadow 0 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle cross shadow 0 color': '830ad3069b7f5cdb',
    'text visible penMode single headingFont futural headingStyle cross shadow 2 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle cross shadow 2 color': '830ad3069b7f5cdb',
    'text visible penMode single headingFont futural headingStyle hatchOnly shadow 0 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle hatchOnly shadow 0 color': '830ad3069b7f5cdb',
    'text visible penMode single headingFont futural headingStyle hatchOnly shadow 2 lineArt': '11e0d98846bffd0b',
    'text visible penMode single headingFont futural headingStyle hatchOnly shadow 2 color': '830ad3069b7f5cdb',
    'text visible penMode multi headingFont abril-fatface headingStyle outline shadow 0 lineArt': 'a41dc6245d5f7bbf',
    'text visible penMode multi headingFont abril-fatface headingStyle outline shadow 0 color': 'e0cd322aee378df6',
    'text visible penMode multi headingFont abril-fatface headingStyle outline shadow 2 lineArt': 'd14f5fa78c41a484',
    'text visible penMode multi headingFont abril-fatface headingStyle outline shadow 2 color': 'ef2dd84225d6de56',
    'text visible penMode multi headingFont abril-fatface headingStyle hatch shadow 0 lineArt': '97de5890788d0557',
    'text visible penMode multi headingFont abril-fatface headingStyle hatch shadow 0 color': 'eec0b009e1683c11',
    'text visible penMode multi headingFont abril-fatface headingStyle hatch shadow 2 lineArt': '95e0afab576cd5db',
    'text visible penMode multi headingFont abril-fatface headingStyle hatch shadow 2 color': '50897cdcda1faafd',
    'text visible penMode multi headingFont abril-fatface headingStyle cross shadow 0 lineArt': '97de5890788d0557',
    'text visible penMode multi headingFont abril-fatface headingStyle cross shadow 0 color': 'eec0b009e1683c11',
    'text visible penMode multi headingFont abril-fatface headingStyle cross shadow 2 lineArt': '95e0afab576cd5db',
    'text visible penMode multi headingFont abril-fatface headingStyle cross shadow 2 color': '50897cdcda1faafd',
    'text visible penMode multi headingFont abril-fatface headingStyle hatchOnly shadow 0 lineArt': 'fa607c04b65c373b',
    'text visible penMode multi headingFont abril-fatface headingStyle hatchOnly shadow 0 color': 'd2e3e8dc4f9472e4',
    'text visible penMode multi headingFont abril-fatface headingStyle hatchOnly shadow 2 lineArt': '5c3228f3e4f1f424',
    'text visible penMode multi headingFont abril-fatface headingStyle hatchOnly shadow 2 color': '586ec641c275b992',
    'text visible penMode multi headingFont futural headingStyle outline shadow 0 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle outline shadow 0 color': '5897831bac7676bc',
    'text visible penMode multi headingFont futural headingStyle outline shadow 2 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle outline shadow 2 color': '5897831bac7676bc',
    'text visible penMode multi headingFont futural headingStyle hatch shadow 0 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle hatch shadow 0 color': '5897831bac7676bc',
    'text visible penMode multi headingFont futural headingStyle hatch shadow 2 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle hatch shadow 2 color': '5897831bac7676bc',
    'text visible penMode multi headingFont futural headingStyle cross shadow 0 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle cross shadow 0 color': '5897831bac7676bc',
    'text visible penMode multi headingFont futural headingStyle cross shadow 2 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle cross shadow 2 color': '5897831bac7676bc',
    'text visible penMode multi headingFont futural headingStyle hatchOnly shadow 0 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle hatchOnly shadow 0 color': '5897831bac7676bc',
    'text visible penMode multi headingFont futural headingStyle hatchOnly shadow 2 lineArt': '3355411d33ae3c2b',
    'text visible penMode multi headingFont futural headingStyle hatchOnly shadow 2 color': '5897831bac7676bc',
    'text visible waveAmplitude 0 frame none divider none lineArt': 'a7937b6675556b80',
    'text visible waveAmplitude 0 frame none divider none color': 'da0abd9749c72ac9',
    'text visible waveAmplitude 0 frame none divider line lineArt': 'e43a6481b6d87d40',
    'text visible waveAmplitude 0 frame none divider line color': '770eb951f2cb4772',
    'text visible waveAmplitude 0 frame box divider none lineArt': 'cce93cfc882fee4f',
    'text visible waveAmplitude 0 frame box divider none color': 'a6644329ca39c865',
    'text visible waveAmplitude 0 frame box divider line lineArt': '3396e9620ccdbe18',
    'text visible waveAmplitude 0 frame box divider line color': 'af632b620528fab4',
    'text visible waveAmplitude 5 frame none divider none lineArt': 'acc20b53f13082dc',
    'text visible waveAmplitude 5 frame none divider none color': '0c1e7a29d8c8b834',
    'text visible waveAmplitude 5 frame none divider line lineArt': 'f3897177e37bbdd3',
    'text visible waveAmplitude 5 frame none divider line color': '39fb2268864af562',
    'text visible waveAmplitude 5 frame box divider none lineArt': '87975473991b8ed0',
    'text visible waveAmplitude 5 frame box divider none color': '30e3941ec8b6d9d9',
    'text visible waveAmplitude 5 frame box divider line lineArt': '989e30d0ee93d2f8',
    'text visible waveAmplitude 5 frame box divider line color': 'ea3010bed6c43f58',
    'text canvas default':
        '[{"kind":"rotate","label":"Heading rotation","key":"rotation","sign":1,"center":{"x":90,"y":80.1}},{"kind":"scale","label":"Heading size","key":"headingSize","center":{"x":90,"y":80.1}}]',
    'text canvas heading blank': '[]',
    'text canvas moved':
        '[{"kind":"rotate","label":"Heading rotation","key":"rotation","sign":1,"center":{"x":36,"y":186.89999999999998}},{"kind":"scale","label":"Heading size","key":"headingSize","center":{"x":36,"y":186.89999999999998}}]',
    'text canvas border':
        '[{"kind":"rotate","label":"Heading rotation","key":"rotation","sign":1,"center":{"x":90,"y":84.89999999999999}},{"kind":"scale","label":"Heading size","key":"headingSize","center":{"x":90,"y":84.89999999999999}}]',
    'text canvas border moved 267x180':
        '[{"kind":"rotate","label":"Heading rotation","key":"rotation","sign":1,"center":{"x":60.6,"y":121.19999999999999}},{"kind":"scale","label":"Heading size","key":"headingSize","center":{"x":60.6,"y":121.19999999999999}}]',
    'text messages none': '[]',
    'text messages heading blank': '[]',
    'text messages body blank': '[]',
    'text messages both blank': '["Type a heading or some text."]',
    'text messages missing characters':
        '["Not in the heading font: \u65e5\ud83d\ude00","Not in the text font: \u65e5\ud83d\ude00"]',
    'text messages missing characters swapped fonts':
        '["Not in the heading font: \u65e5\ud83d\ude00","Not in the text font: \u65e5\ud83d\ude00"]',
    'text messages missing characters heading blank': '["Not in the text font: \u65e5\ud83d\ude00"]',
    'text messages untrusted text':
        '["Not in the heading font: \\u0000\\u0007\u202e","Not in the text font: \\u0000\\u0007\\t\\r\u202e"]',
    'text messages untrusted text swapped fonts':
        '["Not in the heading font: \\u0000\\u0007\\t\\r\u202e","Not in the text font: \\u0000\\u0007\u202e"]',
    'text messages heading outside':
        '["Part of the text is outside the frame and is not plotted. Drag it in or make it smaller."]',
    'text messages body outside':
        '["Part of the text is outside the frame and is not plotted. Drag it in or make it smaller."]',
    'text messages decoration outside':
        '["Part of the text is outside the frame and is not plotted. Drag it in or make it smaller."]',
    'text messages near the edge': '[]',
    'text messages near the edge shadow outside':
        '["Part of the text is outside the frame and is not plotted. Drag it in or make it smaller."]',
    'text messages missing characters outside':
        '["Not in the heading font: \u65e5\ud83d\ude00","Not in the text font: \u65e5\ud83d\ude00","Part of the text is outside the frame and is not plotted. Drag it in or make it smaller."]',
    'text messages framed': '[]',
    'text messages framed border outside':
        '["Part of the text is outside the frame and is not plotted. Drag it in or make it smaller."]',
}

const KEYS: string[] = [
    'heading',
    'headingFont',
    'headingSize',
    'letterSpacing',
    'headingLeading',
    'headingStyle',
    'hatchSpacing',
    'hatchAngle',
    'shadow',
    'shadowAngle',
    'width',
    'skew',
    'taper',
    'waveAmplitude',
    'waveLength',
    'bend',
    'rotation',
    'body',
    'bodyFont',
    'bodySize',
    'bodyLeading',
    'bodyWidth',
    'align',
    'headingPosition',
    'bodyPosition',
    'underline',
    'frame',
    'framePadding',
    'divider',
    'dividerGap',
    'background',
    'headingColor',
    'shadowColor',
    'bodyColor',
    'decorationColor',
    'strokeWidth',
    'headingPen',
    'hatchPen',
    'shadowPen',
    'bodyPen',
    'decorationPen',
    'penMode',
    'pen',
    'borderPen',
    'border',
    'borderInset',
    'borderColor',
]

/** The compiled `prepareDeps`, sorted. */
const DEPS: string[] = [
    'align',
    'bend',
    'body',
    'bodyFont',
    'bodyLeading',
    'bodyPosition',
    'bodySize',
    'bodyWidth',
    'border',
    'borderInset',
    'divider',
    'dividerGap',
    'frame',
    'framePadding',
    'hatchAngle',
    'hatchSpacing',
    'heading',
    'headingFont',
    'headingLeading',
    'headingPosition',
    'headingSize',
    'headingStyle',
    'letterSpacing',
    'rotation',
    'shadow',
    'shadowAngle',
    'skew',
    'taper',
    'underline',
    'waveAmplitude',
    'waveLength',
    'width',
]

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

const HATCH = { headingStyle: 'hatch' }
const CROSS = { headingStyle: 'cross' }
const HATCH_ONLY = { headingStyle: 'hatchOnly' }
const SHADOW = { shadow: 3 }
const DECORATED = { underline: 'double', frame: 'box' }
const HERSHEY = { headingFont: 'timesr' }
const OUTLINE_BODY = { bodyFont: 'cal-sans' }
const ROWS = { heading: 'Pen\nPlotter' }
const BOTH_BLANK = { heading: ' \n', body: '' }
const BORDER = { border: true, borderInset: 12 }
/** A small heading 1.8 mm from the left edge. */
const NEAR_EDGE = {
    align: 'left',
    headingSize: 20,
    headingPosition: { x: 0.01, y: 0.3 },
    bodyPosition: { x: 0.1, y: 0.5 },
}
const WARPS: Record<string, number> = {
    width: 1.4,
    skew: 20,
    taper: 0.5,
    waveAmplitude: 6,
    bend: 0.6,
    rotation: -25,
}
/** Five different pens, so a part on the pen of another part shows. */
const FIVE_PENS = { penMode: 'multi', headingPen: 2, hatchPen: 3, shadowPen: 4, bodyPen: 5, decorationPen: 6 }
const EQUAL_PENS = { penMode: 'multi', headingPen: 4, hatchPen: 4, shadowPen: 4, bodyPen: 4, decorationPen: 4 }
/** Every part of the line art: heading, hatch, shadow, body, decoration. */
const ALL_PARTS = { ...HATCH, ...SHADOW, ...DECORATED }
/** Characters that the outline fonts and the Hershey fonts lack. */
const MISSING = { heading: 'Pl\u65e5tt\u{1f600}d', body: 'one \u65e5 two \u{1f600} three' }
const UNTRUSTED = '</svg><script>alert(1)</script>\u0000\u0007\t\r\u202e&amp;"\''

const valuesOf = (over: Values): Values => ({ ...defaultParams(textTool.params), ...over })

/** One case for each value of a key, named `<key> <value>`. */
const each = (key: string, values: ParamValue[], more: Values = {}, prefix = ''): Case[] =>
    values.map((v) => ({ name: `${prefix}${key} ${v}`, over: { ...more, [key]: v } }))

/** Every combination of the values of each key, as cases named by their values. */
function product(axes: Record<string, ParamValue[]>): Case[] {
    let out: Values[] = [{}]
    for (const [key, values] of Object.entries(axes)) out = out.flatMap((o) => values.map((v) => ({ ...o, [key]: v })))
    return out.map((over) => ({ name: Object.entries(over).flat().join(' '), over }))
}

/** Each case is pinned as line art and as colour calls. Frame 180x267 unless a case names another. */
const CASES: Case[] = [
    { name: 'default', over: {} },
    { name: 'default 100x150', over: {}, frame: SMALL },
    { name: 'default 267x180', over: {}, frame: WIDE },
    // style and hatch
    ...each('headingStyle', ['hatch', 'cross', 'hatchOnly']),
    ...each('hatchSpacing', [0.3, 5], HATCH, 'hatch '),
    ...each('hatchAngle', [0, 180], HATCH, 'hatch '),
    ...each('hatchSpacing', [0.3, 5], CROSS, 'cross '),
    ...each('hatchAngle', [0, 20, 180], CROSS, 'cross '),
    // the angle and the spacing do nothing with the style Outline
    { name: 'outline hatchSpacing 0.3 hatchAngle 10', over: { hatchSpacing: 0.3, hatchAngle: 10 } },
    // shadow
    ...each('shadowAngle', [0, 45, 200], SHADOW, 'shadow 3 '),
    { name: 'shadow 8', over: { shadow: 8 } },
    { name: 'shadow hatch', over: { ...SHADOW, ...HATCH } },
    { name: 'shadow hatchOnly', over: { ...SHADOW, ...HATCH_ONLY } },
    { name: 'shadow cross two rows', over: { ...SHADOW, ...CROSS, ...ROWS, headingSize: 25 } },
    // decoration
    ...each('underline', ['line', 'double', 'wave']),
    ...each('frame', ['box', 'double', 'brackets']),
    ...each('framePadding', [0, 30], { frame: 'box' }, 'box '),
    ...each('divider', ['none', 'line', 'double', 'dots', 'wave']),
    ...each('dividerGap', [0, 60]),
    { name: 'underline double frame double shadow', over: { ...SHADOW, underline: 'double', frame: 'double' } },
    { name: 'underline through descenders', over: { heading: 'Typography', headingSize: 28, underline: 'line' } },
    { name: 'underline two rows', over: { ...ROWS, headingSize: 25, underline: 'wave', frame: 'brackets' } },
    { name: 'no divider no decoration body blank', over: { divider: 'none', body: '' } },
    // warp
    ...Object.entries(WARPS).map(([key, v]) => ({ name: `${key} ${v}`, over: { [key]: v } })),
    { name: 'width 0.3', over: { width: 0.3 } },
    { name: 'taper -0.5', over: { taper: -0.5 } },
    { name: 'bend -0.6', over: { bend: -0.6 } },
    { name: 'waveAmplitude 6 waveLength 20', over: { waveAmplitude: 6, waveLength: 20 } },
    { name: 'warp all', over: WARPS },
    { name: 'warp all cross', over: { ...WARPS, ...CROSS } },
    { name: 'warp all every part', over: { ...WARPS, ...ALL_PARTS, ...FIVE_PENS } },
    { name: 'warp all every part hershey', over: { ...WARPS, ...ALL_PARTS, ...HERSHEY, ...FIVE_PENS } },
    // layout
    ...each('align', ['left', 'right']),
    ...each('align', ['left', 'center', 'right'], { ...ROWS, headingSize: 25, underline: 'line' }, 'two rows '),
    ...each('letterSpacing', [-0.2, 1], { headingSize: 20 }),
    ...each('letterSpacing', [-0.2, 1], { headingSize: 20, ...HERSHEY }, 'hershey '),
    ...each('headingLeading', [0.6, 2], { ...ROWS, headingSize: 25 }, 'two rows '),
    ...each('headingSize', [4, 60]),
    ...each('bodySize', [2, 12]),
    ...each('bodyLeading', [0.8, 3]),
    ...each('bodyWidth', [0.1, 1]),
    { name: 'positions 0', over: { headingPosition: { x: 0, y: 0 }, bodyPosition: { x: 0, y: 0 } } },
    { name: 'positions 1', over: { headingPosition: { x: 1, y: 1 }, bodyPosition: { x: 1, y: 1 } } },
    { name: 'positions 0.3 0.6', over: { headingPosition: { x: 0.3, y: 0.6 }, bodyPosition: { x: 0.6, y: 0.2 } } },
    {
        name: 'body over the heading shadow',
        over: { ...SHADOW, ...HATCH, ...DECORATED, bodyPosition: { x: 0.5, y: 0.25 } },
    },
    // texts and fonts
    { name: 'hershey heading', over: HERSHEY },
    ...each('headingStyle', ['hatch', 'cross', 'hatchOnly'], HERSHEY, 'hershey '),
    { name: 'hershey hatchOnly shadow', over: { ...HERSHEY, ...HATCH_ONLY, ...SHADOW } },
    { name: 'outline body', over: OUTLINE_BODY },
    { name: 'outline body hershey heading every part', over: { ...OUTLINE_BODY, ...HERSHEY, ...ALL_PARTS } },
    { name: 'outline body every part', over: { ...OUTLINE_BODY, ...ALL_PARTS, ...FIVE_PENS } },
    { name: 'other fonts', over: { headingFont: 'monoton', bodyFont: 'scripts', headingSize: 25, ...HATCH } },
    { name: 'heading blank', over: { heading: '  \n ', ...ALL_PARTS } },
    { name: 'heading empty outline body', over: { heading: '', ...OUTLINE_BODY } },
    { name: 'body blank', over: { body: ' \n ' } },
    { name: 'body blank every part', over: { body: '', ...ALL_PARTS } },
    { name: 'both blank', over: BOTH_BLANK },
    { name: 'both blank every part', over: { ...BOTH_BLANK, ...ALL_PARTS } },
    { name: 'body with empty lines', over: { body: '\n\nfirst\n\n  second   third  \n\n' } },
    { name: 'heading with an empty row', over: { heading: 'A\n\nB', headingSize: 20, underline: 'line' } },
    { name: 'missing characters', over: MISSING },
    { name: 'missing characters swapped fonts', over: { ...MISSING, ...HERSHEY, ...OUTLINE_BODY } },
    { name: 'only missing characters', over: { heading: '\u65e5', body: '\u65e5', ...ALL_PARTS } },
    { name: 'untrusted text', over: { heading: UNTRUSTED, body: UNTRUSTED, headingSize: 10, ...ALL_PARTS } },
    {
        name: 'untrusted text swapped fonts',
        over: { heading: UNTRUSTED, body: UNTRUSTED, headingSize: 10, ...HERSHEY, ...OUTLINE_BODY, ...ALL_PARTS },
    },
    // pens
    { name: 'every part single pen 3', over: { ...ALL_PARTS, ...FIVE_PENS, penMode: 'single', pen: 3 } },
    { name: 'every part five pens', over: { ...ALL_PARTS, ...FIVE_PENS } },
    { name: 'every part five pens cross', over: { ...ALL_PARTS, ...FIVE_PENS, ...CROSS } },
    { name: 'every part five pens hatchOnly', over: { ...ALL_PARTS, ...FIVE_PENS, ...HATCH_ONLY } },
    { name: 'every part five pens hershey', over: { ...ALL_PARTS, ...FIVE_PENS, ...HERSHEY } },
    { name: 'every part equal pens', over: { ...ALL_PARTS, ...EQUAL_PENS } },
    { name: 'default five pens', over: FIVE_PENS },
    // frames and Border
    { name: 'every part 267x180', over: { ...ALL_PARTS, ...FIVE_PENS }, frame: WIDE },
    { name: 'every part 100x150', over: { ...ALL_PARTS, ...FIVE_PENS }, frame: SMALL },
    { name: 'border', over: BORDER },
    { name: 'border every part', over: { ...BORDER, ...ALL_PARTS, ...FIVE_PENS, borderPen: 7 } },
    // colour params (the line art must not change with them)
    {
        name: 'upper case',
        over: {
            ...ALL_PARTS,
            background: '#F4EFE4',
            headingColor: '#1D2A5B',
            shadowColor: '#E0643C',
            bodyColor: '#2B2B2B',
            decorationColor: '#E0643C',
        },
    },
    {
        name: 'five colours',
        over: {
            ...ALL_PARTS,
            background: '#ffffff',
            headingColor: '#ff0000',
            shadowColor: '#00ff00',
            bodyColor: '#0000ff',
            decorationColor: '#00ffff',
        },
    },
    {
        name: 'five colours swapped fonts',
        over: {
            ...ALL_PARTS,
            ...HERSHEY,
            ...OUTLINE_BODY,
            background: '#ffffff',
            headingColor: '#ff0000',
            shadowColor: '#00ff00',
            bodyColor: '#0000ff',
            decorationColor: '#00ffff',
        },
    },
    ...each('strokeWidth', [0.1, 2]),
    ...each('strokeWidth', [0.1, 2], { ...HERSHEY, ...DECORATED }, 'hershey '),
    { name: 'strokeWidth 2 100x150', over: { strokeWidth: 2 }, frame: SMALL },
]

const DRAFT: Case[] = [
    { name: 'default', over: {} },
    { name: 'shadow', over: SHADOW },
    { name: 'shadow hatch', over: { ...SHADOW, ...HATCH } },
    { name: 'hatch', over: HATCH },
    { name: 'hershey shadow', over: { ...HERSHEY, ...SHADOW } },
]

/** The values that the `visibleWhen` rules read. */
const SHOWN: Case[] = [
    ...product({
        penMode: ['single', 'multi'],
        headingFont: ['abril-fatface', 'futural'],
        headingStyle: ['outline', 'hatch', 'cross', 'hatchOnly'],
        shadow: [0, 2],
    }),
    ...product({ waveAmplitude: [0, 5], frame: ['none', 'box'], divider: ['none', 'line'] }),
]

describe('text pinned', () => {
    it.each(CASES)('line art and colour: $name', async ({ name, over, frame = BIG }) => {
        const p = valuesOf(over)
        const data = await textTool.prepare!(p, { frame })
        check(`text lineArt ${name}`, hashOf(textTool.lineArt(p, { frame }, data)))
        check(`text colour ${name}`, recordColor(textTool, p, { frame }, data))
    })

    it.each(DRAFT)('draft: $name', async ({ name, over }) => {
        const frame = BIG
        const p = valuesOf(over)
        const draft = draftPrepare(() => textTool.prepare!(p, { frame }))
        const data = await draft.value
        check(`text draft ${name} coarse`, String(draft.coarse))
        check(`text draft ${name} lineArt`, hashOf(textTool.lineArt(p, { frame }, data)))
        check(`text draft ${name} colour`, recordColor(textTool, p, { frame }, data))
    })

    it.each([HATCH, CROSS, HATCH_ONLY])('a too large hatch fails in prepare: $headingStyle', async (style) => {
        const p = valuesOf({
            ...style,
            heading: 'Plotted '.repeat(25),
            headingSize: 150,
            hatchSpacing: 0.3,
        })
        expect(p.heading).toHaveLength(200)
        // an async wrapper: a throw and a rejection are the same to the app
        const prepare = async () => textTool.prepare!(p, { frame: BIG })
        await expect(prepare()).rejects.toThrow(
            /^Hatch is too large or detailed\. Reduce the drawing size or increase hatch spacing\.$/
        )
        await expect(prepare()).rejects.toBeInstanceOf(RangeError)
    })

    it.each([
        { name: 'outline heading', over: ALL_PARTS },
        { name: 'hershey heading outline body', over: { ...ALL_PARTS, ...HERSHEY, ...OUTLINE_BODY } },
    ] as Case[])('text reaches a target only as finite numbers: $name', async ({ over }) => {
        const p = valuesOf({ ...over, heading: UNTRUSTED, body: UNTRUSTED })
        const data = await textTool.prepare!(p, { frame: BIG })
        const methods = new Set<string>()
        const numbers: number[] = []
        const strings = new Set<string>()
        const collect = (v: unknown): void => {
            if (typeof v === 'number') numbers.push(v)
            else if (typeof v === 'string') strings.add(v)
            else if (typeof v === 'object' && v !== null) Object.values(v).forEach(collect)
        }
        const target = new Proxy({} as VectorTarget, {
            get:
                (_, method: string) =>
                (...args: unknown[]) => {
                    methods.add(method)
                    collect(args)
                },
        })
        textTool.color!(target, p, { frame: BIG }, data)
        expect([...methods].sort()).toEqual(['path', 'rect'])
        expect([...strings].filter((s) => !/^#[0-9a-f]{6}$/.test(s))).toEqual([])
        for (const l of textTool.lineArt(p, { frame: BIG }, data)) numbers.push(l.pen, ...l.points)
        expect(numbers.length).toBeGreaterThan(1000)
        expect(numbers.every(Number.isFinite)).toBe(true)
    })

    it('schema', () => {
        if (!print) expect(Object.keys(textTool.params)).toEqual(KEYS)
    })

    it('schema specs', () => {
        const rows = Object.keys(textTool.params).map((key) => specRow(key, textTool.params[key]))
        check('text specs', sha(JSON.stringify(rows)))
    })

    it('schema fields that specRow leaves out', () => {
        const rows = Object.entries<object>(textTool.params).flatMap(([key, spec]) =>
            Object.entries(spec)
                .filter(([field, value]) => !IN_SPEC_ROW.has(field) && value !== undefined)
                .map(([field, value]) => `${key}.${field} ${JSON.stringify(value)}`)
        )
        check('text other spec fields', rows.sort().join('; '))
        check('text fixed in copies', [...(textTool.fixedInCopies ?? [])].sort().join(' '))
    })

    it.each(SHOWN.flatMap((c) => (['lineArt', 'color'] as const).map((mode) => ({ ...c, mode }))))(
        'visible: $name $mode',
        ({ name, over, mode }) => {
            const list = visibleParams(textTool.params, valuesOf(over), mode)
            check(`text visible ${name} ${mode}`, sha(JSON.stringify(list)))
        }
    )

    it('fields', () => {
        if (!print) expect([...(textTool.prepareDeps ?? [])].sort()).toEqual(DEPS)
        expect({
            worker: textTool.worker,
            prepareUsesFrame: textTool.prepareUsesFrame,
            gpuPreview: textTool.gpuPreview,
            clipToFrame: textTool.clipToFrame,
            color: typeof textTool.color,
            canvas: typeof textTool.canvas,
            messages: typeof textTool.messages,
            dynamicOptions: typeof textTool.dynamicOptions,
        }).toEqual({
            worker: true,
            prepareUsesFrame: true,
            gpuPreview: false,
            clipToFrame: undefined,
            color: 'function',
            canvas: 'function',
            messages: 'function',
            dynamicOptions: 'undefined',
        })
    })

    it.each([
        { name: 'default', over: {} },
        { name: 'heading blank', over: { heading: ' \n' } },
        {
            name: 'moved',
            over: { headingPosition: { x: 0.2, y: 0.7 }, bodyPosition: { x: 0.9, y: 0.1 }, rotation: 30 },
        },
        { name: 'border', over: BORDER },
        { name: 'border moved 267x180', over: { ...BORDER, headingPosition: { x: 0.2, y: 0.7 } }, frame: WIDE },
    ] as Case[])('gestures: $name', async ({ name, over, frame = BIG }) => {
        const p = valuesOf(over)
        const json = JSON.stringify(textTool.canvas!(p, frame, undefined))
        check(`text canvas ${name}`, json)
        // the gestures do not wait for the data
        expect(JSON.stringify(textTool.canvas!(p, frame, await textTool.prepare!(p, { frame })))).toBe(json)
    })

    it.each([
        { name: 'none', over: {} },
        { name: 'heading blank', over: { heading: '' } },
        { name: 'body blank', over: { body: '' } },
        { name: 'both blank', over: BOTH_BLANK },
        { name: 'missing characters', over: MISSING },
        { name: 'missing characters swapped fonts', over: { ...MISSING, ...HERSHEY, ...OUTLINE_BODY } },
        { name: 'missing characters heading blank', over: { ...MISSING, heading: '' } },
        { name: 'untrusted text', over: { heading: UNTRUSTED, body: UNTRUSTED, headingSize: 8 } },
        {
            name: 'untrusted text swapped fonts',
            over: { heading: UNTRUSTED, body: UNTRUSTED, headingSize: 8, ...HERSHEY, ...OUTLINE_BODY },
        },
        { name: 'heading outside', over: { headingPosition: { x: 0, y: 0.3 } } },
        { name: 'body outside', over: { bodyPosition: { x: 0.5, y: 0.99 } } },
        { name: 'decoration outside', over: { frame: 'box', framePadding: 30 } },
        // inside without the shadow (the pair shows that the shadow alone is outside)
        { name: 'near the edge', over: NEAR_EDGE },
        {
            name: 'near the edge shadow outside',
            over: { ...NEAR_EDGE, shadow: 8, shadowAngle: 180 },
        },
        { name: 'missing characters outside', over: { ...MISSING, headingPosition: { x: 0, y: 0 } } },
        // inside without the border
        { name: 'framed', over: { frame: 'box', framePadding: 12 } },
        { name: 'framed border outside', over: { ...BORDER, frame: 'box', framePadding: 12 } },
    ] as Case[])('messages: $name', async ({ name, over }) => {
        const p = valuesOf(over)
        const data = await textTool.prepare!(p, { frame: BIG })
        check(`text messages ${name}`, JSON.stringify(textTool.messages!(p, data)))
    })
})

/** True when a filter (`-t`) left out a test; the timing block is always out in a normal run. */
const filtered = (tasks: readonly RunnerTask[]): boolean =>
    tasks.some((t) => (t.type === 'suite' ? filtered(t.tasks) : t.mode === 'skip' && t.name !== 'timing'))

// After all cases, in any order: a pin without a case fails the file. Only a run of the whole file can tell.
afterAll(({}, file) => {
    if (print) {
        console.log(JSON.stringify(printed, null, 4))
        console.log(JSON.stringify(Object.keys(textTool.params), null, 4))
        console.log(JSON.stringify([...(textTool.prepareDeps ?? [])].sort(), null, 4))
    } else if (!filtered(file.tasks)) {
        expect(Object.keys(printed).sort()).toEqual(Object.keys(PINNED).sort())
    }
})

/**
 * Medians of 5 runs at 180x267, after one run that does not count: `prepare` + `lineArt`, and `color` on data
 * prepared once, drawn on a target that only counts calls. Prints, no assertion.
 */
it.skipIf(!process.env.LAST_CORES_TIMING)('timing', { timeout: 300_000 }, async () => {
    const frame = BIG
    let calls = 0
    const target = new Proxy({} as VectorTarget, { get: () => () => calls++ })
    const median = async (run: () => unknown) => {
        const times: number[] = []
        for (let i = 0; i < 6; i++) {
            const start = performance.now()
            await run()
            if (i > 0) times.push(performance.now() - start)
        }
        return times.sort((a, b) => a - b)[2].toFixed(3)
    }
    const cases: { label: string; over: Values }[] = [
        { label: 'default', over: {} },
        { label: 'hatch shadow decoration', over: ALL_PARTS },
        { label: 'cross every warp', over: { ...CROSS, ...WARPS } },
    ]
    for (const { label, over } of cases) {
        const p = valuesOf(over)
        const art = await median(async () => textTool.lineArt(p, { frame }, await textTool.prepare!(p, { frame })))
        const data = await textTool.prepare!(p, { frame })
        const colour = await median(() => textTool.color!(target, p, { frame }, data))
        console.log(`LAST_CORES_TIMING text ${label} prepare+lineArt: ${art} ms`)
        console.log(`LAST_CORES_TIMING text ${label} color: ${colour} ms`)
    }
})
