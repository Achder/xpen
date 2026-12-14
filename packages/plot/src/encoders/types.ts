import type { Capabilities } from '@xpen/api-client/types'
import type { Geometry } from '@xpen/vector/geometry'

export interface EncodeOptions {
    capabilities: Capabilities
    // In the profile's speed unit.
    speed?: number
}

export interface Encoder {
    language: string
    encode(device: Geometry, opts: EncodeOptions): string
}

export class UnknownLanguageError extends Error {
    name = 'UnknownLanguageError'
}

export class InvalidGeometryError extends Error {
    name = 'InvalidGeometryError'
}
