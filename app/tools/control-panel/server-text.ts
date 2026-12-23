import type { SavedServer, ServerEntry } from '../server/servers'
import { usesRelay, type Target } from './address'
import { duration, plural } from './format'

/** How it connects. The ID a server has on the relay says nothing to a person, so only its settings show that. */
const wayTo = (target: Target) => (usesRelay(target) ? 'Through the relay' : target.Address)

function lastSeen({ LastSeen: seen }: SavedServer) {
  if (!seen) return ''
  const seconds = (Date.now() - seen.at) / 1000
  const when = seconds < 90 ? 'a moment ago' : `${duration(seconds)} ago`
  return `last online ${when} with ${plural(seen.players, 'player')}`
}

/** What is known about a server that isn't connected. */
export function factsOf(entry: ServerEntry) {
  if (entry.isDemo) return 'Made up in this browser'
  return [wayTo(entry.saved), !entry.saved.Bridge && 'WebRCON', lastSeen(entry.saved)].filter(Boolean).join(', ')
}

/** The same with the map in place of the last visit, for one that is. */
export function factsOnline(entry: ServerEntry, map?: string) {
  if (entry.isDemo) return factsOf(entry)
  return [wayTo(entry.saved), !entry.saved.Bridge && 'WebRCON', map].filter(Boolean).join(', ')
}
