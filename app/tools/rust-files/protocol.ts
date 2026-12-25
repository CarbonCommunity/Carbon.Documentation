import type { PrefabParts } from './parts'
import type { Zone } from './zones'
import type { AmbientLayer } from './ambience'
import type { Footsteps } from './footsteps'
import type { AnimationInfo } from './animations'
import type { DoorData } from './door'
import type { Catalog, Picture, PrefabFacts, Sound } from './catalog'
import type { EffectData } from './effect'
import type { FontData } from './font'
import type { FigureData, FigureRequest, Garment } from './figure'
import type { LibraryInfo, ProceduralAssets, TerrainTextureSet } from './library'
import type { GameSkin, Skin } from './skin'
import type { ClipData } from './unity/clip'
import type { MaterialData } from './unity/material'
import type { MeshData } from './unity/mesh'
import type { TemplateData } from './unity/scene-extract'
import type { TextureData } from './unity/texture'
import type { GrowthRule, SpawnRule } from './spawn-rules'
import type { PlacedPrefab, PrefabStamp, WorldRules } from './world-rules'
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
  | { type: 'skin'; skin: Skin }
  | { type: 'skinTypes'; path: string }
  | { type: 'gameSkin'; skinId: string }
  | { type: 'level'; name: string }
  | { type: 'mesh'; key: string }
  | { type: 'material'; key: string }
  | { type: 'texture'; key: string; maxSize: number }
  | { type: 'terrainTextures'; bundle: string; albedo: string[]; normal: string[]; maxSize: number }
  | { type: 'procedural' }
  | { type: 'figure'; request: FigureRequest }
  | { type: 'moves' }
  | { type: 'wardrobe' }
  | { type: 'placedNames' }
  | { type: 'merge'; request: MergeRequest }
  | { type: 'catalog' }
  | { type: 'picture'; path: string; maxSize: number }
  | { type: 'itemIcon'; shortName: string }
  | { type: 'materialKey'; path: string }
  | { type: 'sound'; path: string }
  | { type: 'font'; path: string }
  | { type: 'prefabFacts'; path: string }
  | { type: 'fixedSize'; paths: string[] }
  | { type: 'ambience' }
  | { type: 'footsteps'; shoes: string }
  | { type: 'zones'; path: string; isWhole?: boolean }
  | { type: 'parts'; path: string }
  | { type: 'worldRules' }
  | { type: 'stamp'; path: string }
  | { type: 'placed'; path: string }
  | { type: 'spawnRules' }
  | { type: 'growth' }
  | { type: 'spread' }
  | { type: 'effect'; path: string }
  | { type: 'door'; path: string }
  | { type: 'animations'; path: string }
  | { type: 'clip'; key: string }
  | { type: 'soundOf'; key: string }
  | { type: 'modelFor'; clip: string; candidates: string[] }

export interface AssetResults {
  open: LibraryInfo
  prefab: TemplateData | null
  skin: null
  skinTypes: string[]
  gameSkin: GameSkin | null
  level: TemplateData | null
  mesh: MeshData | null
  material: MaterialData | null
  texture: TextureData | null
  terrainTextures: TerrainTextureSet
  procedural: ProceduralAssets
  figure: FigureData
  moves: Record<string, ClipData>
  wardrobe: Garment[]
  placedNames: Record<string, string>
  merge: MergeResult
  catalog: Catalog
  picture: Picture | null
  itemIcon: Picture | null
  materialKey: string | null
  sound: Sound | null
  font: FontData | null
  prefabFacts: PrefabFacts | null
  fixedSize: string[]
  ambience: AmbientLayer[]
  footsteps: Footsteps
  zones: Zone[]
  parts: PrefabParts
  worldRules: WorldRules
  stamp: PrefabStamp | null
  placed: PlacedPrefab | null
  spawnRules: SpawnRule[]
  growth: GrowthRule[]
  spread: GrowthRule[]
  effect: EffectData | null
  door: DoorData | null
  animations: AnimationInfo[]
  clip: ClipData | null
  soundOf: Sound | null
  modelFor: string | null
}

export type AssetMessage = { id: number } & AssetRequest

export type AssetReply =
  | { id: number; kind: 'result'; result: unknown }
  | { id: number; kind: 'error'; error: string }
  | { id: number; kind: 'progress'; done: number; total: number }
