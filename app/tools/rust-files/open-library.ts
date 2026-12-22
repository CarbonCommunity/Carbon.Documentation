import { FerriteLibrary } from './ferrite/ferrite-library'
import { CONTENT_PACK, type ContentStore } from './ferrite/pack'
import type { AssetLibrary } from './library'
import type { ByteSource } from './unity/source'
import { UnityLibrary } from './unity/unity-library'

/** Reads whichever client the files are from: Unity's bundles, or Ferrite's pack and the store beside it. */
export function openLibrary(sources: ByteSource[], store: ContentStore, onProgress?: (done: number, total: number) => void): Promise<AssetLibrary> {
  const pack = sources.find((x) => x.name.toLowerCase() === CONTENT_PACK)
  return pack ? FerriteLibrary.open(pack, store, onProgress) : UnityLibrary.open(sources, onProgress)
}
