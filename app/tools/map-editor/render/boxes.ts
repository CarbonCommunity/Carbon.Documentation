import * as THREE from 'three'

/** Boxes that are filled in at once. The rest follow over the next frames. */
const AT_ONCE = 1500
/** How long filling in more may take in a frame (ms). */
const SHARE = 2.5
/** From here on lines are thinner, or there would be nothing else to see. */
const MANY = 1200

const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1])
const EDGES = CORNERS.flatMap((from, i) => [1, 2, 4].flatMap((bit) => (i & bit ? [] : [[from, CORNERS[i | bit]]])))

/** Fills in one box: where it is, and its size in its own space. */
export type BoxWriter = (index: number, matrix: THREE.Matrix4) => THREE.Box3

/** The edges of any number of boxes, over everything else, in a single draw. */
export class Boxes {
  readonly mesh: THREE.Mesh
  private readonly geometry = new THREE.InstancedBufferGeometry()
  private readonly material: THREE.ShaderMaterial
  private data = new Float32Array(0)
  private rows: THREE.InstancedInterleavedBuffer | null = null
  private count = 0
  private filled = 0
  private write: BoxWriter | null = null
  private readonly matrix = new THREE.Matrix4()

  constructor(
    color: string,
    private readonly width = 2
  ) {
    const from: number[] = []
    const to: number[] = []
    const side: number[] = []
    const index: number[] = []
    EDGES.forEach(([a, b], i) => {
      for (const [x, end] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
        from.push(...a)
        to.push(...b)
        side.push(x, end)
      }
      index.push(...[0, 1, 2, 2, 1, 3].map((x) => i * 4 + x))
    })
    this.geometry.setIndex(index)
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(from, 3))
    this.geometry.setAttribute('to', new THREE.Float32BufferAttribute(to, 3))
    this.geometry.setAttribute('side', new THREE.Float32BufferAttribute(side, 2))
    this.material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 1 }, width: { value: width }, size: { value: new THREE.Vector2(1, 1) } },
      vertexShader: `attribute vec3 to;
attribute vec2 side;
attribute vec4 rowX;
attribute vec4 rowY;
attribute vec4 rowZ;
uniform float width;
uniform vec2 size;
vec4 seen(vec3 corner) {
  vec4 at = vec4(corner, 1.0);
  return modelViewMatrix * vec4(dot(rowX, at), dot(rowY, at), dot(rowZ, at), 1.0);
}
void main() {
  vec4 a = seen(position);
  vec4 b = seen(to);
  // What reaches behind the camera ends in front of it.
  float front = -0.1;
  if (a.z > front && b.z > front) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.z > front) a = mix(a, b, (front - a.z) / (b.z - a.z));
  if (b.z > front) b = mix(b, a, (front - b.z) / (a.z - b.z));
  a = projectionMatrix * a;
  b = projectionMatrix * b;
  vec2 along = (b.xy / b.w - a.xy / a.w) * size;
  float far = length(along);
  along = far > 1e-4 ? along / far : vec2(1.0, 0.0);
  gl_Position = side.y > 0.5 ? b : a;
  gl_Position.xy += (vec2(-along.y, along.x) * side.x + along * (side.y * 2.0 - 1.0)) * width / size * gl_Position.w;
}`,
      fragmentShader: `uniform vec3 color;
uniform float opacity;
void main() {
  gl_FragColor = vec4(color, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    })
    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 50
    this.mesh.visible = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.onBeforeRender = (renderer) => {
      renderer.getCurrentViewport(VIEW)
      this.material.uniforms.size.value.set(VIEW.z, VIEW.w)
    }
  }

  get size() {
    return this.count
  }

  /** Shows this many boxes. Of many, the last ones show a few frames later. */
  set(count: number, write: BoxWriter) {
    if (this.data.length < count * 12) {
      this.data = new Float32Array(Math.ceil(count * 1.3) * 12)
      this.rows = new THREE.InstancedInterleavedBuffer(this.data, 12)
      this.rows.setUsage(THREE.DynamicDrawUsage)
      // Instanced attributes of another size need another buffer.
      this.geometry.dispose()
      for (const [i, name] of ['rowX', 'rowY', 'rowZ'].entries()) this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.rows, 4, i * 4))
    }
    this.count = count
    this.filled = 0
    this.write = write
    this.mesh.matrix.identity()
    this.mesh.matrixWorldNeedsUpdate = true
    this.material.uniforms.width.value = count > MANY ? this.width * 0.6 : this.width
    this.material.uniforms.opacity.value = count > MANY ? 0.65 : 1
    this.fill(AT_ONCE)
  }

  /** Moves all of them together, until they are set again. */
  shift(by: THREE.Matrix4) {
    this.mesh.matrix.copy(by)
    this.mesh.matrixWorldNeedsUpdate = true
  }

  /** Call every frame. */
  update() {
    if (!this.write) return
    const until = performance.now() + SHARE
    while (this.filled < this.count && performance.now() < until) this.fill(200)
  }

  private fill(most: number) {
    const { data, matrix, filled } = this
    const end = Math.min(this.count, filled + most)
    for (let i = filled; i < end; i++) {
      const { min, max } = this.write!(i, matrix)
      const m = matrix.elements
      const [sx, sy, sz] = [max.x - min.x, max.y - min.y, max.z - min.z]
      for (let row = 0; row < 3; row++) {
        const at = i * 12 + row * 4
        data[at] = m[row] * sx
        data[at + 1] = m[row + 4] * sy
        data[at + 2] = m[row + 8] * sz
        data[at + 3] = m[row] * min.x + m[row + 4] * min.y + m[row + 8] * min.z + m[row + 12]
      }
    }
    if (this.rows && end > filled) {
      this.rows.addUpdateRange(filled * 12, (end - filled) * 12)
      this.rows.needsUpdate = true
    }
    this.filled = end
    this.geometry.instanceCount = end
    this.mesh.visible = end > 0
    if (end === this.count) this.write = null
  }

  clear() {
    this.count = this.geometry.instanceCount = 0
    this.write = null
    this.mesh.visible = false
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}

const VIEW = new THREE.Vector4()
