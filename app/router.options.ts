import type { RouterConfig } from '@nuxt/schema'
import { START_LOCATION } from 'vue-router'
import { scrolling } from './lib/scroll'

/** Room for the bar at the top and a line above, so a linked heading doesn't stick to the edge. */
const OFFSET = 134

function elementOf(hash: string) {
  try {
    return document.getElementById(decodeURIComponent(hash).slice(1))
  } catch {
    return null
  }
}

export default {
  scrollBehavior(to, from, saved) {
    const isSmooth = scrolling.isSmooth
    scrolling.isSmooth = false
    if (saved) return saved
    // Changes that only write a filter into the address.
    if (history.state?.keepScroll) return false

    const target = to.hash && elementOf(to.hash)
    if (target) {
      const top = window.scrollY + target.getBoundingClientRect().top - OFFSET + (parseInt(getComputedStyle(target).paddingTop, 10) || 0)
      return { top, behavior: isSmooth && Math.abs(top - window.scrollY) <= window.innerHeight ? 'smooth' : 'auto' }
    }
    // Tools keep their own state after the #.
    if (from === START_LOCATION || (to.hash && to.path === from.path)) return false
    return { top: 0 }
  },
} satisfies RouterConfig
