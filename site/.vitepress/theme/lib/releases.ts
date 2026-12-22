import { onMounted, shallowRef } from 'vue'
import snapshot from '@data/releases.json'
import type { Edition, Os } from './prefs'

export interface Release {
  tag: string
  version: string
  /** Seconds since 1970 */
  date: number
  /** The Rust protocol it was built for. Builds without the game have none. */
  protocol: string | null
  files: string[]
}

/** The published builds. Starts with the ones known when the site was built, then asks for the current list. */
export const releases = shallowRef<Release[]>(snapshot)
let isAsked = false

export function useReleases() {
  onMounted(async () => {
    if (isAsked) return
    isAsked = true
    try {
      const response = await fetch('https://api.carbonmod.gg/releases/')
      if (!response.ok) return
      const current: { name: string; version: string; date: number; protocol: string | null }[] = await response.json()
      releases.value = releases.value.map((known) => {
        const now = current.find((release) => release.name === known.tag)
        return now ? { ...known, version: now.version, date: now.date, protocol: now.protocol } : known
      })
      await refreshFiles()
    } catch {
      // Offline or blocked. The list from the build is recent enough to link to.
    }
  })
  return releases
}

/** Which archives exist only changes when a channel starts a new major version, so a failure here is fine. */
async function refreshFiles() {
  const response = await fetch('https://api.github.com/repos/CarbonCommunity/Carbon/releases?per_page=30')
  if (!response.ok) return
  const current: { tag_name: string; assets: { name: string }[] }[] = await response.json()
  releases.value = releases.value.map((known) => {
    const files = current.find((release) => release.tag_name === known.tag)?.assets.map((asset) => asset.name)
    return files?.length ? { ...known, files } : known
  })
}

export const findRelease = (list: Release[], tag: string) => list.find((release) => release.tag === tag)
export const major = (release?: Release) => Number.parseInt(release?.version ?? '0')

/** The download for a setup, if the release has one. Edge builds say Debug where stable ones say Release. */
export function fileFor(release: Release | undefined, os: Os, edition: Edition) {
  const platform = os === 'windows' ? 'Windows' : 'Linux'
  const kinds = edition === 'minimal' ? ['Minimal'] : ['Release', 'Debug']
  const suffix = edition === 'vanilla' ? '\\.Vanilla' : ''
  for (const kind of kinds) {
    const name = release?.files.find((file) => new RegExp(`^Carbon\\.${platform}\\.${kind}${suffix}\\.(zip|tar\\.gz)$`).test(file))
    if (name) return name
  }
  return null
}

export const downloadUrl = (tag: string, file: string) => `https://github.com/CarbonCommunity/Carbon/releases/download/${tag}/${file}`
