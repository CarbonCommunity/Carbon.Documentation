import { computed, reactive, ref } from 'vue'

type Value = string | number | null | undefined

export interface SortColumn<T> {
  label: string
  /** What rows are compared by. Rows without a value come last, whatever the direction. */
  value: (row: T) => Value
  /** The first press puts the largest on top. */
  isDown?: boolean
  hint?: string
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const isEmpty = (value: Value) => value === null || value === undefined || value === ''

export function compareValues(a: Value, b: Value, isDown = false) {
  if (isEmpty(a) || isEmpty(b)) return Number(isEmpty(a)) - Number(isEmpty(b))
  const order = typeof a === 'number' && typeof b === 'number' ? (a < b ? -1 : a > b ? 1 : 0) : collator.compare(String(a), String(b))
  return isDown ? -order : order
}

/**
 * Sorts a list by the column that is pressed, and the other way around when it's pressed again.
 * A third press goes back to how the list started: by the column `start`, or in the order the rows come in.
 */
export function useSort<T, K extends string>(columns: Record<K, SortColumn<T>>, start?: K, ties?: (a: T, b: T) => number) {
  const all = columns as Record<string, SortColumn<T>>
  const startsDown = !!start && !!columns[start].isDown
  const key = ref<string>(start ?? '')
  const isDown = ref(startsDown)

  function press(next: string) {
    const first = !!all[next]!.isDown
    if (key.value !== next) {
      key.value = next
      isDown.value = first
    } else if (isDown.value === first) isDown.value = !first
    else {
      key.value = start ?? ''
      isDown.value = startsDown
    }
  }

  function apply(rows: readonly T[]): T[] {
    const column = all[key.value]
    if (!column) return [...rows]
    return rows
      .map((row) => ({ row, value: column.value(row) }))
      .sort((a, b) => compareValues(a.value, b.value, isDown.value) || (ties?.(a.row, b.row) ?? 0))
      .map((x) => x.row)
  }

  return reactive({ columns: all as Record<string, Pick<SortColumn<never>, 'label' | 'hint'>>, key, isDown, order: computed(() => `${key.value} ${isDown.value}`), press, apply })
}

/** What a heading needs of it, whatever the rows are. */
export interface Sort {
  columns: Record<string, { label: string; hint?: string }>
  key: string
  isDown: boolean
  press: (key: string) => void
}
