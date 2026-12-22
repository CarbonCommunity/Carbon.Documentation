import { ref } from 'vue'

export interface LogEntry {
  id: number
  time: string
  kind: 'AddUi' | 'DestroyUi' | 'info' | 'error'
  summary: string
  detail?: string
}

const MAX = 300

/** What the live preview sent, newest last. */
export const log = ref<LogEntry[]>([])
let count = 0

function add(kind: LogEntry['kind'], summary: string, detail?: string) {
  const time = new Date()
  log.value.push({ id: ++count, time: `${time.toLocaleTimeString('en-GB')}.${String(time.getMilliseconds()).padStart(3, '0')}`, kind, summary, detail })
  if (log.value.length > MAX) log.value.splice(0, log.value.length - MAX)
}

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`)

export function logAddUi(elements: unknown[]) {
  add('AddUi', `${elements.length} element${elements.length === 1 ? '' : 's'}, ${size(JSON.stringify(elements).length)}`, JSON.stringify(elements, null, 2))
}

export const logDestroyUi = (name: string) => add('DestroyUi', name)
export const logInfo = (text: string) => add('info', text)
export const logError = (text: string) => add('error', text)
export const clearLog = () => (log.value = [])
