import type { PPtr } from './unity/serialized-file'

/** An object of the game's content: a Transform, a MeshRenderer, a script's data… */
export interface AssetObject {
  pathID: bigint
  classID: number
}

/** A file of objects that point at each other, the way Unity numbers them. */
export interface AssetFile {
  readonly name: string
  getObject(pathID: bigint): AssetObject | undefined
  objectsOfClass(classID: number): IterableIterator<AssetObject>
  read<T = any>(info: AssetObject): Promise<T>
  /** Reads no further than a field, for when only the first few are of use. */
  readUntil<T = any>(info: AssetObject, lastField: string): Promise<T>
}

export interface ResolvedAsset {
  file: AssetFile
  info: AssetObject
}

/** Where objects are found: Unity's bundles, or the content store of a Ferrite client. */
export interface AssetSource {
  resolve(from: AssetFile, pptr: PPtr | null | undefined): Promise<ResolvedAsset | null>
  resolveKey(key: string): Promise<ResolvedAsset | null>
  /** What an asset is called, or the path of its file where that is what's known. Empty if neither is. */
  nameOf(asset: ResolvedAsset): Promise<string>
  /** Class name of a MonoBehaviour's script. */
  scriptName(file: AssetFile, info: AssetObject): Promise<string>
}
