import * as THREE from 'three'
import type { TerrainField } from '../../control-panel/map3d/render/terrain-field'
import type { Rect } from '../model/grids'

/** What three.js knows of a texture isn't in its types. */
interface Internals {
  properties: { get(texture: THREE.Texture): { __webglTexture?: WebGLTexture; __version?: number } }
}

const place = new THREE.Vector4()

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }`

/** The same sums as TerrainField.paintNormals. */
const NORMALS = `#version 300 es
precision highp float;
uniform highp sampler2D tHeight;
uniform vec2 scale;
out vec4 color;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(tHeight, 0) - 1;
  float x = texelFetch(tHeight, ivec2(max(at.x - 1, 0), at.y), 0).r - texelFetch(tHeight, ivec2(min(at.x + 1, last.x), at.y), 0).r;
  float z = texelFetch(tHeight, ivec2(at.x, max(at.y - 1, 0)), 0).r - texelFetch(tHeight, ivec2(at.x, min(at.y + 1, last.y)), 0).r;
  // Numbers get rounded down on the other side.
  color = vec4(normalize(vec3(x * scale.x, 1.0, z * scale.y)) * 0.5 + 0.5 - 0.5 / 255.0, 1.0);
}`

/** The same as TerrainField.paintMacro. */
const COLORS = `#version 300 es
precision highp float;
uniform sampler2D tSplat0;
uniform sampler2D tSplat1;
uniform sampler2D tBiome;
uniform float biomeScale;
uniform vec3 layerColors[40];
out vec4 color;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 b = texelFetch(tBiome, min(ivec2(floor(vec2(at) * biomeScale)), textureSize(tBiome, 0) - 1), 0);
  float biomes[5] = float[5](b.r, b.g, b.b, b.a, max(0.0, 1.0 - dot(b, vec4(1.0))));
  vec4 s0 = texelFetch(tSplat0, at, 0);
  vec4 s1 = texelFetch(tSplat1, at, 0);
  float splats[8] = float[8](s0.r, s0.g, s0.b, s0.a, s1.r, s1.g, s1.b, s1.a);
  vec3 sum = vec3(0.0);
  float all = 0.0;
  for (int layer = 0; layer < 8; layer++) {
    if (splats[layer] == 0.0) continue;
    vec3 mine = vec3(0.0);
    for (int k = 0; k < 5; k++) mine += layerColors[layer * 5 + k] * biomes[k];
    sum += mine * splats[layer];
    all += splats[layer];
  }
  vec3 c = all > 0.0 ? sum / all - 0.5 / 255.0 : vec3(0.5);
  // The texture turns it back.
  color = vec4(mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)), 1.0);
}`

interface Pass {
  program: WebGLProgram
  at: (name: string) => WebGLUniformLocation | null
}

/** Works out normals and colors of land that changed on the graphics card. For a large brush that is most of the work, and there it takes no time. */
export class GroundPainter {
  private readonly gl: WebGL2RenderingContext
  private readonly frame: WebGLFramebuffer
  private readonly corners: WebGLVertexArrayObject
  private readonly normals: Pass
  private readonly colors: Pass

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.frame = this.gl.createFramebuffer()!
    this.corners = this.gl.createVertexArray()!
    this.normals = this.passOf(NORMALS)
    this.colors = this.passOf(COLORS)
  }

  private passOf(fragment: string): Pass {
    const { gl } = this
    const program = gl.createProgram()!
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(kind)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    const known = new Map<string, WebGLUniformLocation | null>()
    return {
      program,
      at: (name) => {
        if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name))
        return known.get(name)!
      },
    }
  }

  private known(texture: THREE.Texture) {
    const { __webglTexture, __version } = (this.renderer as unknown as Internals).properties.get(texture)
    return __version === texture.version ? __webglTexture : undefined
  }

  /** Draws some parts of a texture anew. Gives whether it could. */
  private draw(pass: Pass, target: THREE.Texture, sources: [name: string, texture: THREE.Texture][], rects: Rect[], set: () => void) {
    const { gl, renderer } = this
    const to = this.known(target)
    if (!to || sources.some(([, texture]) => !this.known(texture))) return false
    // Told to three.js, which else goes on with what it thinks is set.
    const { state } = renderer
    const last = gl.getParameter(gl.VERTEX_ARRAY_BINDING)
    state.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, to, 0)
    state.useProgram(pass.program)
    gl.bindVertexArray(this.corners)
    state.setBlending(THREE.NoBlending)
    for (const flag of [gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) state.disable(flag)
    state.setScissorTest(false)
    state.buffers.color.setMask(true)
    sources.forEach(([name, texture], i) => {
      state.activeTexture(gl.TEXTURE0 + i)
      state.bindTexture(gl.TEXTURE_2D, this.known(texture)!)
      gl.uniform1i(pass.at(name), i)
    })
    set()
    for (const { x0, z0, x1, z1 } of rects) {
      state.viewport(place.set(x0, z0, x1 - x0 + 1, z1 - z0 + 1))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.bindVertexArray(last)
    renderer.setRenderTarget(renderer.getRenderTarget())
    return true
  }

  paintNormals(field: TerrainField, rects: Rect[]) {
    const { size, heightRes } = field
    const done = this.draw(this.normals, field.normalTexture, [['tHeight', field.heightTexture]], rects, () => this.gl.uniform2f(this.normals.at('scale'), (0.5 * (heightRes - 1)) / size[0], (0.5 * (heightRes - 1)) / size[2]))
    if (done) return
    // Not on the graphics card yet, so all of it goes there from here.
    for (const { x0, z0, x1, z1 } of rects) field.paintNormals(field.normalTexture.image.data as Uint8Array, x0, z0, x1, z1)
    field.normalTexture.needsUpdate = true
  }

  paintColors(field: TerrainField, rects: Rect[]) {
    const { splatTextures, biomeTexture, biomeRes, layerColors } = field
    const macro = field.macroTexture as THREE.DataTexture
    const done = biomeTexture && this.draw(this.colors, macro, [['tSplat0', splatTextures![0]], ['tSplat1', splatTextures![1]], ['tBiome', biomeTexture]], rects, () => {
      this.gl.uniform1f(this.colors.at('biomeScale'), biomeRes / macro.image.width)
      this.gl.uniform3fv(this.colors.at('layerColors'), layerColors)
    })
    if (done) return
    for (const { x0, z0, x1, z1 } of rects) field.paintMacro(macro.image.data as Uint8Array, x0, z0, x1, z1)
    macro.needsUpdate = true
  }

  dispose() {
    const { gl } = this
    gl.deleteFramebuffer(this.frame)
    gl.deleteVertexArray(this.corners)
    gl.deleteProgram(this.normals.program)
    gl.deleteProgram(this.colors.program)
  }
}
