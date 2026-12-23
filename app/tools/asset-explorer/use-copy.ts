import { onScopeDispose, ref } from 'vue'

export function useCopy() {
  const isCopied = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  async function copy(text: string) {
    await navigator.clipboard.writeText(text)
    isCopied.value = true
    clearTimeout(timer)
    timer = setTimeout(() => (isCopied.value = false), 1400)
  }
  onScopeDispose(() => clearTimeout(timer))
  return { isCopied, copy }
}
