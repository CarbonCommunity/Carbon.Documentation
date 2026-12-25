import { onMounted, onUnmounted, reactive, ref } from 'vue'

const narrow = matchMedia('(max-width: 800px)')

/** The panel has its phone layout: sections in a bar at the bottom, details over the whole screen. */
export const isPhone = ref(narrow.matches)
narrow.addEventListener('change', () => (isPhone.value = narrow.matches))

const TYPED_IN = 'input, textarea, [contenteditable="true"]'
/** Bars of the browser that come and go are smaller than this, keyboards larger. */
const LEAST_KEYBOARD = 120

/**
 * Where there is room while the on-screen keyboard is open. Phones lay it over the page without making the page
 * smaller, so what is at the bottom, like the command line, would be under it.
 */
export function useKeyboard() {
  const keyboard = reactive({ isOpen: false, top: 0, height: 0 })
  const view = window.visualViewport

  function measure() {
    if (!view) return
    const isTyping = !!document.activeElement?.matches(TYPED_IN)
    // Zoomed in with two fingers looks the same otherwise.
    keyboard.isOpen = isPhone.value && isTyping && view.scale < 1.05 && document.documentElement.clientHeight - view.height > LEAST_KEYBOARD
    keyboard.top = view.offsetTop
    keyboard.height = view.height
  }

  onMounted(() => {
    view?.addEventListener('resize', measure)
    view?.addEventListener('scroll', measure)
  })
  onUnmounted(() => {
    view?.removeEventListener('resize', measure)
    view?.removeEventListener('scroll', measure)
  })
  return keyboard
}
