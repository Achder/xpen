// The WebGL2 target of the color preview: collects a frame's drawing as triangles (`gl-mesh.ts`) and draws them in
// one draw call. Preview only; Export keeps the Canvas 2D and SVG targets.
import type { Rect } from './geometry'
import { createGlMesh, GlMeshError, GRADIENT_WIDTH, VERTEX_FLOATS } from './gl-mesh'
import type { VectorTarget } from './types'

export type GlTarget = VectorTarget & {
    readonly canvas: OffscreenCanvas
    /** Starts a frame drawn at `pxPerMm` device px per mm (the scale of the transform given to `end`). */
    begin(pxPerMm: number): void
    /**
     * Draws what was collected since `begin` on the whole canvas: cleared, clipped to `clip` (device px) and placed by
     * `transform` (an axis-aligned 2D matrix, frame-local mm -> device px). Throws a GlMeshError when the context is
     * lost; the target is unusable then.
     */
    end(clip: Rect | null, transform: [number, number, number, number, number, number]): void
    isLost(): boolean
}

const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 a_pos;
layout(location = 1) in float a_t;
layout(location = 2) in vec4 a_color;
layout(location = 3) in vec2 a_edge;
layout(location = 4) in float a_row;
uniform mat3 u_transform;
uniform vec2 u_size;
out float v_t;
out vec4 v_color;
out vec2 v_edge;
flat out float v_row;
void main() {
    vec2 px = (u_transform * vec3(a_pos, 1.0)).xy;
    gl_Position = vec4(px.x / u_size.x * 2.0 - 1.0, 1.0 - px.y / u_size.y * 2.0, 0.0, 1.0);
    v_t = a_t;
    v_color = a_color;
    v_edge = a_edge;
    v_row = a_row;
}`

// The coverage of a pixel by a stroke from the distances (device px) to its two edges; fills are far inside both.
const FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D u_gradients;
uniform float u_rows;
in float v_t;
in vec4 v_color;
in vec2 v_edge;
flat in float v_row;
out vec4 o_color;
void main() {
    vec2 inside = clamp(v_edge + 0.5, 0.0, 1.0);
    float coverage = clamp(inside.x + inside.y - 1.0, 0.0, 1.0);
    vec4 paint = v_color;
    if (v_row > 0.0) {
        float x = (clamp(v_t, 0.0, 1.0) * ${GRADIENT_WIDTH - 1}.0 + 0.5) / ${GRADIENT_WIDTH}.0;
        paint *= texture(u_gradients, vec2(x, (v_row - 0.5) / u_rows));
    }
    o_color = paint * coverage;
}`

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null
}

/** A WebGL2 target on `canvas` (which then has no other context), or null when WebGL2 is not available. */
export function createGlTarget(canvas: OffscreenCanvas): GlTarget | null {
    let context: WebGL2RenderingContext | null
    try {
        // Multisampling antialiases the fill edges (tested with transferToImageBitmap in the WKWebView worker).
        context = canvas.getContext('webgl2', {
            antialias: true,
            alpha: true,
            premultipliedAlpha: true,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: false,
        })
    } catch {
        return null
    }
    if (!context) return null
    const gl = context
    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
    const program = gl.createProgram()
    if (!vs || !fs || !program) return null
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
    gl.useProgram(program)
    const uTransform = gl.getUniformLocation(program, 'u_transform')
    const uSize = gl.getUniformLocation(program, 'u_size')
    const uRows = gl.getUniformLocation(program, 'u_rows')

    // One vertex array, two buffers and the gradient texture, reused by every frame.
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    const stride = VERTEX_FLOATS * 4
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, stride, 8)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, stride, 12)
    gl.enableVertexAttribArray(3)
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 16)
    gl.enableVertexAttribArray(4)
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 24)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    gl.uniform1i(gl.getUniformLocation(program, 'u_gradients'), 0)

    // Premultiplied colors, painted over what is there.
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)

    let lost = false
    canvas.addEventListener('webglcontextlost', () => (lost = true))
    const mesh = createGlMesh()
    const isLost = () => lost || gl.isContextLost()

    return {
        canvas,
        rect: mesh.rect,
        ellipse: mesh.ellipse,
        path: mesh.path,
        text: mesh.text,
        begin: mesh.begin,
        isLost,

        end(clip, [a, b, c, d, e, f]) {
            if (isLost()) throw new GlMeshError('The WebGL2 context was lost')
            const { width, height } = canvas
            gl.viewport(0, 0, width, height)
            gl.disable(gl.SCISSOR_TEST)
            gl.clear(gl.COLOR_BUFFER_BIT)
            if (clip) {
                // The scissor has whole pixels; GL counts rows from the bottom.
                const x0 = Math.round(clip.x)
                const y0 = Math.round(clip.y)
                const x1 = Math.round(clip.x + clip.w)
                const y1 = Math.round(clip.y + clip.h)
                gl.enable(gl.SCISSOR_TEST)
                gl.scissor(x0, height - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0))
            }
            gl.uniformMatrix3fv(uTransform, false, [a, b, 0, c, d, 0, e, f, 1])
            gl.uniform2f(uSize, width, height)
            gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices(), gl.STREAM_DRAW)
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices(), gl.STREAM_DRAW)
            const rows = mesh.gradientRows()
            if (rows > 0) {
                const texels = mesh.gradientTexels()
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, GRADIENT_WIDTH, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, texels)
                gl.uniform1f(uRows, rows)
            }

            gl.drawElements(gl.TRIANGLES, mesh.indices().length, gl.UNSIGNED_INT, 0)
            if (isLost()) throw new GlMeshError('The WebGL2 context was lost')
        },
    }
}
