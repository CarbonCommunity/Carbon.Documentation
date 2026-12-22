import { readFileSync } from 'node:fs'
import { defineLoader } from 'vitepress'
import { redirects } from '../../../redirects'
import { releaseDate } from './dates'

export interface Release {
  version: string
  /** 2026-12-03, or null when the date can't be read */
  date: string | null
  /** The commit or comparison on GitHub */
  link: string | null
  changes: { type: number; text: string; by?: string[] }[]
}

interface RawRelease {
  Version: string
  Date?: string
  CommitUrl?: string
  Changes?: { Message?: string; Type?: number; Authors?: string[] }[]
}

const read = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../../../../data/${name}.json`, import.meta.url), 'utf8'))

/** Links to older versions of this site. Pages that moved are followed, the ones that are gone become text. */
function currentLink(label: string, url: string) {
  const { hostname, pathname, hash } = new URL(url)
  if (!/(^|\.)carbonmod\.gg$/.test(hostname)) return `[${label}](${url})`
  const to = redirects[pathname]
  return to ? `[${label}](${to}${to.startsWith('/') ? hash : ''})` : label
}

declare const data: Release[]
export { data }

export default defineLoader({
  watch: ['../../../../../data/{changelogs,modules}.json'],
  load(): Release[] {
    const simple = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '')
    const modules = new Map(read<{ name: string; slug: string }[]>('modules').map((x) => [simple(x.name), x.slug]))

    const toText = (message: string) =>
      message
        .trim()
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label: string, url: string) => currentLink(label, url))
        .replace(/^\[(.+?) Module\] */, (whole, name: string) => {
          const slug = modules.get(simple(name))
          return slug ? `[${name} module](/modules/${slug}): ` : `${name} module: `
        })

    return read<RawRelease[]>('changelogs').map((release) => ({
      version: release.Version,
      date: releaseDate(release.Date, release.Version),
      link: /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(commit|compare)\/[0-9a-f]{7,40}(\.{3}[0-9a-f]{7,40})?/.exec(release.CommitUrl ?? '')?.[0] ?? null,
      changes: (release.Changes ?? []).flatMap(({ Message, Type, Authors }) => (Message ? [{ type: Type !== undefined && Type >= 0 && Type <= 4 ? Type : 4, text: toText(Message), ...(Authors?.length && { by: Authors }) }] : [])),
    }))
  },
})
