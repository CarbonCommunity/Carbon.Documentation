import type { ClanLog, ClanRight } from '../server/calls'

export const RIGHT_NAMES: Record<ClanRight, string> = {
  motd: 'Set the message of the day',
  logo: 'Set the logo and color',
  invite: 'Invite players',
  kick: 'Kick members',
  promote: 'Promote members',
  demote: 'Demote members',
  notes: 'Write notes about members',
  logs: 'Read the log',
  score: 'See what earned score',
}

/** What earns score, in the order the game numbers it. */
const SCORES = [
  'Something else',
  'Killed a player of another clan',
  'Killed by a player of another clan',
  'Killed an unarmed player',
  'Destroyed a tool cupboard',
  'Hacked a crate',
  'Opened a hacked crate',
  'Destroyed Bradley',
  'Ran the excavator',
  'Reached the cargo ship',
  'Looted an elite crate',
  'Destroyed the patrol helicopter',
  'Swiped a red keycard',
  'Put a heavy fuse in the power plant',
  'Looted a satellite',
  'Ran the water treatment plant',
  'Launched a satellite',
  'Started the oil rig’s fuel switch',
]

export const nameOfScore = (type: number) => SCORES[type] ?? SCORES[0]

/** `name` turns a Steam ID into who that is. */
export function describeLog({ event, args: [a, b, c, d] }: ClanLog, name: (steamId: string) => string) {
  switch (event) {
    case 'founded':
      return `${name(a)} founded the clan`
    case 'set_motd':
      return `${name(a)} set the message of the day to “${b}”`
    case 'set_logo':
      return `${name(a)} changed the logo`
    case 'set_color':
      return `${name(a)} changed the color to ${b.startsWith('#') ? b : `#${b}`}`
    case 'invite':
      return `${name(a)} invited ${name(b)}`
    case 'decline_invite':
      return `${name(a)} declined the invitation`
    case 'cancel_invite':
      return `${name(a)} took back the invitation of ${name(b)}`
    case 'accept_invite':
      return `${name(a)} joined`
    case 'leave':
      return `${name(a)} left`
    case 'kick':
      return `${name(a)} kicked ${name(b)}`
    case 'change_role':
      return `${name(a)} changed ${name(b)} from ${c} to ${d}`
    case 'set_notes':
      return c ? `${name(a)} wrote about ${name(b)}: “${c}”` : `${name(a)} removed the notes about ${name(b)}`
    case 'create_role':
      return `${name(a)} created the role ${b}`
    case 'update_role':
      return `${name(a)} changed what the role ${b} may do`
    case 'update_role_renamed':
      return `${name(a)} renamed the role ${b} to ${c}`
    case 'swap_roles':
      return `${name(a)} swapped the ranks of ${b} and ${c}`
    case 'delete_role':
      return `${name(a)} deleted the role ${b}`
    default:
      return [event.replaceAll('_', ' '), ...[a, b, c, d].filter(Boolean).map(name)].join(' ')
  }
}
