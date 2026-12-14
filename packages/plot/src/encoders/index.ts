import { hpglEncoder } from './hpgl'
import { UnknownLanguageError, type Encoder } from './types'

export * from './types'
export { hpglEncoder } from './hpgl'

const encoders = new Map<string, Encoder>()

export function registerEncoder(encoder: Encoder): void {
    encoders.set(encoder.language, encoder)
}

export function getEncoder(language: string): Encoder {
    const encoder = encoders.get(language)
    if (!encoder) throw new UnknownLanguageError(`no encoder registered for language '${language}'`)
    return encoder
}

registerEncoder(hpglEncoder)
