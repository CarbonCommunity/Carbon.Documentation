import { onUnmounted } from 'vue'
import { loadContent, type Content, type ContentKind } from '../server/calls'
import { usePanel } from './panel'

export const KIND_NAMES: Record<ContentKind, [one: string, many: string]> = {
  sign: ['Sign', 'Signs'],
  photo: ['Photo or painting', 'Photos and paintings'],
  recording: ['Recording', 'Recordings'],
  sculpture: ['Sculpture', 'Sculptures'],
  firework: ['Firework pattern', 'Firework patterns'],
  shop: ['Shop name', 'Shop names'],
}

/** Players make these files, so the page only ever treats them as what they should be. */
const FILE_TYPES: Partial<Record<ContentKind, string>> = { sign: 'image/png', photo: 'image/jpeg', recording: 'audio/ogg' }

/** Files of signs, photos and recordings as addresses for the page, each asked for once. They go when the component does. */
export function useContentFiles() {
  const { session } = usePanel()
  const files = new Map<string, Promise<string | null>>()

  async function load(content: Pick<Content, 'netId' | 'kind'>, file: number) {
    const data = await loadContent(session.link, content.netId, file)
    return data && URL.createObjectURL(new Blob([data], { type: FILE_TYPES[content.kind] }))
  }

  onUnmounted(() => {
    for (const file of files.values()) void file.then((url) => url && URL.revokeObjectURL(url), () => {})
  })

  /** Null when it's gone from the server. */
  return function urlOf(content: Pick<Content, 'netId' | 'kind'>, file: number) {
    const key = `${content.netId}:${file}`
    let url = files.get(key)
    if (!url) {
      url = load(content, file)
      files.set(key, url)
      url.catch(() => files.delete(key))
    }
    return url
  }
}

/** Whether there is nothing to hear on a recording. The game records what it plays itself, so with its sound off a tape stays empty. */
export async function isSilent(url: string) {
  const file = await (await fetch(url)).arrayBuffer()
  const sound = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(file)
  for (let i = 0; i < sound.numberOfChannels; i++) {
    if (sound.getChannelData(i).some((x) => Math.abs(x) > 0.001)) return false
  }
  return true
}

export type ContentFiles = ReturnType<typeof useContentFiles>
