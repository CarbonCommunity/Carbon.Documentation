import type { Editor } from '../editor'

/** Further than this it is a drag, and not a click with a shaky hand. */
const FAR = 5

/** Starts with a press on a prefab in the library. Moving it over the map shows it there, and letting go places it. */
export function dragPrefab(event: PointerEvent, editor: Editor, take: () => void) {
  // On touch screens a drag scrolls the list.
  if (event.button !== 0 || event.pointerType === 'touch') return
  const card = event.currentTarget as HTMLElement
  const { place } = editor
  const before = { tool: editor.tool.value, path: place.path, custom: place.custom, category: place.category, isScatter: place.isScatter }
  let picture: HTMLElement | null = null

  const move = (to: PointerEvent) => {
    if (!picture) {
      if (Math.hypot(to.clientX - event.clientX, to.clientY - event.clientY) < FAR) return
      picture = card.cloneNode(true) as HTMLElement
      Object.assign(picture.style, { position: 'fixed', top: '0', left: '0', zIndex: '100', width: `${card.offsetWidth}px`, height: `${card.offsetHeight}px`, pointerEvents: 'none' })
      card.closest('.map-editor')!.append(picture)
      document.documentElement.style.cursor = 'grabbing'
      place.isScatter = false
      take()
      editor.tool.value = 'place'
    }
    // Until its model is there, the picture stays with the mouse.
    const isShown = editor.dragOver(to)
    picture.style.visibility = isShown ? 'hidden' : 'visible'
    picture.style.transform = `translate(${to.clientX + 10}px, ${to.clientY + 10}px)`
  }

  const end = (isDropped: boolean, at?: PointerEvent) => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', drop)
    removeEventListener('pointercancel', cancel)
    removeEventListener('keydown', press, true)
    if (!picture) return
    picture.remove()
    document.documentElement.style.cursor = ''
    // Letting go over the same card would click it.
    addEventListener('click', stop, true)
    setTimeout(() => removeEventListener('click', stop, true))
    const placed = isDropped && at ? editor.dropPrefab(at) : []
    editor.dragOver(null)
    Object.assign(place, { path: before.path, custom: before.custom, category: before.category, isScatter: before.isScatter })
    editor.tool.value = placed.length ? 'select' : before.tool
    if (placed.length) editor.select(placed)
  }
  const stop = (click: Event) => {
    click.preventDefault()
    click.stopPropagation()
  }
  const drop = (at: PointerEvent) => end(true, at)
  const cancel = () => end(false)
  const press = (key: KeyboardEvent) => {
    if (key.key !== 'Escape') return
    key.preventDefault()
    key.stopImmediatePropagation()
    end(false)
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', drop)
  addEventListener('pointercancel', cancel)
  addEventListener('keydown', press, true)
}
