import type { Tool } from '../define'
import type { NodeType } from './types'

/** An existing tool as one source node: it draws what the tool draws, with the same values, frame and data. */
export function coreNode(tool: Tool<any, any>): NodeType<any, any> {
    const { lineArt, color } = tool
    return {
        type: tool.id,
        name: tool.name,
        category: 'source',
        inputs: [],
        output: 'art',
        params: tool.params,
        worker: tool.worker,
        prepareDeps: tool.prepareDeps,
        prepareUsesFrame: tool.prepareUsesFrame,
        clipToFrame: tool.clipToFrame,
        gpuPreview: tool.gpuPreview,
        prepare: tool.prepare,
        canvas: tool.canvas,
        messages: tool.messages,
        dynamicOptions: tool.dynamicOptions,
        lineArt: (p, ctx, _inputs, data) => lineArt(p, ctx, data),
        color: color && ((target, p, ctx, _inputs, data) => color(target, p, ctx, data)),
    }
}
