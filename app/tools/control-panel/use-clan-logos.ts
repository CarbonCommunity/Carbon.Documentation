import { onUnmounted } from 'vue'
import { clanLogo, type ClanSummary } from '../server/calls'
import { usePanel } from './panel'

/** Logos of clans as addresses for the page, each asked for once. They go when the component does. */
export function useClanLogos() {
  const { session } = usePanel()
  const logos = new Map<string, Promise<string>>()

  async function load(clanId: string) {
    const data = await clanLogo(session.link, clanId)
    // Players make these, so the page only ever treats them as a picture.
    return data ? URL.createObjectURL(new Blob([data], { type: 'image/png' })) : ''
  }

  onUnmounted(() => {
    for (const logo of logos.values()) void logo.then((url) => url && URL.revokeObjectURL(url), () => {})
  })

  /** Empty when it has none. */
  return function logoOf(clan: Pick<ClanSummary, 'id' | 'logoSize'>) {
    if (clan.logoSize === 0) return Promise.resolve('')
    const key = `${clan.id}:${clan.logoSize}`
    let logo = logos.get(key)
    if (!logo) {
      logo = load(clan.id)
      logos.set(key, logo)
      logo.catch(() => logos.delete(key))
    }
    return logo
  }
}

export type ClanLogos = ReturnType<typeof useClanLogos>
