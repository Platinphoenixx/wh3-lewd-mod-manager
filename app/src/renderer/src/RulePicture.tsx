import { useEffect, useRef, useState } from 'react'
import type { RuleSide } from '@shared/modrules'
import { t } from './i18n'

/** A texture as the game stores it, drawn by the graphics card, which reads these formats by itself. Formats: DXGI numbers. */
type Dds = { format: number; w: number; h: number; data: Uint8Array }
const VERT = 'attribute vec2 p; varying vec2 u; void main() { u = vec2(p.x, -p.y) * .5 + .5; gl_Position = vec4(p, 0., 1.); }'
const frag = (kind: 'rgb' | 'grey' | 'normal') => `precision mediump float; varying vec2 u; uniform sampler2D s; void main() { vec4 c = texture2D(s, u); ${
  kind === 'grey' ? 'gl_FragColor = vec4(c.rrr, 1.);' : kind === 'normal' ? 'vec2 n = c.rg * 2. - 1.; gl_FragColor = vec4(c.rg, sqrt(max(0., 1. - dot(n, n))) * .5 + .5, 1.);' : 'gl_FragColor = vec4(c.rgb, 1.);'} }`

function draw(canvas: HTMLCanvasElement, d: Dds): boolean {
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true })
  if (!gl) return false
  const f = d.format
  const [ext, format] = f <= 72 ? ['WEBGL_compressed_texture_s3tc', 0x83f1] : f <= 75 ? ['WEBGL_compressed_texture_s3tc', 0x83f2] : f <= 78 ? ['WEBGL_compressed_texture_s3tc', 0x83f3]
    : f <= 81 ? ['EXT_texture_compression_rgtc', 0x8dbb] : f <= 84 ? ['EXT_texture_compression_rgtc', 0x8dbd] : ['EXT_texture_compression_bptc', 0x8e8c]
  if (!gl.getExtension(ext as string)) return false
  canvas.width = d.w
  canvas.height = d.h
  gl.viewport(0, 0, d.w, d.h)
  const program = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag(f >= 79 && f <= 81 ? 'grey' : f >= 82 && f <= 84 ? 'normal' : 'rgb')]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    gl.attachShader(program, s)
  }
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.bindAttribLocation(program, 0, 'p')
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.compressedTexImage2D(gl.TEXTURE_2D, 0, format as number, d.w, d.h, 0, new Uint8Array(d.data))
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  return gl.getError() === gl.NO_ERROR
}

/** One side of a file's preview: its picture, or that there is none to show. */
export function RulePicture({ side, none }: { side: RuleSide; none?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const s = side.shown
  const dds = s && 'dds' in s ? s.dds : null
  useEffect(() => { if (dds && canvas.current) setFailed(!draw(canvas.current, dds)) }, [dds])
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!s || !('png' in s)) return
    const r = new FileReader()
    r.onload = () => setUrl(String(r.result))
    r.readAsDataURL(new Blob([new Uint8Array(s.png)], { type: 'image/png' }))
    return () => { r.onload = null }
  }, [s])
  if (s && 'png' in s) return url ? <img className="rule-pic" src={url} alt="" /> : <span className="rule-pic none" />
  if (dds && !failed) return <canvas className="rule-pic" ref={canvas} />
  return <span className="rule-pic none">{none ?? (s ? t('No preview') : side.size ? t('No preview') : t('Nothing'))}</span>
}
