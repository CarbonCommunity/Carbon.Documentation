import { shallowRef } from 'vue'

export interface Question {
  title: string
  text: string
  /** The button that goes ahead. */
  confirm: string
  isDangerous?: boolean
  /** Has to be typed before the button works. */
  typed?: string
  /** Asks for a line of text along the way. */
  input?: { label: string; value: string; maxLength?: number; suggestions?: string[] }
}

export const question = shallowRef<(Question & { answer: (value: string | null) => void }) | null>(null)

/** Shows the question. Gives the text of its input, or an empty text without one. Null when cancelled. */
export function ask(options: Question) {
  question.value?.answer(null)
  return new Promise<string | null>((resolve) => {
    question.value = {
      ...options,
      answer(value) {
        question.value = null
        resolve(value)
      },
    }
  })
}
