import { onMounted, onUnmounted, reactive, ref, type Ref } from 'vue'

/** Moving and zooming a square map inside a box, with a mouse, fingers or the keyboard. */
export function useMapView(box: Ref<HTMLElement | null>, { maxZoom, onTap }: { maxZoom: number; /** A press that didn't move the map. */ onTap?: (event: PointerEvent) => void }) {
  /** The size of the map on screen at zoom 1, and where its corner is. */
  const size = ref(0)
  const view = reactive({ zoom: 1, x: 0, y: 0 })

  function keepInside() {
    if (!box.value) return
    const { width, height } = box.value.getBoundingClientRect()
    const side = size.value * view.zoom
    const limit = (at: number, room: number) => (side <= room ? (room - side) / 2 : Math.min(0, Math.max(room - side, at)))
    view.x = limit(view.x, width)
    view.y = limit(view.y, height)
  }

  function zoom(by: number, clientX?: number, clientY?: number) {
    const { left, top, width, height } = box.value!.getBoundingClientRect()
    const x = clientX === undefined ? width / 2 : clientX - left
    const y = clientY === undefined ? height / 2 : clientY - top
    const next = Math.min(maxZoom, Math.max(1, view.zoom * by))
    view.x = x - ((x - view.x) / view.zoom) * next
    view.y = y - ((y - view.y) / view.zoom) * next
    view.zoom = next
    keepInside()
  }

  function reset() {
    Object.assign(view, { zoom: 1, x: 0, y: 0 })
    keepInside()
  }

  /** Puts a place in the middle, both 0 to 1 from the top left corner. */
  function focus(x: number, y: number, to = view.zoom) {
    if (!box.value) return
    const { width, height } = box.value.getBoundingClientRect()
    view.zoom = Math.min(maxZoom, Math.max(1, to))
    view.x = width / 2 - x * size.value * view.zoom
    view.y = height / 2 - y * size.value * view.zoom
    keepInside()
  }

  const TAP = 5
  const pointers = new Map<number, PointerEvent>()
  /** Where the press began, until it moves or a second finger joins. */
  let pressed: PointerEvent | null = null

  function pointerdown(event: PointerEvent) {
    if ((event.target as Element).closest('button')) return
    box.value!.setPointerCapture(event.pointerId)
    pressed = pointers.size === 0 && event.button === 0 ? event : null
    pointers.set(event.pointerId, event)
  }

  function pointermove(event: PointerEvent) {
    const before = pointers.get(event.pointerId)
    if (!before) return
    if (pressed && Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY) > TAP) pressed = null
    const other = [...pointers.values()].find((x) => x.pointerId !== event.pointerId)
    if (other) {
      const distance = (a: PointerEvent, b: PointerEvent) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      zoom(distance(event, other) / Math.max(1, distance(before, other)), (event.clientX + other.clientX) / 2, (event.clientY + other.clientY) / 2)
    } else {
      view.x += event.clientX - before.clientX
      view.y += event.clientY - before.clientY
      keepInside()
    }
    pointers.set(event.pointerId, event)
  }

  function pointerup(event: PointerEvent) {
    pointers.delete(event.pointerId)
    if (pressed?.pointerId === event.pointerId) onTap?.(event)
    pressed = null
  }

  function pointercancel(event: PointerEvent) {
    pointers.delete(event.pointerId)
    pressed = null
  }

  function wheel(event: WheelEvent) {
    event.preventDefault()
    zoom(event.deltaY < 0 ? 1.18 : 1 / 1.18, event.clientX, event.clientY)
  }

  function keydown(event: KeyboardEvent) {
    const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[event.key]
    if (step) {
      view.x += step[0]
      view.y += step[1]
      keepInside()
    } else if (event.key === '+' || event.key === '=') zoom(1.4)
    else if (event.key === '-') zoom(1 / 1.4)
    else return
    event.preventDefault()
  }

  let resizes: ResizeObserver | undefined
  onMounted(() => {
    resizes = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      const previous = size.value
      size.value = Math.min(width, height)
      if (previous) {
        view.x *= size.value / previous
        view.y *= size.value / previous
      }
      keepInside()
    })
    resizes.observe(box.value!)
  })
  onUnmounted(() => resizes?.disconnect())

  /** For v-on on the box. */
  const handlers = { pointerdown, pointermove, pointerup, pointercancel, wheel, keydown }
  return { size, view, zoom, reset, focus, handlers }
}
