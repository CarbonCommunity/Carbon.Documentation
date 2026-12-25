import { onMounted, onUnmounted, ref } from 'vue'

/** The current time, for things that count. */
export function useNow(interval = 1000) {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setInterval>
  onMounted(() => (timer = setInterval(() => (now.value = Date.now()), interval)))
  onUnmounted(() => clearInterval(timer))
  return now
}
