import { ref, shallowRef } from 'vue'

export interface Question {
  title: string
  text?: string
  confirm: string
  danger?: boolean
  /** Asks for a line of text too. */
  field?: { label: string; value: string; suggestions?: string[]; canBeEmpty?: boolean; hint?: string }
}

interface Open extends Question {
  answer: (value: string | null) => void
}

export const question = shallowRef<Open | null>(null)

function ask(q: Question): Promise<string | null> {
  question.value?.answer(null)
  return new Promise((resolve) => {
    question.value = {
      ...q,
      answer(value) {
        question.value = null
        resolve(value)
      },
    }
  })
}

export const confirmDialog = async (q: Omit<Question, 'field'>) => (await ask(q)) !== null
export const promptDialog = (q: Question & { field: NonNullable<Question['field']> }) => ask(q)

// ---------- Notices ----------

export const notice = ref<{ text: string; isBad: boolean } | null>(null)
let timer = 0

export function notify(text: string, isBad = false) {
  notice.value = { text, isBad }
  clearTimeout(timer)
  timer = window.setTimeout(() => (notice.value = null), isBad ? 9000 : 4000)
}
