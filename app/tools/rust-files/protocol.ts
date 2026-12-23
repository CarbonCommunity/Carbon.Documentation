import type { Catalog, Picture, PrefabFacts, Sound } from './catalog'
import type { FigureData, FigureRequest } from './figure'
import type { LibraryInfo, ProceduralAssets, TerrainTextureSet } from './library'
import type { MaterialData } from './unity/material'
import type { MeshData } from './unity/mesh'
import type { TemplateData } from './unity/scene-extract'
import type { TextureData } from './unity/texture'
import type { MergeRequest, MergeResult } from './render/static-merge'

/** A game file handed to the worker: its path relative to the Bundles (or Ferrite's content) folder, and the File itself. */
export interface BundleFile {
  path: string
  file: File
}

/**
 * Where a Ferrite client's many small files are. A folder is only looked into for the files that get used;
 * browsers without folder access hand over the files themselves.
 */
export type ContentFolder = FileSystemDirectoryHandle | BundleFile[]

export type AssetRequest =
  | { type: 'open'; files: BundleFile[]; store?: ContentFolder }
  | { type: 'prefab'; path: string; withSkinned?: boolean }
  | { type: 'level'; name: string }
  | { type: 'mesh'; key: string }
  | { type: 'material'; key: string }
  | { type: 'texture'; key: string; maxSize: number }
  | { type: 'terrainTextures'; bundle: string; albedo: string[]; normal: string[]; maxSize: number }
  | { type: 'procedural' }
  | { type: 'figure'; request: FigureRequest }
  | { type: 'merge'; request: MergeRequest }
  | { type: 'catalog' }
  | { type: 'picture'; path: string; maxSize: number }
  | { type: 'materialKey'; path: string }
  | { type: 'sound'; path: string }
  | { type: 'prefabFacts'; path: string }

export interface AssetResults {
  open: LibraryInfo
  prefab: TemplateData | null
  level: TemplateData | null
  mesh: MeshData | null
  material: MaterialData | null
  texture: TextureData | null
  terrainTextures: TerrainTextureSet
  procedural: ProceduralAssets
  figure: FigureData
  merge: MergeResult
  catalog: Catalog
  picture: Picture | null
  materialKey: string | null
  sound: Sound | null
  prefabFacts: PrefabFacts | null
}

export type AssetMessage = { id: number } & AssetRequest

export type AssetReply =
  | { id: number; kind: 'result'; result: unknown }
  | { id: number; kind: 'error'; error: string }
  | { id: number; kind: 'progress'; done: number; total: number }
