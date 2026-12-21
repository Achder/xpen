import { borderNode, plotNode } from '../border'
import { cityTool } from '../city/city'
import { displaceTool } from '../displace/displace'
import { fabricTool } from '../fabric/fabric'
import { gridTool } from '../grid/grid'
import { importTool } from '../import/tool'
import { knotTool } from '../knot/knot'
import { orbTool } from '../orb/orb'
import { backgroundNode } from '../nodes/background'
import { hiddenLinesNode } from '../nodes/hidden-lines'
import { rampColoursNode } from '../nodes/ramp-colours'
import { spreadPensNode } from '../nodes/spread-pens'
import { positionNode } from '../placement'
import { ribbonTool } from '../ribbon/ribbon'
import { squaddleShapesNode } from '../squaddle/squaddle'
import { swirlyRingsNode } from '../swirly/swirly'
import { textTool } from '../text/text'
import { twistTool } from '../twist/twist'
import { wavesTool } from '../waves/waves'
import { wordyCopiesNode } from '../wordy/wordy'
import { coreNode } from './core'
import { defineNode, type NodeLookup, type NodeType } from './types'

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

/** The studio tools as source nodes: the node type is the tool id. */
const coreNodes = [
    gridTool,
    textTool,
    wavesTool,
    knotTool,
    displaceTool,
    cityTool,
    fabricTool,
    orbTool,
    twistTool,
    ribbonTool,
    importTool,
].map(coreNode)

/** Every node type, by its permanent `type` name. */
export const nodeTypes = new Map<string, NodeType<any, any, any, any>>(
    [
        plotNode,
        borderNode,
        positionNode,
        mergeNode,
        hiddenLinesNode,
        spreadPensNode,
        rampColoursNode,
        backgroundNode,
        ...coreNodes,
        swirlyRingsNode,
        squaddleShapesNode,
        wordyCopiesNode,
    ].map((t): [string, NodeType<any, any, any, any>] => [t.type, t])
)

export const getNodeType: NodeLookup = (type) => nodeTypes.get(type)
