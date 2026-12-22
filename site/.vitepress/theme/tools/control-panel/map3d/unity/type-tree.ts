import { decodeUtf8 } from './binary-stream'

const ALIGN_FLAG = 0x4000

export const enum NodeKind {
  Primitive,
  String,
  Typeless,
  Array,
  /** A field (vector, map, set...) whose only child is the actual Array node. */
  ArrayWrapper,
  Struct,
}

const enum Prim {
  I8,
  U8,
  Bool,
  I16,
  U16,
  I32,
  U32,
  F32,
  F64,
  I64,
  U64,
}

const PRIMITIVES: Record<string, Prim> = {
  SInt8: Prim.I8,
  UInt8: Prim.U8,
  char: Prim.U8,
  bool: Prim.Bool,
  SInt16: Prim.I16,
  short: Prim.I16,
  UInt16: Prim.U16,
  'unsigned short': Prim.U16,
  SInt32: Prim.I32,
  int: Prim.I32,
  Type: Prim.I32,
  'Type*': Prim.I32,
  UInt32: Prim.U32,
  'unsigned int': Prim.U32,
  float: Prim.F32,
  double: Prim.F64,
  SInt64: Prim.I64,
  'long long': Prim.I64,
  UInt64: Prim.U64,
  'unsigned long long': Prim.U64,
  FileSize: Prim.U64,
}

const PRIM_SIZE = [1, 1, 1, 2, 2, 4, 4, 4, 8, 8, 8]

export interface TypeTreeNode {
  type: string
  name: string
  byteSize: number
  level: number
  metaFlag: number
  children: TypeTreeNode[]
  kind: NodeKind
  prim: Prim
  align: boolean
}

export interface FlatNode {
  type: string
  name: string
  byteSize: number
  level: number
  metaFlag: number
}

export function buildTypeTree(flat: FlatNode[]): TypeTreeNode {
  const make = (n: FlatNode): TypeTreeNode => ({ ...n, children: [], kind: NodeKind.Struct, prim: Prim.U8, align: (n.metaFlag & ALIGN_FLAG) !== 0 })
  const root = make(flat[0])
  const stack = [root]
  for (let i = 1; i < flat.length; i++) {
    const node = make(flat[i])
    while (stack.length > node.level) {
      stack.pop()
    }
    stack[stack.length - 1].children.push(node)
    stack.push(node)
  }
  classify(root)
  return root
}

function classify(node: TypeTreeNode) {
  for (const child of node.children) {
    classify(child)
  }
  if (node.children.length === 0 && node.type in PRIMITIVES) {
    node.kind = NodeKind.Primitive
    node.prim = PRIMITIVES[node.type]
  } else if (node.type === 'string' && node.children.length === 1) {
    node.kind = NodeKind.String
  } else if (node.type === 'TypelessData') {
    node.kind = NodeKind.Typeless
  } else if (node.type === 'Array' || (node.children.length === 2 && node.children[0].name === 'size' && node.name === 'Array')) {
    node.kind = NodeKind.Array
  } else if (node.children.length === 1 && node.children[0].type === 'Array') {
    node.kind = NodeKind.ArrayWrapper
  } else {
    node.kind = NodeKind.Struct
  }
}

/**
 * Reads one serialized object using its type tree. Arrays of numbers come back as typed arrays
 * (copies, safe to keep or transfer), byte blobs as Uint8Array, 64-bit integers as bigint.
 */
export class TypeTreeReader {
  private readonly bytes: Uint8Array
  private readonly view: DataView
  private position = 0

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  read(root: TypeTreeNode): any {
    this.position = 0
    return this.readNode(root)
  }

  /** Reads only the leading fields of an object, stopping once `lastField` (a root child) is read. */
  readUntil(root: TypeTreeNode, lastField: string): any {
    this.position = 0
    const out: any = {}
    for (const child of root.children) {
      out[child.name] = this.readNode(child)
      if (child.name === lastField) {
        break
      }
    }
    return out
  }

  private need(length: number) {
    if (length < 0 || this.position + length > this.bytes.length) {
      throw new RangeError('Object data ended early')
    }
  }

  private alignPos() {
    const mod = this.position & 3
    if (mod !== 0) {
      this.position += 4 - mod
    }
  }

  private readPrim(prim: Prim): any {
    const v = this.view
    const p = this.position
    switch (prim) {
      case Prim.I8:
        this.position += 1
        return v.getInt8(p)
      case Prim.U8:
        this.position += 1
        return this.bytes[p]
      case Prim.Bool:
        this.position += 1
        return this.bytes[p] !== 0
      case Prim.I16:
        this.position += 2
        return v.getInt16(p, true)
      case Prim.U16:
        this.position += 2
        return v.getUint16(p, true)
      case Prim.I32:
        this.position += 4
        return v.getInt32(p, true)
      case Prim.U32:
        this.position += 4
        return v.getUint32(p, true)
      case Prim.F32:
        this.position += 4
        return v.getFloat32(p, true)
      case Prim.F64:
        this.position += 8
        return v.getFloat64(p, true)
      case Prim.I64:
        this.position += 8
        return v.getBigInt64(p, true)
      case Prim.U64:
        this.position += 8
        return v.getBigUint64(p, true)
    }
  }

  private readNode(node: TypeTreeNode): any {
    let value: any
    switch (node.kind) {
      case NodeKind.Primitive:
        value = this.readPrim(node.prim)
        break
      case NodeKind.String: {
        const length = this.view.getInt32(this.position, true)
        this.position += 4
        this.need(length)
        value = decodeUtf8(this.bytes.subarray(this.position, this.position + length))
        this.position += length
        if (node.children[0].align) {
          this.alignPos()
        }
        break
      }
      case NodeKind.Typeless: {
        const length = this.view.getInt32(this.position, true)
        this.position += 4
        this.need(length)
        value = this.bytes.slice(this.position, this.position + length)
        this.position += length
        break
      }
      case NodeKind.ArrayWrapper:
        value = this.readArray(node.children[0])
        break
      case NodeKind.Array:
        value = this.readArray(node)
        break
      default: {
        value = {}
        const children = node.children
        for (let i = 0; i < children.length; i++) {
          value[children[i].name] = this.readNode(children[i])
        }
        break
      }
    }
    if (node.align) {
      this.alignPos()
    }
    return value
  }

  private readArray(arrayNode: TypeTreeNode): any {
    const count = this.view.getInt32(this.position, true)
    this.position += 4
    const element = arrayNode.children[1]
    let value: any
    if (element.kind === NodeKind.Primitive && element.prim !== Prim.Bool) {
      const size = PRIM_SIZE[element.prim]
      const byteLength = count * size
      this.need(byteLength)
      const start = this.position
      const copy = this.bytes.slice(start, start + byteLength)
      switch (element.prim) {
        case Prim.U8:
          value = copy
          break
        case Prim.I8:
          value = new Int8Array(copy.buffer)
          break
        case Prim.I16:
          value = new Int16Array(copy.buffer)
          break
        case Prim.U16:
          value = new Uint16Array(copy.buffer)
          break
        case Prim.I32:
          value = new Int32Array(copy.buffer)
          break
        case Prim.U32:
          value = new Uint32Array(copy.buffer)
          break
        case Prim.F32:
          value = new Float32Array(copy.buffer)
          break
        case Prim.F64:
          value = new Float64Array(copy.buffer)
          break
        case Prim.I64:
          value = new BigInt64Array(copy.buffer)
          break
        case Prim.U64:
          value = new BigUint64Array(copy.buffer)
          break
      }
      this.position += byteLength
    } else {
      this.need(count)
      value = new Array(count)
      for (let i = 0; i < count; i++) {
        value[i] = this.readNode(element)
      }
    }
    if (arrayNode.align) {
      this.alignPos()
    }
    return value
  }
}
