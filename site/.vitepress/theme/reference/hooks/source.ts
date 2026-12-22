import { readFileSync } from 'node:fs'
import { csharpMethod, csharpType } from '../lists/csharp'
import type { Behavior, HookBrief, HookCall } from './hook'

export type { HookBrief, HookCall }

interface RawHook {
  name: string
  fullName?: string
  category: string
  summary?: string
  parameters: { name: string; type: string; byRef?: boolean; optional?: boolean }[]
  returns: string
  behavior: Behavior
  carbonOnly?: boolean
  target?: string
}

/** Some entries only prepare the game for another hook and never call a plugin. */
const isHelper = (hook: RawHook) => hook.behavior === 'Unspecified' && !hook.parameters.length && /\[(patch|cleanup|variable)[^\]]*\]$/i.test(hook.fullName ?? hook.name)

export function readHooks(): RawHook[] {
  const hooks: RawHook[] = JSON.parse(readFileSync(new URL('../../../../../data/hooks.json', import.meta.url), 'utf8'))
  return hooks.filter((hook) => !isHelper(hook))
}

function groupByName(hooks: RawHook[]) {
  const groups = new Map<string, RawHook[]>()
  for (const hook of hooks) {
    const group = groups.get(hook.name)
    if (group) group.push(hook)
    else groups.set(hook.name, [hook])
  }
  return groups
}

/** What returning does is known from the hook itself, and the written descriptions often have it wrong. */
const withoutReturn = (summary = '') =>
  summary
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !sentence.startsWith('Return '))
    .join(' ')

export function briefHooks(hooks: RawHook[]): HookBrief[] {
  return [...groupByName(hooks)].map(([name, calls]) => ({
    name,
    category: calls[0].category,
    summary: withoutReturn(calls.find((call) => call.summary)?.summary),
    targets: [...new Set(calls.flatMap((call) => (call.target ? [csharpMethod(call.target)] : [])))].join(' '),
    ...(calls.some((call) => ['Cancel', 'Override', 'Modify'].includes(call.behavior)) && { canChange: true }),
    ...(calls.every((call) => call.carbonOnly) && { carbonOnly: true }),
  }))
}

/** Where the game's own name is lost, the generator writes "local0". The type makes a better name. */
function readableName({ name, type }: RawHook['parameters'][number]) {
  const simple = type.match(/(\w+)(?:\[\])?$/)?.[1]
  if (!/^local\d+$/.test(name) || !simple || type.startsWith('System.')) return name
  return simple === 'BasePlayer' ? 'player' : simple[0].toLowerCase() + simple.slice(1)
}

/** C# needs every name to be different, and the data sometimes repeats one. */
function nameParameters(parameters: RawHook['parameters']) {
  const names: string[] = []
  for (const name of parameters.map(readableName)) {
    let unique = name
    for (let number = 2; names.includes(unique); number++) unique = `${name}${number}`
    names.push(unique)
  }
  return names
}

/** The same hook can be called from several places. Those that pass and expect the same are listed together. */
export function describeHooks(hooks: RawHook[]): Record<string, HookCall[]> {
  return Object.fromEntries(
    [...groupByName(hooks)].map(([name, group]) => {
      const calls = new Map<string, HookCall>()
      for (const hook of group) {
        const names = nameParameters(hook.parameters)
        const call: HookCall = {
          parameters: hook.parameters.map((x, index) => ({ type: `${x.byRef ? 'ref ' : ''}${csharpType(x.type)}`, name: names[index], ...(x.optional && !x.byRef && { optional: true }) })),
          returns: csharpType(hook.returns),
          behavior: hook.behavior,
          places: [],
        }
        const key = JSON.stringify(call)
        if (!calls.has(key)) calls.set(key, call)
        if (hook.target) calls.get(key)!.places.push({ method: csharpMethod(hook.target), key: hook.fullName ?? hook.name })
      }
      return [name, [...calls.values()].sort((a, b) => b.parameters.length - a.parameters.length)]
    })
  )
}
