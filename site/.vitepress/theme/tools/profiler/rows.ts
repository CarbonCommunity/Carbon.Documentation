import type { AssemblyKind, Recording } from './cprf'
import { formatBytes, formatCount, formatTime, splitMethod } from './format'

export interface Column {
  key: string
  label: string
  /** What the number means, shown on hover */
  hint: string
  /** Column title in the CSV file */
  csv: string
  format: (value: number) => string
}

export interface Row {
  key: string
  title: string
  detail: string
  /** Name as the recording has it */
  full: string
  kind?: AssemblyKind
  /** Key of the plugin a method belongs to */
  owner?: string
  values: Record<string, number>
}

export type View = 'plugins' | 'methods' | 'types'

const time: Column = { key: 'time', label: 'Time', hint: 'Time on the main thread, in its own code and in game code it calls', csv: 'time_us', format: formatTime }
const calls: Column = { key: 'calls', label: 'Calls', hint: 'How often its methods ran', csv: 'calls', format: formatCount }
const memory: Column = { key: 'memory', label: 'Memory', hint: 'Memory it asked for. The more, the more often the server pauses to clean up', csv: 'memory_bytes', format: formatBytes }
const exceptions: Column = { key: 'exceptions', label: 'Exceptions', hint: 'Exceptions thrown, over the whole recording', csv: 'exceptions_total', format: formatCount }

export const COLUMNS: Record<View, Column[]> = {
  plugins: [time, calls, memory, exceptions],
  methods: [
    { ...time, key: 'ownTime', label: 'Own time', hint: 'Time in this method, without the recorded methods it calls', csv: 'own_time_us' },
    { ...time, label: 'With inner calls', hint: 'Time from entering the method to leaving it', csv: 'total_time_us' },
    { ...calls, hint: 'How often it ran' },
    memory,
    exceptions,
  ],
  types: [
    { ...memory, hint: 'Memory all new objects of this type took' },
    { ...calls, key: 'count', label: 'Created', hint: 'How many were created', csv: 'created' },
    { key: 'instanceSize', label: 'Size of one', hint: 'One object, without what it points to', csv: 'instance_bytes', format: formatBytes },
  ],
}

/** Everything except these is divided by the length of the recording. */
const TOTALS = new Set(['exceptions', 'instanceSize'])

const KIND_NAMES: Record<AssemblyKind, string> = { assembly: 'Assembly', plugin: 'Plugin', module: 'Module', extension: 'Extension', harmony: 'Harmony mod' }

/** Differences saved by the game have no length to divide by. */
export const isPerSecond = (recording: Recording) => !recording.isDifference && recording.duration > 0

export function rowsOf(recording: Recording, view: View, isMerged: boolean): Row[] {
  const divisor = isPerSecond(recording) ? recording.duration : 1
  // A reloaded plugin is a new assembly with the same base name. Two recordings only match by that.
  const owner = (index: number) => {
    const assembly = recording.assemblies[index]
    if (!assembly) return ''
    return isMerged ? `${assembly.kind}:${assembly.baseName}` : String(index)
  }

  const rows = new Map<string, Row>()
  const add = (row: Row) => {
    for (const key in row.values) {
      if (!TOTALS.has(key)) row.values[key] /= divisor
    }
    const known = rows.get(row.key)
    if (!known) rows.set(row.key, row)
    else for (const key in row.values) known.values[key] = key === 'instanceSize' ? row.values[key] : known.values[key] + row.values[key]
  }

  if (view === 'plugins') {
    const copies = new Map<string, number>()
    for (const x of recording.assemblies) copies.set(x.baseName, (copies.get(x.baseName) ?? 0) + 1)
    recording.assemblies.forEach((x, index) =>
      add({
        key: owner(index),
        // The name counts reloads, as in "Shop (2)". That only says something when both are there.
        title: isMerged || copies.get(x.baseName) === 1 ? x.baseName : x.name,
        detail: KIND_NAMES[x.kind],
        full: x.id,
        kind: x.kind,
        values: { time: x.time, calls: x.calls, memory: x.memory, exceptions: x.exceptions },
      })
    )
  } else if (view === 'methods') {
    recording.methods.forEach((x, index) => {
      const { title, args } = splitMethod(x.name)
      add({
        key: isMerged ? `${owner(x.assembly)}|${x.name}` : String(index),
        title,
        detail: args,
        full: x.name,
        kind: recording.assemblies[x.assembly]?.kind,
        owner: owner(x.assembly),
        values: { ownTime: x.ownTime, time: x.time, calls: x.calls, memory: x.ownMemory, exceptions: x.ownExceptions },
      })
    })
  } else {
    recording.types.forEach((x, index) =>
      add({
        key: isMerged ? x.name : String(index),
        title: x.name.replace(/(?:\w+\.)+(?=\w)/g, ''),
        detail: x.name,
        full: x.name,
        values: { memory: x.memory, count: x.count, instanceSize: x.instanceSize },
      })
    )
  }
  return [...rows.values()]
}

export const CHANGE = 'change'

/** Puts the difference to an earlier recording on every row. What only the earlier one had is there with zeros. */
export function withChange(now: Row[], before: Row[], key: string): Row[] {
  const earlier = new Map(before.map((row) => [row.key, row]))
  const rows = now.map((row) => {
    const old = earlier.get(row.key)?.values[key] ?? 0
    earlier.delete(row.key)
    return { ...row, values: { ...row.values, before: old, [CHANGE]: row.values[key] - old } }
  })
  for (const row of earlier.values()) {
    const old = row.values[key]
    const zeros = Object.fromEntries(Object.keys(row.values).map((name) => [name, 0]))
    rows.push({ ...row, values: { ...zeros, before: old, [CHANGE]: -old } })
  }
  return rows
}
