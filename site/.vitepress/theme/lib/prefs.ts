import { reactive, watch } from 'vue'

export type Audience = 'owner' | 'developer'
export type Os = 'windows' | 'linux'
export type Edition = 'carbon' | 'vanilla' | 'minimal'

export interface Prefs {
  audience: Audience
  os: Os
  edition: Edition
}

const KEY = 'carbon:setup'

const VALUES: { [K in keyof Prefs]: readonly Prefs[K][] } = {
  audience: ['owner', 'developer'],
  os: ['windows', 'linux'],
  edition: ['carbon', 'vanilla', 'minimal'],
}

/** What the reader told us about themselves. Pages show the parts that match. */
export const prefs = reactive<Prefs>({ audience: 'owner', os: 'windows', edition: 'carbon' })

/**
 * Runs in <head> before anything is drawn, so the right variant is there from the first frame.
 * Pages for one audience count as that audience, whatever was picked before.
 */
export const headScript = `(function(){var d=document.documentElement.dataset,p={};try{p=JSON.parse(localStorage.getItem('${KEY}'))||{}}catch(e){}
var v=${JSON.stringify(VALUES)};var u=/Linux|X11/.test(navigator.userAgent)&&!/Android/.test(navigator.userAgent)?'linux':'windows';
var l=location.pathname;var a=/^\\/(devs|api)(\\/|$)/.test(l)?'developer':/^\\/owners(\\/|$)/.test(l)?'owner':p.audience;
d.audience=v.audience.indexOf(a)<0?'owner':a;d.os=v.os.indexOf(p.os)<0?u:p.os;d.edition=v.edition.indexOf(p.edition)<0?'carbon':p.edition})()`

export function audienceOf(path: string): Audience | null {
  if (/^\/(devs|api)(\/|$)/.test(path)) return 'developer'
  if (/^\/owners(\/|$)/.test(path)) return 'owner'
  return null
}

/** Takes over from the head script. Call once the app is mounted. */
export function startPrefs() {
  const root = document.documentElement
  for (const key of Object.keys(VALUES) as (keyof Prefs)[]) {
    const value = root.dataset[key]
    if (value && (VALUES[key] as readonly string[]).includes(value)) {
      ;(prefs as Record<string, string>)[key] = value
    }
  }

  watch(
    prefs,
    () => {
      Object.assign(root.dataset, prefs)
      try {
        localStorage.setItem(KEY, JSON.stringify(prefs))
      } catch {
        // Private windows can refuse storage. The choice then lasts until the page closes.
      }
    },
    { flush: 'sync' }
  )
}

export const EDITIONS: Record<Edition, { name: string; short: string; tagline: string }> = {
  carbon: { name: 'Carbon + Oxide', short: 'Carbon', tagline: 'Runs Carbon and Oxide plugins' },
  vanilla: { name: 'Carbon Vanilla', short: 'Vanilla', tagline: 'Carbon on its own, no Oxide code' },
  minimal: { name: 'Carbon Minimal', short: 'Minimal', tagline: 'Both kinds of plugins, no admin panel or optional modules' },
}
