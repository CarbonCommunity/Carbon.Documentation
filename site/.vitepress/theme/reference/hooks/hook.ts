export type Behavior = 'Unspecified' | 'Discarded' | 'Cancel' | 'Override' | 'Modify'

/** What the list needs to find a hook. */
export interface HookBrief {
  name: string
  category: string
  summary: string
  /** Methods it's called from, separated by spaces */
  targets: string
  canChange?: boolean
  carbonOnly?: boolean
}

export interface HookParameter {
  type: string
  name: string
  optional?: boolean
}

/** One way a hook is called. */
export interface HookCall {
  parameters: HookParameter[]
  returns: string
  behavior: Behavior
  /** `key` is the name hooks.json has it under. */
  places: { method: string; key: string }[]
}

/** The generator couldn't read what these hooks pass, which is not the same as passing nothing. */
export const isUnknown = (call: HookCall) => call.behavior === 'Unspecified' && !call.parameters.length

export const articleFor = (type: string) => (/^[aeiou]/i.test(type) ? 'an' : 'a')

const COMMENTS: Partial<Record<Behavior, (type: string) => string>> = {
  Cancel: () => 'anything but null stops it',
  Override: (type) => `${articleFor(type)} ${type} here replaces the game's own result`,
  Modify: (type) => `${articleFor(type)} ${type} here replaces the value the game uses`,
}

export function exampleOf(name: string, call: HookCall) {
  const parameters = call.parameters.map((x) => `${x.type} ${x.name}${x.optional ? ' = default' : ''}`)
  const comment = COMMENTS[call.behavior]?.(call.returns)
  const start = `private ${comment ? 'object' : 'void'} ${name}(`
  const isLong = start.length + parameters.join(', ').length > 62

  return [
    `${start}${isLong ? `\n    ${parameters.join(',\n    ')}` : parameters.join(', ')})`,
    '{',
    `    Puts("${name} was called");`,
    ...(comment ? [`    return null; // ${comment}`] : []),
    '}',
  ].join('\n')
}
