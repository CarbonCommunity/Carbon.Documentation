import { data as rows } from '../../reference/commands/commands.data'
import { consoleCommands } from '../server/calls'
import type { Session } from './session'

export interface Suggestion {
  name: string
  help: string
}

const MAX = 30
/** Servers don't answer calls they don't have, so this is how long finding out takes. */
const PATIENCE = 2000

/** Carbon's own commands, for servers that can't be asked. */
const KNOWN = rows.filter((x) => x.kind !== 'chat').map((x) => ({ name: x.name, help: x.help ?? '' }))
const HELP = new Map(KNOWN.map((x) => [x.name.toLowerCase(), x.help]))

/** 0 starts with the text, 1 has it after a dot, 2 has it anywhere, the same order the server uses. */
function rank(name: string, needle: string) {
  const at = name.toLowerCase().indexOf(needle)
  return at < 0 ? -1 : at === 0 ? 0 : name[at - 1] === '.' ? 1 : 2
}

function searchKnown(text: string): Suggestion[] {
  const needle = text.toLowerCase()
  return KNOWN.map((x) => ({ ...x, rank: rank(x.name, needle) }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .slice(0, MAX)
}

/** Asks the server for commands, which includes Rust's and those of plugins. Falls back to Carbon's own. */
export function commandSuggester(session: Session) {
  const { link } = session
  let canAsk: boolean | null = link.kind === 'rcon' ? false : null
  let misses = 0

  async function ask(text: string) {
    try {
      const found = await consoleCommands(link, text, MAX, PATIENCE)
      canAsk = true
      misses = 0
      return found.map(({ name, help }) => ({ name, help: help || HELP.get(name.toLowerCase()) || '' }))
    } catch {
      // Once can be a slow moment. Twice in a row means it isn't there.
      if (++misses > 1) canAsk = false
      return null
    }
  }

  // Finds out early, so the first letters typed don't wait for it.
  if (canAsk === null) void ask('c.version').then((x) => x ?? ask('c.version'))

  return async (text: string): Promise<Suggestion[]> => {
    if (canAsk) {
      const found = await ask(text)
      if (found) return found
    }
    return session.data.carbon ? searchKnown(text) : []
  }
}
