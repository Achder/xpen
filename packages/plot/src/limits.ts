import type { Limits } from '@xpen/api-client/types'
import { PlotRequestError } from './pipeline'

/** Throws PlotRequestError unless every field is finite, xmax > xmin and ymax > ymin. */
export function validateLimits(limits: Limits): void {
    const { xmin, ymin, xmax, ymax } = limits
    if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) {
        throw new PlotRequestError(`limits must be finite, got [${xmin}, ${ymin}, ${xmax}, ${ymax}]`)
    }
    if (!(xmax > xmin && ymax > ymin)) {
        throw new PlotRequestError(
            `limits must have xmax > xmin and ymax > ymin, got [${xmin}, ${ymin}, ${xmax}, ${ymax}]`
        )
    }
}
