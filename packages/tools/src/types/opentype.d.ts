// Minimal declarations for opentype.js 2.x (@types/opentype.js describes v1).
declare module 'opentype.js' {
    export type PathCommand =
        | { type: 'M' | 'L'; x: number; y: number }
        | { type: 'Q'; x1: number; y1: number; x: number; y: number }
        | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
        | { type: 'Z' }

    export interface RenderOptions {
        /** Extra advance after each glyph, in em. */
        letterSpacing?: number
    }

    export interface Path {
        commands: PathCommand[]
    }

    export interface Font {
        unitsPerEm: number
        ascender: number
        descender: number
        getPath(text: string, x: number, y: number, fontSize: number, options?: RenderOptions): Path
        getAdvanceWidth(text: string, fontSize: number, options?: RenderOptions): number
        charToGlyphIndex(char: string): number
    }

    export function parse(buffer: ArrayBuffer): Font
}
