import { borderNode, plotNode } from '../border'
import { cityColoursNode, cityMapNode, cityPensNode } from '../city/city'
import { displaceColoursNode, liftedRowsNode } from '../displace/displace'
import { clothNode, fabricColoursNode, fabricPensNode } from '../fabric/fabric'
import { gridColoursNode } from '../grid/grid'
import { importNode } from '../import/tool'
import { knotColoursNode, knotPensNode, knotTubeNode } from '../knot/knot'
import { ballSlicesNode, orbColoursNode } from '../orb/orb'
import { backgroundNode } from '../nodes/background'
import { bumpsNode } from '../nodes/bumps'
import { connectRowsNode } from '../nodes/connect-rows'
import { driftNode } from '../nodes/drift'
import { fillBelowNode } from '../nodes/fill-below'
import { bendNode, foldsNode, ripplesNode } from '../nodes/folds'
import { hatchNode } from '../nodes/hatch'
import { hiddenLinesNode } from '../nodes/hidden-lines'
import { hillsNode, warpNode } from '../nodes/hills'
import { joinEdgesNode } from '../nodes/join-edges'
import { joinLinesNode } from '../nodes/join-lines'
import { mathNode, numberNode } from '../nodes/numbers'
import {
    combineNode,
    frequencyNode,
    gradientNode,
    noiseNode,
    octavesNode,
    remapNode,
    rowNoiseNode,
    shiftNode,
    waveNode,
} from '../nodes/patterns'
import { plainBackgroundNode } from '../nodes/plain-background'
import { displacePointsNode, gridLinesNode, gridPointsNode, scalePointsNode } from '../nodes/points'
import { rampColoursNode } from '../nodes/ramp-colours'
import { spreadPensNode } from '../nodes/spread-pens'
import { positionNode } from '../placement'
import { ribbonBandsNode, ribbonColoursNode } from '../ribbon/ribbon'
import { squaddleShapesNode } from '../squaddle/squaddle'
import { swirlyRingsNode } from '../swirly/swirly'
import { textBlocksNode, textColoursNode, textPensNode } from '../text/text'
import { twistColoursNode, twistStackNode } from '../twist/twist'
import { waveColoursNode, waveLinesNode } from '../waves/waves'
import { wordyCopiesNode } from '../wordy/wordy'
import { defineNode, type AnyNodeType, type NodeLookup } from './types'

/** Draws the back art, then the front art over it. */
export const mergeNode = defineNode({
    type: 'merge',
    name: 'Merge',
    category: 'modify',
    inputs: [
        { key: 'back', label: 'Back', type: 'art' },
        { key: 'front', label: 'Front', type: 'art' },
    ],
    output: 'art',
    params: {},
    lineArt: (_p, _ctx, inputs) => [...inputs.back, ...inputs.front],
})

/** Every node type, by its permanent `type` name. */
export const nodeTypes = new Map<string, AnyNodeType>(
    [
        plotNode,
        borderNode,
        positionNode,
        mergeNode,
        hiddenLinesNode,
        spreadPensNode,
        rampColoursNode,
        backgroundNode,
        fillBelowNode,
        connectRowsNode,
        joinLinesNode,
        joinEdgesNode,
        plainBackgroundNode,
        hatchNode,
        importNode,
        noiseNode,
        rowNoiseNode,
        hillsNode,
        foldsNode,
        bumpsNode,
        driftNode,
        waveNode,
        gradientNode,
        octavesNode,
        frequencyNode,
        shiftNode,
        warpNode,
        bendNode,
        ripplesNode,
        combineNode,
        remapNode,
        gridPointsNode,
        displacePointsNode,
        scalePointsNode,
        gridLinesNode,
        numberNode,
        mathNode,
        swirlyRingsNode,
        squaddleShapesNode,
        wordyCopiesNode,
        waveLinesNode,
        waveColoursNode,
        liftedRowsNode,
        displaceColoursNode,
        twistStackNode,
        twistColoursNode,
        ballSlicesNode,
        orbColoursNode,
        knotTubeNode,
        knotPensNode,
        knotColoursNode,
        clothNode,
        fabricPensNode,
        fabricColoursNode,
        gridColoursNode,
        ribbonBandsNode,
        ribbonColoursNode,
        textBlocksNode,
        textPensNode,
        textColoursNode,
        cityMapNode,
        cityPensNode,
        cityColoursNode,
    ].map((t): [string, AnyNodeType] => [t.type, t])
)

export const getNodeType: NodeLookup = (type) => nodeTypes.get(type)
