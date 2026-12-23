import * as THREE from 'three'
import type { Picture } from '../catalog'
import { isBlockCompressed } from '../unity/texture'
import { createTexture, detectCaps, type GpuCaps } from './gpu-textures'

export interface PictureOptions {
  /** Without it a picture is drawn as if nothing in it was see-through: many keep something else in there. */
  hasAlpha?: boolean
  /** Shows a normal map in its usual colors, also when two of its channels were left out. */
  isNormal?: boolean
  /** Red to alpha, 0 to 1. Multiplied with the picture, as the game does. */
  tint?: [number, number, number, number]
}

const enum Mode {
  Color,
  Gray,
  Normal,
}

const VERTEX = /* glsl */ `
varying vec2 at;
void main() {
  at = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const FRAGMENT = /* glsl */ `
uniform sampler2D source;
uniform vec2 part;
uniform int mode;
uniform bool hasAlpha;
uniform vec4 tint;
varying vec2 at;
void main() {
  vec4 color = texture2D(source, at * part);
  if (mode == 1) {
    color = vec4(color.rrr, 1.0);
  } else if (mode == 2) {
    vec2 slope = vec2(color.r * color.a, color.g) * 2.0 - 1.0;
    color = vec4(vec3(slope, sqrt(max(0.0, 1.0 - dot(slope, slope)))) * 0.5 + 0.5, 1.0);
  }
  if (!hasAlpha) color.a = 1.0;
  color *= tint;
  gl_FragColor = vec4(color.rgb * color.a, color.a);
}`

/** Draws pictures of the game, which only a graphics card can unpack, for use in the page. */
export class PictureRenderer {
  private readonly renderer: THREE.WebGLRenderer
  private readonly caps: GpuCaps
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.Camera()
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { source: { value: null }, part: { value: new THREE.Vector2() }, mode: { value: 0 }, hasAlpha: { value: true }, tint: { value: new THREE.Vector4() } },
    blending: THREE.NoBlending,
    depthTest: false,
  })
  private readonly plane = new THREE.PlaneGeometry(2, 2)

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, depth: false, powerPreference: 'low-power' })
    this.caps = detectCaps(this.renderer)
    const mesh = new THREE.Mesh(this.plane, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  /** The canvas is used again for the next picture, so take what is on it right away. Null when this computer can't show it. */
  draw(picture: Picture, { hasAlpha = true, isNormal = false, tint = [1, 1, 1, 1] }: PictureOptions = {}): HTMLCanvasElement | null {
    const { format, width, height, pixels } = picture
    // Graphics cards only take whole blocks. What sticks out isn't drawn.
    const whole = (size: number) => (isBlockCompressed(format) ? Math.ceil(size / 4) * 4 : size)
    const texture = createTexture(
      { name: '', format, srgb: false, width: whole(width), height: whole(height), fullWidth: width, fullHeight: height, depth: 1, mips: [pixels], wrapU: 1, wrapV: 1 },
      this.caps
    )
    if (!texture) {
      return null
    }
    const isSingle = format === 'BC4' || format === 'R8'
    const { uniforms } = this.material
    uniforms.source.value = texture
    uniforms.part.value.set(width / whole(width), height / whole(height))
    uniforms.mode.value = isSingle ? Mode.Gray : format === 'BC5' || isNormal ? Mode.Normal : Mode.Color
    uniforms.hasAlpha.value = hasAlpha
    uniforms.tint.value.set(...tint)
    this.renderer.setSize(width, height, false)
    this.renderer.render(this.scene, this.camera)
    texture.dispose()
    return this.renderer.domElement
  }

  dispose() {
    this.plane.dispose()
    this.material.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

export const isNormalMap = (path: string) => /(_n|_nrm|_norm|_normal|_normals|normalmap|bumpmap\d*)\.\w+$/.test(path)
