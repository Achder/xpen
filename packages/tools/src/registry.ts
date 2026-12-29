import { withBorder } from './border'
import { withPlacement } from './placement'
import type { Tool } from './define'
import { gridTool as grid } from './grid/grid'
import { importTool as importFile } from './import/tool'
import { squaddleTool as squaddle } from './squaddle/squaddle'
import { swirlyTool as swirly } from './swirly/swirly'
import { wavesTool as waves } from './waves/waves'
import { knotTool as knot } from './knot/knot'
import { displaceTool as displace } from './displace/displace'
import { cityTool as city } from './city/city'
import { fabricTool as fabric } from './fabric/fabric'
import { orbTool as orb } from './orb/orb'
import { blobsTool as blobs } from './blobs/blobs'
import { twistTool as twist } from './twist/twist'
import { wordyTool as wordy } from './wordy/wordy'
import { textTool as text } from './text/text'
import { ribbonTool as ribbon } from './ribbon/ribbon'

// The studio tools: each one with the shared border params (`border.ts`), and the shared Position params
// (`placement.ts`) unless it places its art itself (Text: dragged positions and rotation; City: pan and rotation).
export const gridTool = withBorder(withPlacement(grid))
export const swirlyTool = withBorder(withPlacement(swirly))
export const squaddleTool = withBorder(withPlacement(squaddle))
export const wordyTool = withBorder(withPlacement(wordy))
export const textTool = withBorder(text)
export const wavesTool = withBorder(withPlacement(waves))
export const knotTool = withBorder(withPlacement(knot))
export const displaceTool = withBorder(withPlacement(displace))
export const cityTool = withBorder(city)
export const fabricTool = withBorder(withPlacement(fabric))
export const orbTool = withBorder(withPlacement(orb))
export const blobsTool = withBorder(withPlacement(blobs))
export const twistTool = withBorder(withPlacement(twist))
export const ribbonTool = withBorder(withPlacement(ribbon))
export const importTool = withBorder(withPlacement(importFile))

// Tools are appended here as they are implemented.
export const tools: Tool<any, any>[] = [
    gridTool,
    swirlyTool,
    squaddleTool,
    wordyTool,
    textTool,
    wavesTool,
    knotTool,
    displaceTool,
    cityTool,
    fabricTool,
    orbTool,
    blobsTool,
    twistTool,
    ribbonTool,
    importTool,
]

export function getTool(id: string): Tool<any, any> | undefined {
    return tools.find((t) => t.id === id)
}
