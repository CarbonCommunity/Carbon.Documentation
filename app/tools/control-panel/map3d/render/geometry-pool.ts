import * as THREE from 'three'
import type { MergedGroup } from '../../../rust-files/render/static-merge'

/** Room in one page. Anything bigger gets a page of its own. */
const PAGE_VERTICES = 1 << 20
const PAGE_INDICES = 3 << 20

const ATTRIBUTES = [
  { name: 'position', field: 'positions', size: 3 },
  { name: 'normal', field: 'normals', size: 3 },
  { name: 'uv', field: 'uvs', size: 2 },
  { name: 'uv1', field: 'uv1s', size: 2 },
  { name: 'color', field: 'colors', size: 4 },
] as const

/** What a group's buffers are, however it was made. */
export type PooledBuffers = Pick<MergedGroup, (typeof ATTRIBUTES)[number]['field'] | 'indices'>

/** Free room in a page, as [start, length] pieces in order. */
class Room {
  private readonly free: [number, number][]

  constructor(readonly size: number) {
    this.free = [[0, size]]
  }

  take(length: number) {
    const i = this.free.findIndex((piece) => piece[1] >= length)
    if (i < 0) {
      return -1
    }
    const piece = this.free[i]
    const start = piece[0]
    piece[0] += length
    piece[1] -= length
    if (piece[1] === 0) {
      this.free.splice(i, 1)
    }
    return start
  }

  give(start: number, length: number) {
    let i = this.free.findIndex((piece) => piece[0] > start)
    if (i < 0) {
      i = this.free.length
    }
    this.free.splice(i, 0, [start, length])
    const after = this.free[i + 1]
    if (after && start + length === after[0]) {
      this.free[i][1] += after[1]
      this.free.splice(i + 1, 1)
    }
    const before = this.free[i - 1]
    if (before && before[0] + before[1] === start) {
      before[1] += this.free[i][1]
      this.free.splice(i, 1)
    }
  }

  get isEmpty() {
    return this.free.length === 1 && this.free[0][1] === this.size
  }
}

interface Page {
  id: number
  kind: number
  vertices: Room
  indices: Room
  buffers: Record<string, WebGLBuffer>
  index: WebGLBuffer
  geometry: THREE.BufferGeometry
}

/** Where one merged group sits. */
export interface PooledRange {
  page: Page
  vertex: number
  vertexCount: number
  index: number
  indexCount: number
}

/**
 * Everything of one material in one page, drawn with one call. three.js draws the first piece and with that
 * sets up the shader and buffers; the rest follows as a multi-draw in the same state.
 *
 * It draws as one instance that stays where it is: the material then uses the same shader here as for
 * instanced things, instead of a second one it has to switch to.
 */
export class PooledDraw {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>
  /** Groups that use it. */
  users = 0
  count = 0
  private counts = new Int32Array(16)
  private offsets = new Int32Array(16)
  private total = 0

  constructor(
    readonly key: string,
    private readonly pool: GeometryPool,
    page: Page,
    material: THREE.Material
  ) {
    const mesh = new THREE.InstancedMesh(page.geometry, material, 0)
    mesh.instanceMatrix = pool.identity
    mesh.count = 1
    mesh.frustumCulled = false
    this.mesh = mesh
    mesh.onBeforeRender = mesh.onBeforeShadow = () => page.geometry.setDrawRange(this.offsets[0] / 4, this.counts[0])
    mesh.onAfterRender = mesh.onAfterShadow = () => this.pool.drawRest(this.counts, this.offsets, this.count, this.total)
  }

  begin() {
    this.count = 0
    this.total = 0
  }

  add(range: PooledRange) {
    // Next to the last piece: the same one, longer.
    const last = this.count - 1
    this.total += range.indexCount
    if (last >= 0 && this.offsets[last] + this.counts[last] * 4 === range.index * 4) {
      this.counts[last] += range.indexCount
      return
    }
    if (this.count === this.counts.length) {
      const grow = (old: Int32Array) => {
        const next = new Int32Array(old.length * 2)
        next.set(old)
        return next
      }
      this.counts = grow(this.counts)
      this.offsets = grow(this.offsets)
    }
    this.counts[this.count] = range.indexCount
    this.offsets[this.count++] = range.index * 4
  }
}

/**
 * Keeps merged geometry in a few big GPU buffers instead of a set of buffers each. Changing buffers is most of
 * what a draw costs, and pieces in the same buffers with the same material can go in one call.
 */
export class GeometryPool {
  private pages: Page[] = []
  private nextPage = 1
  readonly identity = new THREE.InstancedBufferAttribute(new Float32Array(new THREE.Matrix4().elements), 16)
  private ones = new Int32Array(16).fill(1)
  private readonly gl: WebGL2RenderingContext
  private readonly multi: {
    multiDrawElementsInstancedWEBGL(mode: number, counts: Int32Array, countsOffset: number, type: number, offsets: Int32Array, offsetsOffset: number, instances: Int32Array, instancesOffset: number, drawCount: number): void
  } | null

  /** `part` is how much of the usual size its pages are, for what never needs that much. */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly part = 1
  ) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.multi = this.gl.getExtension('WEBGL_multi_draw')
  }

  /** Room for a group. Kinds don't share pages, so what draws together stays together. */
  take(group: PooledBuffers, kind: number): PooledRange {
    const vertexCount = group.positions.length / 3
    const indexCount = group.indices.length
    for (const page of this.pages) {
      if (page.kind !== kind) {
        continue
      }
      const vertex = page.vertices.take(vertexCount)
      if (vertex < 0) {
        continue
      }
      const index = page.indices.take(indexCount)
      if (index < 0) {
        page.vertices.give(vertex, vertexCount)
        continue
      }
      return { page, vertex, vertexCount, index, indexCount }
    }
    const page = this.createPage(kind, Math.max(PAGE_VERTICES * this.part, vertexCount), Math.max(PAGE_INDICES * this.part, indexCount))
    this.pages.push(page)
    return { page, vertex: page.vertices.take(vertexCount), vertexCount, index: page.indices.take(indexCount), indexCount }
  }

  private createPage(kind: number, vertexCount: number, indexCount: number): Page {
    const { gl } = this
    // Through the copy binding: three.js doesn't use it, so nothing it keeps track of changes.
    const create = (target: number, bytes: number) => {
      const buffer = gl.createBuffer()!
      gl.bindBuffer(target, buffer)
      gl.bufferData(target, bytes, gl.STATIC_DRAW)
      gl.bindBuffer(target, null)
      return buffer
    }
    const buffers: Record<string, WebGLBuffer> = {}
    const geometry = new THREE.BufferGeometry()
    for (const { name, size } of ATTRIBUTES) {
      const isColor = name === 'color'
      buffers[name] = create(gl.COPY_WRITE_BUFFER, vertexCount * size * (isColor ? 1 : 4))
      const attribute = new THREE.GLBufferAttribute(buffers[name], isColor ? gl.UNSIGNED_BYTE : gl.FLOAT, size, isColor ? 1 : 4, vertexCount, isColor)
      geometry.setAttribute(name, attribute as unknown as THREE.BufferAttribute)
    }
    // WebGL only draws with index buffers that were bound as one from the start, and that binding belongs to
    // the vertex array that is bound: not one of three.js's.
    const bound = gl.getParameter(gl.VERTEX_ARRAY_BINDING)
    gl.bindVertexArray(null)
    const index = create(gl.ELEMENT_ARRAY_BUFFER, indexCount * 4)
    gl.bindVertexArray(bound)
    geometry.index = new THREE.GLBufferAttribute(index, gl.UNSIGNED_INT, 1, 4, indexCount) as unknown as THREE.BufferAttribute
    // three.js can't read these buffers to work it out itself.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    return { id: this.nextPage++, kind, vertices: new Room(vertexCount), indices: new Room(indexCount), buffers, index, geometry }
  }

  upload(range: PooledRange, group: PooledBuffers) {
    const { gl } = this
    for (const { name, field, size } of ATTRIBUTES) {
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, range.page.buffers[name])
      gl.bufferSubData(gl.COPY_WRITE_BUFFER, range.vertex * size * (name === 'color' ? 1 : 4), group[field])
    }
    const indices = new Uint32Array(group.indices.length)
    for (let i = 0; i < indices.length; i++) {
      indices[i] = group.indices[i] + range.vertex
    }
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, range.page.index)
    gl.bufferSubData(gl.COPY_WRITE_BUFFER, range.index * 4, indices)
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null)
  }

  give(range: PooledRange) {
    const { page } = range
    page.vertices.give(range.vertex, range.vertexCount)
    page.indices.give(range.index, range.indexCount)
    if (page.vertices.isEmpty && this.pages.some((other) => other !== page && other.kind === page.kind)) {
      this.pages = this.pages.filter((other) => other !== page)
      this.free(page)
    }
  }

  private free(page: Page) {
    page.geometry.dispose()
    // three.js leaves buffers it was handed to their owner.
    for (const buffer of [...Object.values(page.buffers), page.index]) {
      this.gl.deleteBuffer(buffer)
    }
  }

  drawRest(counts: Int32Array, offsets: Int32Array, count: number, total: number) {
    const { gl } = this
    const { render } = this.renderer.info
    render.triangles += (total - counts[0]) / 3
    if (count < 2) {
      return
    }
    render.calls++
    if (this.multi) {
      if (this.ones.length < count) {
        this.ones = new Int32Array(count * 2).fill(1)
      }
      this.multi.multiDrawElementsInstancedWEBGL(gl.TRIANGLES, counts, 1, gl.UNSIGNED_INT, offsets, 1, this.ones, 0, count - 1)
      return
    }
    for (let i = 1; i < count; i++) {
      gl.drawElementsInstanced(gl.TRIANGLES, counts[i], gl.UNSIGNED_INT, offsets[i], 1)
    }
  }

  dispose() {
    this.pages.forEach((page) => this.free(page))
    this.pages = []
  }
}
