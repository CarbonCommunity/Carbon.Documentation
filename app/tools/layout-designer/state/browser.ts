import { onBeforeUnmount, onMounted, ref, watch, type Ref, type WatchSource } from 'vue'

/** Listens for as long as the component is there. */
export function onWindow<K extends keyof WindowEventMap>(event: K, handler: (e: WindowEventMap[K]) => void, capture = false) {
  onMounted(() => window.addEventListener(event, handler, { capture }))
  onBeforeUnmount(() => window.removeEventListener(event, handler, { capture }))
}

export function useSize(target: Ref<HTMLElement | null | undefined>) {
  const width = ref(0)
  const height = ref(0)
  const observer = new ResizeObserver(([entry]) => {
    width.value = entry.contentRect.width
    height.value = entry.contentRect.height
  })
  watch(target, (el, old) => {
    if (old) observer.unobserve(old)
    if (el) observer.observe(el)
  })
  onMounted(() => target.value && observer.observe(target.value))
  onBeforeUnmount(() => observer.disconnect())
  return { width, height }
}

/** Runs once things have been quiet for `delay` ms. Calling the result stops it, along with a run that is still due. */
export function watchQuiet(sources: WatchSource<unknown>[] | (WatchSource<unknown> | object)[], run: () => void, delay: number): () => void {
  let timer = 0
  const stop = watch(
    sources as WatchSource<unknown>[],
    () => {
      clearTimeout(timer)
      timer = window.setTimeout(run, delay)
    },
    { deep: true }
  )
  return () => {
    clearTimeout(timer)
    stop()
  }
}

/** Follows a press until the button is let go, also outside of the window. Returns what ends it early. */
export function trackPointer(move: (e: PointerEvent) => void, done: () => void): () => void {
  const stop = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    window.removeEventListener('blur', stop)
    done()
  }
  const onMove = (e: PointerEvent) => (e.buttons === 0 && e.pointerType === 'mouse' ? stop() : move(e))
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
  window.addEventListener('blur', stop)
  return stop
}
