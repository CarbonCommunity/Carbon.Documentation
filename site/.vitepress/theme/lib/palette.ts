import { reactive } from 'vue'

export const palette = reactive({ isLoaded: false, isOpen: false, query: '' })

export function openPalette(query = '') {
  palette.query = query
  palette.isLoaded = true
  palette.isOpen = true
}

export function listenForPalette() {
  window.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement
    const isTyping = target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)

    if ((event.key === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !isTyping)) {
      event.preventDefault()
      openPalette()
    }
  })
}
