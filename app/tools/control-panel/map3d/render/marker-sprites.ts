import * as THREE from 'three'

/** All in CSS pixels. */
const PIN = 20
const HEIGHT = 18
const PADDING = 6
const RADIUS = 3
/** Room between things in the picture, so none shows at the edge of another. */
const GAP = 2
const WIDTH = 1024
const FONT_SIZE = 12
/** The picture is drawn this many times its size at most. */
const SHARPEST = 2

const PIN_PATH = 'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0'

const VERTEX = /* glsl */ `
attribute vec4 place;
attribute vec4 part;
attribute float shown;
uniform vec2 view;
varying vec2 vAt;
varying float vShown;
void main() {
  vAt = part.xy + position.xy * part.zw;
  vShown = shown;
  vec2 at = (place.xy + position.xy * place.zw) / view;
  gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
}`

const FRAGMENT = /* glsl */ `
uniform sampler2D picture;
varying vec2 vAt;
varying float vShown;
void main() {
  gl_FragColor = texture2D(picture, vAt) * vShown;
}`

interface Part {
  x: number
  y: number
  width: number
  height: number
}

/** Pins and names, kept in one picture and drawn over the finished frame with a single call, sharp at any render size. */
export class MarkerSprites {
  private names: string[] = []
  private parts: Part[] = []
  private pins: Part[] = []
  private readonly canvas = document.createElement('canvas')
  private texture: THREE.CanvasTexture | null = null
  private isDirty = true
  private sharpness = 1
  private readonly geometry = new THREE.InstancedBufferGeometry()
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { picture: { value: null }, view: { value: new THREE.Vector2(1, 1) } },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: true,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  })
  private readonly mesh = new THREE.Mesh(this.geometry, this.material)
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera()
  private places!: THREE.InstancedBufferAttribute
  private spots!: THREE.InstancedBufferAttribute
  private shown!: THREE.InstancedBufferAttribute
  private count = 0
  private isOnPixels = false

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly container: HTMLElement
  ) {
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3))
    this.geometry.setIndex([0, 1, 2, 0, 2, 3])
    this.makeRoom(64)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
    // Until the page's own font is there the names are in another one.
    void document.fonts?.ready.then(() => (this.isDirty = true))
  }

  setNames(names: string[]) {
    this.names = names
    this.isDirty = true
    this.makeRoom(names.length * 2)
  }

  /** How wide a name is with its background. */
  widthOf(name: number) {
    if (this.isDirty) this.paint()
    return this.parts[name]?.width ?? 0
  }

  private makeRoom(count: number) {
    if (this.places && this.places.count >= count) return
    // Its buffers on the graphics card go with it.
    this.geometry.dispose()
    const make = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage)
    this.places = make(4)
    this.spots = make(4)
    this.shown = make(1)
    this.geometry.setAttribute('place', this.places)
    this.geometry.setAttribute('part', this.spots)
    this.geometry.setAttribute('shown', this.shown)
  }

  private paint() {
    this.isDirty = false
    this.sharpness = Math.min(SHARPEST, window.devicePixelRatio)
    const { canvas, sharpness } = this
    const style = getComputedStyle(this.container)
    const color = (name: string, other: string) => style.getPropertyValue(name).trim() || other
    const context = canvas.getContext('2d')!
    const font = `560 ${FONT_SIZE}px ${style.fontFamily || 'sans-serif'}`
    context.font = font
    this.pins = [0, 1].map((i) => ({ x: i * (PIN + GAP), y: 0, width: PIN, height: PIN }))
    let x = 2 * (PIN + GAP)
    let y = 0
    this.parts = this.names.map((name) => {
      const width = Math.min(WIDTH, Math.ceil(context.measureText(name).width) + PADDING * 2)
      if (x + width > WIDTH) {
        x = 0
        y += PIN + GAP
      }
      const part = { x, y, width, height: HEIGHT }
      x += width + GAP
      return part
    })
    canvas.width = WIDTH * sharpness
    canvas.height = THREE.MathUtils.ceilPowerOfTwo((y + PIN + GAP) * sharpness)
    context.scale(sharpness, sharpness)
    context.font = font
    context.textBaseline = 'middle'
    const background = color('--bg', '#1b1c19')
    this.pins.forEach((pin, i) => {
      context.beginPath()
      context.arc(pin.x + PIN / 2, PIN / 2, PIN / 2 - 0.5, 0, Math.PI * 2)
      context.fillStyle = i ? color('--ember-deep', '#7c8f3a') : background
      context.fill()
      context.strokeStyle = i ? 'transparent' : color('--line-strong', '#55564d')
      context.lineWidth = 1
      context.stroke()
      context.save()
      // The icon is 12 px of a picture that is 24.
      context.translate(pin.x + 4, 4)
      context.scale(0.5, 0.5)
      context.strokeStyle = i ? '#fff' : color('--ember', '#c9d36a')
      context.lineWidth = 2.4
      context.lineCap = context.lineJoin = 'round'
      const icon = new Path2D(PIN_PATH)
      icon.moveTo(15, 10)
      icon.arc(12, 10, 3, 0, Math.PI * 2)
      context.stroke(icon)
      context.restore()
    })
    const text = color('--text', '#e8e6df')
    this.names.forEach((name, i) => {
      const part = this.parts[i]
      context.fillStyle = background
      context.beginPath()
      context.roundRect(part.x, part.y, part.width, part.height, RADIUS)
      context.fill()
      context.fillStyle = text
      context.fillText(name, part.x + PADDING, part.y + HEIGHT / 2 + 0.5, WIDTH - PADDING * 2)
    })
    this.texture?.dispose()
    this.texture = new THREE.CanvasTexture(canvas)
    this.texture.generateMipmaps = false
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.texture.premultiplyAlpha = true
    this.texture.flipY = false
    this.material.uniforms.picture.value = this.texture
  }

  begin(width: number, height: number, isStill: boolean) {
    if (this.isDirty || this.sharpness !== Math.min(SHARPEST, window.devicePixelRatio)) this.paint()
    this.material.uniforms.view.value.set(width, height)
    this.count = 0
    this.isOnPixels = isStill
  }

  private add(part: Part, x: number, y: number, opacity: number) {
    if (!part || this.count >= this.places.count) return
    const { canvas, sharpness } = this
    if (this.isOnPixels) {
      x = Math.round(x * sharpness) / sharpness
      y = Math.round(y * sharpness) / sharpness
    }
    this.places.setXYZW(this.count, x, y, part.width, part.height)
    this.spots.setXYZW(this.count, (part.x * sharpness) / canvas.width, (part.y * sharpness) / canvas.height, (part.width * sharpness) / canvas.width, (part.height * sharpness) / canvas.height)
    this.shown.setX(this.count++, opacity)
  }

  pin(x: number, y: number, opacity: number, isHovered: boolean) {
    this.add(this.pins[isHovered ? 1 : 0], x, y, opacity)
  }

  name(name: number, x: number, y: number, opacity: number) {
    this.add(this.parts[name], x, y, opacity)
  }

  /** Draws what was added since `begin`, over what is on the canvas. */
  end() {
    if (this.count === 0) return
    for (const attribute of [this.places, this.spots, this.shown]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, this.count * attribute.itemSize)
      attribute.needsUpdate = true
    }
    this.geometry.instanceCount = this.count
    const { renderer } = this
    const { autoClear } = renderer
    renderer.autoClear = false
    renderer.setRenderTarget(null)
    renderer.render(this.scene, this.camera)
    renderer.autoClear = autoClear
  }

  dispose() {
    this.texture?.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
