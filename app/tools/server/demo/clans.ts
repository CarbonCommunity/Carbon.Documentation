import type { BinaryWriter } from '../protocol'
import type { Reader } from '../types'

/** Teams and clans of the demo's players, who are numbered like their names. */

const NOW = Date.now()
const HOUR = 3_600_000
const DAY = 24 * HOUR

interface DemoClan {
  id: number
  name: string
  color: number
  score: number
  founded: number
  motd: string
  mark: string
  roles: [name: string, rights: number[]][]
  members: { player: number; role: number; notes?: string }[]
  invites: number[]
  log: [event: string, ...args: (number | string)[]][]
  scores: [type: number, score: number, player: number, multiplier?: number][]
  chat: [player: number, message: string][]
}

/** The leader comes first. */
export const TEAMS = [[0, 1, 2, 3], [5, 6, 14], [8, 9], [11, 12, 17, 18, 20], [21]]
const INVITED: Record<number, number[]> = { 5: [10], 11: [4, 22] }

const CLANS: DemoClan[] = [
  {
    id: 4,
    name: 'Dome Rats',
    color: 0xe8743b,
    score: 1840,
    founded: 26 * DAY,
    motd: 'Raid on Saturday, 20:00.\nBring diesel and leave the good rifles at home.',
    mark: 'DR',
    roles: [['Leader', [0, 1, 2, 3, 4, 5, 6, 7, 8]], ['Officer', [0, 2, 3, 6, 7, 8]], ['Member', [8]]],
    members: [{ player: 0, role: 1 }, { player: 3, role: 1 }, { player: 1, role: 2, notes: 'Builds the bases' }, { player: 2, role: 3 }, { player: 16, role: 3, notes: 'On holiday until January' }],
    invites: [7],
    log: [['invite', 1, 7], ['set_motd', 0, 'Raid on Saturday, 20:00.'], ['set_notes', 0, 16, 'On holiday until January'], ['change_role', 0, 1, 'Member', 'Officer'], ['accept_invite', 16], ['set_color', 0, 'E8743B'], ['set_logo', 0], ['create_role', 0, 'Officer'], ['founded', 0]],
    scores: [[7, 50, 0], [6, 10, 2], [8, 3, 1, 40], [11, 50, 3], [12, 5, 0]],
    chat: [[0, 'heli is coming back around'], [2, 'on my way'], [1, 'doors are locked, code is the same']],
  },
  {
    id: 7,
    name: 'Old Harbor',
    color: 0x4f9fd8,
    score: 965,
    founded: 19 * DAY,
    motd: 'Shop at the harbor is open. Prices are fixed, no haggling.',
    mark: 'OH',
    roles: [['Leader', [0, 1, 2, 3, 4, 5, 6, 7, 8]], ['Member', [8]]],
    members: [{ player: 5, role: 1 }, { player: 6, role: 2 }, { player: 14, role: 2 }],
    invites: [],
    log: [['kick', 5, 19], ['accept_invite', 14], ['set_motd', 5, 'Shop at the harbor is open.'], ['founded', 5]],
    scores: [[9, 10, 5], [17, 5, 6], [10, 5, 14]],
    chat: [],
  },
  {
    id: 9,
    name: 'Green Thumbs',
    color: 0x7fb24a,
    score: 120,
    founded: 5 * DAY,
    motd: '',
    mark: '',
    roles: [['Leader', [0, 1, 2, 3, 4, 5, 6, 7, 8]], ['Member', [8]]],
    members: [{ player: 21, role: 1 }],
    invites: [],
    log: [['founded', 21]],
    scores: [],
    chat: [],
  },
]

export interface ClanPlayer {
  steamId: bigint
  name: string
  isOnline: boolean
}

type Write = (writer: BinaryWriter, args: Reader) => void

function writeList<T>(w: BinaryWriter, items: readonly T[], write: (item: T) => void) {
  w.int32(items.length)
  items.forEach(write)
}

function logoOf({ mark, color }: DemoClan) {
  if (!mark) return new Uint8Array()
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 })
  const context = canvas.getContext('2d')!
  context.fillStyle = `#${color.toString(16).padStart(6, '0')}`
  context.fillRect(0, 0, 256, 256)
  context.fillStyle = '#1d1b1a'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.font = '800 130px sans-serif'
  context.fillText(mark, 128, 138)
  return Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (x) => x.charCodeAt(0))
}

/** What the server says about teams and clans. */
export function clanAnswers(players: readonly ClanPlayer[], started: number): Record<string, Write> {
  const idOf = (player: number) => players[player].steamId
  const logos = new Map<number, Uint8Array>()
  const logo = (clan: DemoClan) => {
    if (!logos.has(clan.id)) logos.set(clan.id, logoOf(clan))
    return logos.get(clan.id)!
  }

  const writePeople = (w: BinaryWriter, people: Iterable<number>) =>
    writeList(w, [...new Set(people)], (i) => {
      w.uint64(idOf(i))
      w.string(players[i].name)
      // The last ones left the map.
      w.int32(players[i].isOnline ? 2 : i > 18 ? 0 : 1)
    })
  const time = (w: BinaryWriter, ago: number) => w.int64(BigInt(NOW - Math.round(ago)))

  function writeSummary(w: BinaryWriter, clan: DemoClan) {
    w.int64(BigInt(clan.id))
    w.string(clan.name)
    w.int32(clan.color)
    w.int64(BigInt(clan.score))
    time(w, clan.founded)
    w.int32(clan.members.length)
    w.int32(100)
    w.int32(clan.members.filter((x) => players[x.player].isOnline).length)
    w.int32(logo(clan).length)
  }

  return {
    Teams: (w) => {
      w.int32(8)
      writeList(w, TEAMS, (team) => {
        w.uint64(BigInt(team[0] + 1))
        w.string(team[0] === 11 ? 'Copper Crew' : '')
        w.uint64(idOf(team[0]))
        w.int32(Math.floor(Date.now() / 1000) - started - team[0] * 4000)
        writeList(w, team, (i) => w.uint64(idOf(i)))
        writeList(w, INVITED[team[0]] ?? [], (i) => w.uint64(idOf(i)))
      })
      writePeople(w, [...TEAMS.flat(), ...Object.values(INVITED).flat()])
    },
    Clans: (w) => {
      w.bool(true)
      const leadersOf = (clan: DemoClan) => clan.members.filter((x) => x.role === 1).map((x) => x.player)
      writeList(w, CLANS, (clan) => {
        writeSummary(w, clan)
        writeList(w, leadersOf(clan), (i) => w.uint64(idOf(i)))
      })
      writePeople(w, CLANS.flatMap(leadersOf))
    },
    ClanDetails: (w, r) => {
      const id = Number(r.int64())
      const clan = CLANS.find((x) => x.id === id)
      w.bool(!!clan)
      if (!clan) return
      const [leader] = clan.members
      writeSummary(w, clan)
      w.uint64(idOf(leader.player))
      w.string(clan.motd)
      time(w, 2 * DAY)
      w.uint64(clan.motd ? idOf(leader.player) : 0n)
      writeList(w, clan.roles, ([name, rights]) => {
        const rank = clan.roles.findIndex((x) => x[0] === name) + 1
        w.int32(rank)
        w.int32(rank)
        w.string(name)
        for (let i = 0; i < 9; i++) w.bool(rights.includes(i))
      })
      writeList(w, clan.members, ({ player, role, notes }) => {
        w.uint64(idOf(player))
        w.int32(role)
        time(w, clan.founded / (player + 1))
        time(w, players[player].isOnline ? 0 : player * HOUR)
        w.string(notes ?? '')
      })
      writeList(w, clan.invites, (player) => {
        w.uint64(idOf(player))
        w.uint64(idOf(leader.player))
        time(w, 5 * HOUR)
      })
      writeList(w, clan.log, (entry) => {
        const [event, ...args] = entry
        time(w, (clan.founded * (clan.log.indexOf(entry) + 1)) / clan.log.length)
        w.string(event)
        for (let i = 0; i < 4; i++) w.string(typeof args[i] === 'number' ? idOf(args[i] as number).toString() : String(args[i] ?? ''))
      })
      writeList(w, clan.scores, (entry) => {
        const [type, score, player, multiplier = 1] = entry
        time(w, (clan.scores.indexOf(entry) + 1) * 7 * HOUR)
        w.int32(type)
        w.int32(score)
        w.int32(multiplier)
        w.uint64(idOf(player))
        w.uint64(0n)
      })
      writeList(w, clan.chat, (entry) => {
        w.uint64(idOf(entry[0]))
        w.string(players[entry[0]].name)
        w.string(entry[1])
        time(w, (clan.chat.length - clan.chat.indexOf(entry)) * 70_000)
      })
      const mentioned = clan.log.flatMap((x) => x.slice(1).filter((arg) => typeof arg === 'number'))
      writePeople(w, [...clan.members.map((x) => x.player), ...clan.invites, ...mentioned, ...clan.scores.map((x) => x[2])])
    },
    ClanLogo: (w, r) => {
      const id = Number(r.int64())
      const clan = CLANS.find((x) => x.id === id)
      const data = clan ? logo(clan) : new Uint8Array()
      w.int32(data.length)
      w.bytes(data)
    },
  }
}
