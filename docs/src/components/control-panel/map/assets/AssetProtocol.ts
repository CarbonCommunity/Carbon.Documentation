import type { LibraryInfo, ProceduralAssets, TerrainTextureSet } from './AssetLibrary'
import type { MaterialData } from '../unity/Material'
import type { MeshData } from '../unity/Mesh'
import type { TemplateData } from '../unity/SceneExtract'
import type { TextureData } from '../unity/Texture'
import type { MergeRequest, MergeResult } from '../render/StaticMerge'

/** A bundle file handed to the worker: its path relative to the Bundles folder, and the File itself. */
export interface BundleFile {
  path: string
  file: File
}

export type AssetRequest =
  | { type: 'open'; files: BundleFile[] }
  | { type: 'prefab'; path: string }
  | { type: 'level'; name: string }
  | { type: 'mesh'; key: string }
  | { type: 'material'; key: string }
  | { type: 'texture'; key: string; maxSize: number }
  | { type: 'terrainTextures'; bundle: string; albedo: string[]; normal: string[]; maxSize: number }
  | { type: 'procedural' }
  | { type: 'merge'; request: MergeRequest }

export interface AssetResults {
  open: LibraryInfo
  prefab: TemplateData | null
  level: TemplateData | null
  mesh: MeshData | null
  material: MaterialData | null
  texture: TextureData | null
  terrainTextures: TerrainTextureSet
  procedural: ProceduralAssets
  merge: MergeResult
}

export type AssetMessage = { id: number } & AssetRequest

export type AssetReply =
  | { id: number; kind: 'result'; result: unknown }
  | { id: number; kind: 'error'; error: string }
  | { id: number; kind: 'progress'; done: number; total: number }
