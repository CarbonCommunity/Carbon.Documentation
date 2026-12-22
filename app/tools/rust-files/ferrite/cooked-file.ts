import type { AssetFile, AssetObject } from '../asset-source'
import type { PPtr } from '../unity/serialized-file'
import { Records } from './binary'

const MAGIC = 0x42414346 // "FCAB"
const OBJECT_SIZE = 64
const VALUE_SIZE = 12
const REF_SIZE = 16
const ID_SIZE = 16
const CLASS_GAMEOBJECT = 1
const CLASS_TRANSFORM = 4
const CLASS_RECTTRANSFORM = 224
const NOTHING: PPtr = { m_FileID: 0, m_PathID: 0n }

const enum Value {
  Null,
  String,
  Map,
  List,
  Ref,
  LocalRef,
  NullRef,
}

const enum Form {
  Int32 = 1,
  UInt32 = 2,
  Single = 3,
  ExactSingle = 4,
}

/** Fields that stay text when what is in them looks like a number. */
const TEXT_FIELDS = new Set(['m_Name', 'name', 'guid', 'shortname', 'followBone'])

/**
 * A prefab, scene or asset of a Ferrite client. It keeps the objects and fields Unity's editor saves, with
 * nested prefabs filled in. They come out the way Unity's own files have them, so the same code reads both.
 */
export class CookedFile implements AssetFile {
  private readonly r: Records
  private readonly objects: { offset: number; count: number }
  private readonly links: number
  private readonly values: number
  private readonly keys: number
  private readonly stringOffsets: number
  private readonly stringData: number
  private readonly refs: number
  private readonly guids: number
  private readonly byId: number
  private readonly strings = new Map<number, string>()

  constructor(
    /** The GUID of the asset. */
    readonly name: string,
    bytes: Uint8Array
  ) {
    const r = new Records(bytes)
    if (r.u32(0) !== MAGIC || (r.u16(4) !== 2 && r.u16(4) !== 3)) {
      throw new Error('This Ferrite client stores its objects in a way that can’t be read here')
    }
    this.r = r
    this.objects = r.section(24)
    this.links = r.section(40).offset
    this.values = r.section(56).offset
    this.keys = r.section(72).offset
    this.stringOffsets = r.section(88).offset
    this.stringData = r.section(104).offset
    this.refs = r.section(120).offset
    this.guids = r.section(136).offset
    this.byId = r.section(152).offset
  }

  /** The first root GameObject's Transform, or null when there is none. */
  get rootTransform(): AssetObject | null {
    const root = this.r.i32(172) > 0 ? this.link(this.r.i32(168)) : -1
    const transform = root >= 0 ? this.transformOf(root) : -1
    return transform >= 0 ? this.objectAt(transform) : null
  }

  /** What an asset file is about: the object the others in it belong to. */
  get mainObject(): AssetObject | undefined {
    const at = this.r.i32(172) > 0 ? 168 : 176
    return this.r.i32(at + 4) > 0 ? this.objectAt(this.link(this.r.i32(at))) : undefined
  }

  getObject(pathID: bigint): AssetObject | undefined {
    let from = 0
    let to = this.objects.count
    while (from < to) {
      const middle = (from + to) >> 1
      if (this.r.i64(this.byId + middle * ID_SIZE) < pathID) from = middle + 1
      else to = middle
    }
    const at = this.byId + from * ID_SIZE
    return from < this.objects.count && this.r.i64(at) === pathID ? this.objectAt(this.r.i32(at + 8)) : undefined
  }

  *objectsOfClass(classID: number): IterableIterator<AssetObject> {
    for (let i = 0; i < this.objects.count; i++) {
      if (this.classOf(i) === classID) {
        yield this.objectAt(i)
      }
    }
  }

  async read<T = any>(info: AssetObject): Promise<T> {
    const index = this.indexOf(info)
    const at = this.at(index)
    const out = this.map(this.r.i32(at + 52), this.r.i32(at + 56))
    const isTransform = info.classID === CLASS_TRANSFORM || info.classID === CLASS_RECTTRANSFORM
    if (info.classID === CLASS_GAMEOBJECT) {
      out.m_Component = this.linksOf(at + 36).map((x) => ({ component: this.pointer(x) }))
    } else {
      out.m_GameObject = this.pointer(this.r.i32(at + 28))
    }
    if (isTransform) {
      // Who is under whom is kept by GameObject.
      const owner = this.r.i32(at + 28)
      const parent = owner >= 0 ? this.r.i32(this.at(owner) + 32) : -1
      out.m_Father = this.pointer(parent >= 0 ? this.transformOf(parent) : -1)
      out.m_Children = owner >= 0 ? this.linksOf(this.at(owner) + 44).map((x) => this.pointer(this.transformOf(x))) : []
    }
    return out as T
  }

  /** Fields are only looked into when they are asked for, so there is nothing to gain by reading fewer. */
  readUntil<T = any>(info: AssetObject): Promise<T> {
    return this.read<T>(info)
  }

  /** The GUID a pointer to another file means. */
  guidOf(fileID: number): string {
    return this.r.guid(this.guids + (fileID - 1) * 16)
  }

  scriptOf(info: AssetObject): string | null {
    const guid = this.r.i32(this.at(this.indexOf(info)) + 60)
    return guid >= 0 ? this.guidOf(guid + 1) : null
  }

  private at(index: number) {
    return this.objects.offset + index * OBJECT_SIZE
  }

  private classOf(index: number) {
    return this.r.i32(this.at(index) + 16)
  }

  private objectAt(index: number): AssetObject & { index: number } {
    return { index, pathID: this.r.i64(this.at(index)), classID: this.classOf(index) }
  }

  private indexOf(info: AssetObject) {
    return (info as AssetObject & { index: number }).index
  }

  private link(index: number) {
    return this.r.i32(this.links + index * 4)
  }

  /** A list of object numbers, from the two fields that say where it is and how long. */
  private linksOf(at: number) {
    const first = this.r.i32(at)
    return Array.from({ length: this.r.i32(at + 4) }, (_, i) => this.link(first + i))
  }

  private transformOf(index: number): number {
    if (this.classOf(index) !== CLASS_GAMEOBJECT) {
      return index
    }
    return this.linksOf(this.at(index) + 36).find((x) => this.classOf(x) === CLASS_TRANSFORM || this.classOf(x) === CLASS_RECTTRANSFORM) ?? -1
  }

  private pointer(index: number): PPtr {
    return index >= 0 ? { m_FileID: 0, m_PathID: this.r.i64(this.at(index)) } : NOTHING
  }

  private string(index: number) {
    let text = this.strings.get(index)
    if (text === undefined) {
      text = this.r.string(this.stringOffsets, this.stringData, index)
      this.strings.set(index, text)
    }
    return text
  }

  /** Fields are turned into values the first time they are looked at: most never are. */
  private map(first: number, count: number): any {
    const out: any = {}
    for (let i = first; i < first + count; i++) {
      const name = this.string(this.r.i32(this.keys + i * 4))
      const set = (value: unknown) => Object.defineProperty(out, name, { value, writable: true, enumerable: true, configurable: true })
      Object.defineProperty(out, name, {
        enumerable: true,
        configurable: true,
        get: () => {
          const value = this.value(i, TEXT_FIELDS.has(name))
          set(value)
          return value
        },
        set,
      })
    }
    return out
  }

  private value(index: number, isText = false): unknown {
    const at = this.values + index * VALUE_SIZE
    const a = this.r.i32(at + 4)
    const b = this.r.i32(at + 8)
    switch (this.r.u8(at)) {
      case Value.String:
        if (!isText) {
          switch (this.r.u8(at + 1)) {
            case Form.Int32:
              return b
            case Form.UInt32:
              return b >>> 0
            case Form.Single:
            case Form.ExactSingle:
              return this.r.f32(at + 8)
          }
        }
        return this.string(a)
      case Value.Map:
        return this.map(a, b)
      case Value.List:
        return Array.from({ length: b }, (_, i) => this.value(a + i))
      case Value.Ref: {
        const guid = this.r.i32(this.refs + a * REF_SIZE + 8)
        return { m_FileID: guid + 1, m_PathID: this.r.i64(this.refs + a * REF_SIZE) }
      }
      case Value.LocalRef:
        return this.pointer(a)
      case Value.NullRef:
        return NOTHING
      default:
        return null
    }
  }
}
