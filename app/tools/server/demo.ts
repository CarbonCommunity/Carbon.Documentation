import { shallowRef } from 'vue'
import { CONTENT_KINDS, PERMISSIONS, type ChatMessage, type LogLine, type LogType } from './calls'
import { clanAnswers, TEAMS } from './demo/clans'
import { CHATTER, DEMO_MODULES, DEMO_PLUGINS, LOADOUTS, LOGS, NAMES, type DemoItem } from './demo/content'
import { CREATIONS } from './demo/creations'
import { worldEntities, worldPosition, type DemoEntity } from './demo/entities'
import { PROTOCOL, recordingFile } from './demo/recording'
import { demoFiles } from './demo/files'
import { FLOOR, HEIGHT, IMAGE_SIZE, MONUMENTS, RESOLUTION, WORLD_SIZE, heightAt, mapImage, terrainBytes } from './demo/world'
import { CallError, Link } from './link'
import { BinaryReader, BinaryWriter, prefabId, rpcId } from './protocol'
import type { Reader, SignedIn, Writer } from './types'

interface DemoPlayer {
  steamId: bigint
  netId: bigint
  name: string
  isOnline: boolean
  ping: number
  address: string
  joined: number
  health: number
  /** 0 to 1 across the map. */
  x: number
  y: number
  heading: number
  team: bigint[]
  inventory: { container: number; position: number; shortName: string; id: number; amount: number; condition?: number }[]
}

/** What an entity is saved as. */
type SavedEntity = Record<'NetId' | 'Owner' | 'Skin', string> &
  Record<'PosX' | 'PosY' | 'PosZ' | 'RotX' | 'RotY' | 'RotZ', number> &
  Record<'CombatEntity' | 'PlayerEntity', Record<string, number>>

type Answer = (writer: BinaryWriter, args: Reader) => void | false | Promise<void | false>

const now = () => Math.floor(Date.now() / 1000)
const pick = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)]
const between = (from: number, to: number) => from + Math.random() * (to - from)
const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value))
const plain = (name: string) => name.replace(/\.[^.]+$/, '')

const FOLDER = '/home/rust/server/carbon/profiles'
const BOOTED = now() - 3 * 86400 - 4210
const [MAIN, BELT, WEAR, BACKPACK, DROP, DELETE] = [0, 1, 2, 3, 10, 11]
/** The clothing slot for backpacks. */
const BACKPACK_SLOT = 7
const SLOTS: Record<number, number> = { [MAIN]: 24, [BELT]: 6, [WEAR]: 8, [BACKPACK]: 28 }

/** Somewhere on land. */
function spot() {
  for (;;) {
    const [x, y] = [between(0.12, 0.88), between(0.12, 0.88)]
    if (heightAt(x, y) > 3) return { x, y }
  }
}

/**
 * A made-up server inside the page. It speaks the same messages as a real one, so everything
 * works on it: nothing here leaves the browser.
 */
export class DemoConnection extends Link {
  readonly kind = 'demo'
  readonly account = shallowRef<SignedIn | null>({ steamId: '76561198000000001', name: 'You', isOwner: true })

  private readonly timers: ReturnType<typeof setTimeout>[] = []
  private nextAnswer = 0
  private readonly players: DemoPlayer[]
  private readonly entities: DemoEntity[] = []
  private readonly logs: LogLine[] = []
  private readonly chat: ChatMessage[] = []
  /** The server loads a plugin again when its file changes. */
  private readonly files = demoFiles(this.logs, (plugin) => this.after(700, () => this.load(plugin)), (plugin) => this.after(300, () => this.unload(plugin)))
  /** The files that are loaded, and since when. */
  private readonly loaded = new Map(DEMO_PLUGINS.slice(0, 5).map((x) => [x.file, BOOTED]))
  private readonly groups = new Map<string, Set<string>>([
    ['admin', new Set(['homes.admin', 'homes.use', 'loottables.edit', 'starterkit.edit', 'vanish.allow'])],
    ['default', new Set(['homes.use', 'starterkit.use', 'nightskip.vote'])],
    ['vip', new Set(['homes.vip', 'raidalarm.use'])],
  ])
  private readonly users = new Map<string, { name: string; permissions: Set<string>; groups: Set<string> }>()
  private creations = CREATIONS.map((x, i) => ({ ...x, netId: BigInt(70_900 - i * 41), files: x.files ?? [], ...spot() }))
  private recordings = [
    { name: 'profile-2026_12_21_204114', size: 84_113, time: now() - 61_200, duration: 30 },
    { name: 'profile-2026_12_19_181502', size: 212_874, time: now() - 240_500, duration: 120 },
  ]
  private accounts = [
    { steamId: '76561198000000001', name: 'You', isOwner: true, devices: [{ name: 'This browser', lastUsed: now() }], allowed: PERMISSIONS.map(() => true) },
    { steamId: '76561198000000002', name: 'Mia', isOwner: false, devices: [{ name: 'Firefox on Linux', lastUsed: now() - 7_400 }, { name: 'Safari on iOS', lastUsed: now() - 190_000 }], allowed: PERMISSIONS.map((x) => x === 'players_ip') },
    { steamId: '76561198000000003', name: 'Jonas', isOwner: false, devices: [], allowed: PERMISSIONS.map(() => false) },
  ]
  private accountGroups = [
    { name: 'Moderators', allowed: PERMISSIONS.map((x) => /^(console_view|chat_|players_view|players_inventory|map_)/.test(x)), members: ['76561198000000002'] },
    { name: 'Content team', allowed: PERMISSIONS.map((x) => /^content_/.test(x)), members: ['76561198000000002', '76561198000000003'] },
  ]
  private recordingSince: number | null = null
  private framerate = 58
  private booted = BOOTED
  /** Goes up with every restart that is started or stopped, which ends the one before. */
  private restartRun = 0
  private isRestarting = false
  /** Minutes the clock in the game was moved by. */
  private clockShift = 0

  constructor() {
    super()
    this.players = NAMES.map((name, i) => {
      const steamId = 76561198000000000n + BigInt(7919 * (i + 11) * 1013)
      this.users.set(steamId.toString(), { name, permissions: new Set(i === 3 ? ['homes.vip'] : []), groups: new Set(i === 0 ? ['default', 'admin'] : i % 5 === 1 ? ['default', 'vip'] : ['default']) })
      const loadout = LOADOUTS[i % LOADOUTS.length]
      const slots = (container: number, items: DemoItem[]) => items.map(([shortName, id, amount, condition], position) => ({ container, position, shortName, id, amount, condition }))
      return {
        steamId,
        netId: BigInt(48_210 + i * 137),
        name,
        isOnline: i < 14,
        ping: Math.round(between(18, 140)),
        address: `203.0.113.${20 + i}:${50_000 + i * 31}`,
        joined: now() - Math.round(between(120, 14_000)),
        health: Math.round(between(35, 100)),
        ...spot(),
        heading: between(0, Math.PI * 2),
        team: [],
        inventory: [...slots(MAIN, loadout.main), ...slots(BELT, loadout.belt), ...slots(WEAR, loadout.wear), ...(loadout.backpack ? [{ container: WEAR, position: BACKPACK_SLOT, shortName: 'largebackpack', id: -907422733, amount: 1 }, ...slots(BACKPACK, loadout.backpack)] : [])],
      }
    })
    for (const members of TEAMS) {
      const team = members.map((i) => this.players[i].steamId)
      for (const i of members) this.players[i].team = team
    }
    Object.assign(this.answers, clanAnswers(this.players, BOOTED), this.files.answers)

    // Not everyone has a base.
    this.entities.push(...worldEntities(this.players.slice(0, 20).map((x) => x.steamId), spot))
    for (const player of this.players) {
      this.entities.push({
        netId: player.netId,
        name: 'assets/prefabs/player/player.prefab',
        shortName: 'player',
        type: 'BasePlayer',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        owner: 0n,
        skin: 0n,
        health: player.health,
        maxHealth: 100,
        vitals: [184, 250, 312, 500, 0, 500, 0, 100],
      })
    }

    for (let i = 40; i > 0; i--) this.logs.push(this.line(...pick(LOGS), now() - i * 47))
    for (let i = 12; i > 0; i--) this.chat.push(this.message(pick(this.online), pick(CHATTER), now() - i * 140))
  }

  open() {
    this.state.value = { status: 'connecting' }
    this.after(500, () => {
      this.state.value = { status: 'online' }
      this.every(1000, 1000, () => this.tick())
      this.every(2500, 9000, () => this.log(...pick(LOGS)))
      this.every(7000, 20_000, () => this.say(this.message(pick(this.online), pick(CHATTER), now())))
      this.every(25_000, 60_000, () => this.comeOrGo())
    })
  }

  retry() {
    this.close()
    this.open()
  }

  close() {
    this.timers.splice(0).forEach(clearTimeout)
    this.rejectAll()
    this.state.value = { status: 'idle' }
  }

  protected transmit(name: string, write?: (writer: Writer) => void) {
    const args = new BinaryWriter()
    write?.(args)
    const bytes = args.finish()
    this.traffic.sent += bytes.length + 8
    this.traffic.messagesSent++

    const answer = this.answers[name]
    if (!answer) throw new CallError('timeout', 'The demo server doesn’t have this.')
    // In the order they were sent, like a real server. Timers drop parts of a millisecond, so there is a whole one between two.
    this.nextAnswer = Math.max(this.nextAnswer + 1, performance.now() + between(30, 110))
    this.after(this.nextAnswer - performance.now(), async () => {
      const reply = new BinaryWriter()
      if ((await answer(reply, new BinaryReader(bytes))) !== false) this.push(name, reply)
    })
  }

  private after(delay: number, run: () => void) {
    this.timers.push(setTimeout(run, delay))
  }

  private every(from: number, to: number, run: () => void) {
    this.after(between(from, to), () => {
      run()
      this.every(from, to, run)
    })
  }

  private push(name: string, writer: BinaryWriter) {
    if (this.state.value.status !== 'online') return
    const body = writer.finish()
    this.traffic.received += body.length + 8
    this.traffic.messagesReceived++
    this.receive(rpcId(name), body)
  }

  // ---------- What happens by itself ----------

  private get online() {
    return this.players.filter((x) => x.isOnline)
  }

  private tick() {
    this.framerate = clamp(this.framerate + between(-3, 3) + (58 - this.framerate) * 0.1, 31, 64)
    for (const player of this.online) {
      player.heading += between(-0.4, 0.4)
      const x = player.x + Math.cos(player.heading) * 0.0016
      const y = player.y + Math.sin(player.heading) * 0.0016
      if (heightAt(x, y) > 1) Object.assign(player, { x, y })
      else player.heading += Math.PI
      player.health = clamp(player.health + between(-2, 2.4), 8, 100)
      player.ping = Math.round(clamp(player.ping + between(-6, 6), 12, 220))
    }
  }

  private comeOrGo() {
    const player = pick(this.players)
    if (player.isOnline && this.online.length > 8) this.leave(player, 'disconnecting: disconnect')
    else if (!player.isOnline) {
      Object.assign(player, { isOnline: true, joined: now() })
      this.log('Log', `${player.address}/${player.steamId}/${player.name} joined [windows/${player.steamId}]`)
    }
  }

  private leave(player: DemoPlayer, reason: string) {
    player.isOnline = false
    this.log('Log', `${player.address}/${player.steamId}/${player.name} ${reason}`)
  }

  private line(type: LogType, message: string, time: number): LogLine {
    return { type, message, time }
  }

  private message(player: DemoPlayer, message: string, time: number): ChatMessage {
    return { channel: pick([0, 0, 0, 1, 4]), message, userId: player.steamId.toString(), username: player.name, color: player.steamId === this.players[0].steamId ? '#af5' : '#5af', time }
  }

  private log(type: LogType, message: string) {
    const line = this.line(type, message, now())
    this.logs.push(line)
    const writer = new BinaryWriter()
    writeLog(writer, line)
    this.push('ConsoleLog', writer)
  }

  private say(message: ChatMessage) {
    this.chat.push(message)
    const writer = new BinaryWriter()
    writeChat(writer, message)
    this.push('ChatLog', writer)
  }

  // ---------- Commands ----------

  private find(text = '') {
    return this.players.find((x) => x.steamId.toString() === text || x.name.toLowerCase() === text.toLowerCase())
  }

  private readonly commands: Record<string, (args: string[]) => string> = {
    'c.version': () => 'Carbon v3.0.0 on Rust 2618 (demo server)',
    'c.plugins': () => ['Loaded plugins:', ...DEMO_PLUGINS.filter((x) => this.loaded.has(x.file)).map((x) => `  ${x.name} v${x.version} by ${x.author}`)].join('\n'),
    'c.webpanel.connected': () => 'c.webpanel.connected: "True"',
    fps: () => `${Math.round(this.framerate)} FPS`,
    status: () =>
      [
        'hostname: Carbon demo server',
        `players : ${this.online.length} (100 max) (0 queued) (0 joining)`,
        '',
        'id                name             ping',
        ...this.online.map((x) => `${x.steamId} ${x.name.padEnd(16)} ${x.ping}`),
      ].join('\n'),
    kick: ([who, reason = 'no reason given']) => {
      const player = this.find(who)
      if (!player?.isOnline) return 'Player not found'
      this.leave(player, `kicked: ${reason}`)
      return `Kicked: ${player.name}`
    },
    banid: ([who, , reason = 'no reason']) => {
      const player = this.find(who)
      if (player?.isOnline) this.leave(player, `banned: ${reason}`)
      return `Banned User: ${who} - ${player?.name ?? 'unnamed'} for "${reason}"`
    },
    say: (args) => {
      this.say({ channel: 2, message: args.join(' '), userId: '0', username: 'SERVER', color: '#eee', time: now() })
      return ''
    },
    restart: ([seconds = '300']) => {
      const run = ++this.restartRun
      const count = (left: number) => {
        if (run !== this.restartRun) return
        if (left <= 0) {
          this.isRestarting = false
          this.booted = now()
          return this.log('Log', 'The demo server only acts as if it restarted')
        }
        if (left === Number(seconds) || left % 60 === 0 || (left < 300 && left % 30 === 0) || (left < 60 && left % 10 === 0) || left < 10) this.log('Log', `Restarting in ${left} seconds`)
        this.after(1000, () => count(left - 1))
      }
      // Like the real one, this stays on when the countdown is stopped.
      this.isRestarting = true
      if (Number(seconds) >= 0) count(Number(seconds))
      return ''
    },
    'server.save': () => {
      this.after(400, () => this.log('Log', 'Saving complete'))
      return ''
    },
    'env.time': ([hour]) => {
      if (hour !== undefined) this.clockShift = Number(hour) * 60 - ((now() * 0.6) % 1440)
      return `env.time: "${hour ?? ''}"`
    },
    'c.reload': ([name = '']) => {
      const plugin = DEMO_PLUGINS.find((x) => plain(x.file).toLowerCase() === name.toLowerCase())
      if (!plugin) return `Couldn't find plugin or plugin with name '${name}'`
      this.after(600, () => this.load(plugin.file))
      return ''
    },
    'c.group': ([action, name = '']) => {
      if (action === 'add') {
        if (this.groups.has(name)) return `Group '${name}' already exists.`
        this.groups.set(name, new Set())
        return `Added group '${name}'`
      }
      if (action !== 'remove') return 'Syntax: c.group <add|remove> <group>'
      if (!this.groups.delete(name)) return `Group '${name}' could not be found.`
      for (const user of this.users.values()) user.groups.delete(name)
      return `Removed group '${name}'`
    },
    'inventory.giveto': ([who, shortName, amount = '1']) => {
      const player = this.find(who)
      if (!player) return "Couldn't find player!"
      const id = LOADOUTS.flatMap((x) => [...x.main, ...x.belt, ...x.wear]).find((x) => x[0] === shortName)?.[1]
      if (id === undefined) return 'Invalid Item!'
      const position = Array.from({ length: SLOTS[MAIN] }, (_, i) => i).find((i) => !player.inventory.some((x) => x.container === MAIN && x.position === i))
      if (position === undefined) return "Couldn't give item (inventory full?)"
      player.inventory.push({ container: MAIN, position, shortName, id, amount: Number(amount) || 1 })
      return ''
    },
  }

  private run(input: string) {
    const [name = '', ...args] = [...input.matchAll(/"([^"]*)"|(\S+)/g)].map((x) => x[1] ?? x[2])
    const command = this.commands[name.toLowerCase()]
    const result = command ? command(args) : `Command '${name}' not found`
    if (result) this.log('Log', result)
  }

  /** Its file is gone. */
  private unload(file: string) {
    const plugin = DEMO_PLUGINS.find((x) => x.file === file)
    if (!plugin || this.files.hasPlugin(file)) return
    if (this.loaded.delete(file)) this.log('Log', `Unloaded plugin ${plugin.name} v${plugin.version} by ${plugin.author}`)
    this.pushPlugins()
  }
  private load(file: string) {
    const plugin = DEMO_PLUGINS.find((x) => x.file === file)
    if (!plugin || !this.files.hasPlugin(file)) return
    const errors = this.files.errorsIn(file)
    if (errors.length) {
      this.log('Error', `Failed compiling '${file}':\n${errors.map((x, i) => `  ${i + 1}. ${x.message} [${x.code}]`).join('\n')}`)
      return this.pushPlugins()
    }
    this.loaded.set(file, now())
    this.log('Log', `Loaded plugin ${plugin.name} v${plugin.version} by ${plugin.author} [${Math.round(between(120, 420))}ms]`)
    this.pushPlugins()
  }

  private pushPlugins() {
    const writer = new BinaryWriter()
    void this.answers.Plugins(writer, new BinaryReader(new Uint8Array()))
    this.push('Plugins', writer)
  }

  // ---------- Calls ----------

  private position(entity: DemoEntity) {
    const player = this.players.find((x) => x.netId === entity.netId)
    if (player) {
      entity.position = [(player.x - 0.5) * WORLD_SIZE, heightAt(player.x, player.y), (player.y - 0.5) * WORLD_SIZE]
      entity.health = Math.round(player.health * 100) / 100
    }
    return entity
  }

  /** Those a filter of EntityKinds or EntityPlaces leaves. */
  private filtered(r: Reader) {
    const [owner, x, z, radius] = [r.uint64(), r.float(), r.float(), r.float()]
    return this.entities.filter((entity) => {
      if (owner && entity.owner !== owner) return false
      const [left, , bottom] = worldPosition(this.position(entity))
      return radius <= 0 || Math.hypot(left - x, bottom - z) <= radius
    })
  }

  /** Says how many there were. */
  private clearCreations(isGone: (creation: (typeof this.creations)[number]) => boolean) {
    const before = this.creations.length
    this.creations = this.creations.filter((x) => !isGone(x))
    return before - this.creations.length
  }

  private writeEntity(writer: BinaryWriter, entity: DemoEntity, isChild = false) {
    this.position(entity)
    writer.uint64(entity.netId)
    writer.string(entity.name)
    writer.string(entity.shortName)
    writer.uint32(prefabId(entity.name))
    writeStrings(writer, entity.type === 'BasePlayer' ? ['OnFire', ' Reserved1'] : ['0'])
    writer.string(entity.type)
    for (const value of [...entity.position, ...entity.rotation]) writer.float(value)
    writer.uint64(entity.owner)
    writer.uint64(entity.skin)
    writer.bool(!!entity.parent && !isChild)
    if (entity.parent && !isChild) this.writeEntity(writer, entity.parent)
    writeList(writer, this.entities.filter((x) => x.parent === entity), (_, x) => this.writeEntity(writer, x, true))
    writer.bool(true)
    writer.float(entity.health)
    writer.float(entity.maxHealth)
    const player = this.players.find((x) => x.netId === entity.netId)
    writer.bool(!!player)
    if (player) {
      writer.string(player.name)
      writer.uint64(player.steamId)
      for (const value of entity.vitals) writer.float(value)
    }
  }

  private readonly answers: Record<string, Answer> = {
    AccountPermissions: (w) => PERMISSIONS.forEach(() => w.bool(true)),
    Accounts: (w) => {
      writeList(w, this.accounts, (_, x) => {
        w.string(x.steamId)
        w.string(x.name)
        w.bool(x.isOwner)
        w.bool(x.isOwner)
        writeList(w, x.devices, (_writer, device) => {
          w.string(device.name)
          w.int32(device.lastUsed)
        })
        writeList(w, x.allowed, (_writer, isAllowed) => w.bool(isAllowed))
      })
      writeList(w, this.accountGroups, (_, x) => {
        w.string(x.name)
        writeList(w, x.allowed, (_writer, isAllowed) => w.bool(isAllowed))
      })
      for (const account of this.accounts) writeList(w, this.accountGroups.filter((x) => x.members.includes(account.steamId)), (_, x) => w.string(x.name))
    },
    SetAccountGroups: (w, r) => {
      const steamId = r.string()
      const names = Array.from({ length: r.int32() }, () => r.string())
      for (const x of this.accountGroups) x.members = [...x.members.filter((id) => id !== steamId), ...(names.includes(x.name) ? [steamId] : [])]
      w.string('')
    },
    SaveGroup: (w, r) => {
      const [oldName, name] = [r.string(), r.string().trim()]
      const allowed = Array.from({ length: r.int32() }, () => r.bool())
      const members = Array.from({ length: r.int32() }, () => r.string())
      const known = this.accountGroups.find((x) => x.name === oldName)
      if (this.accountGroups.some((x) => x !== known && x.name.toLowerCase() === name.toLowerCase())) return w.string('There is a group with this name already.')
      if (known) Object.assign(known, { name, allowed, members })
      else this.accountGroups.push({ name, allowed, members })
      w.string('')
    },
    RemoveGroup: (w, r) => {
      const name = r.string()
      this.accountGroups = this.accountGroups.filter((x) => x.name !== name)
      w.string('')
    },
    SaveAccount: (w, r) => {
      const [steamId, name] = [r.string(), r.string()]
      const allowed = Array.from({ length: r.int32() }, () => r.bool())
      const known = this.accounts.find((x) => x.steamId === steamId)
      if (known?.isOwner) return w.string("That's the owner, who can do everything already.")
      if (known) Object.assign(known, { name: name || steamId, allowed })
      else this.accounts.push({ steamId, name: name || steamId, isOwner: false, devices: [], allowed })
      w.string('')
    },
    RemoveAccount: (w, r) => {
      const steamId = r.string()
      this.accounts = this.accounts.filter((x) => x.steamId !== steamId)
      for (const x of this.accountGroups) x.members = x.members.filter((id) => id !== steamId)
      w.string('')
    },
    SignOutAccount: (w, r) => {
      const steamId = r.string()
      for (const x of this.accounts) if (x.steamId === steamId) x.devices = []
      w.string('')
    },
    ServerInfo: (w) => {
      const online = this.online.length
      const minutes = Math.floor((((now() * 0.6 + this.clockShift) % 1440) + 1440) % 1440)
      w.string('Carbon demo server')
      for (const value of [100, online, 0, 0, 0, 21_400 + (now() % 60)]) w.int32(value)
      w.string(`12/24/2026 ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`)
      w.int32(now() - this.booted)
      w.string('Procedural Map')
      w.float(this.framerate)
      for (const value of [5200 + Math.round(Math.sin(now() / 40) * 160), 9120, 214 + Math.floor((now() - BOOTED) / 900), online * 2300 + Math.round(between(0, 6000)), online * 14_500 + Math.round(between(0, 40_000))]) w.int32(value)
      w.bool(this.isRestarting)
      w.string('12/18/2026 19:00:04')
      w.int32(2618)
      w.string('2618.281.1')
    },
    CarbonInfo: (w) => w.string('Carbon 3.0.0/linux/2026.12.18.0 [main] [v3.0.0] on Rust 128733/2618.281.1 (12/18/2026)'),
    ServerDescription: (w) => w.string('A made-up server to look around on.\\nEverything here runs in your browser.'),
    ServerHeaderImage: (w) => w.string(''),
    ConsoleTail: (w, r) => writeList(w, this.logs.slice(-r.int32()), writeLog),
    ConsoleCommands: (w, r) => {
      const needle = r.string().toLowerCase()
      const names = Object.keys(this.commands).filter((x) => x.toLowerCase().includes(needle))
      writeList(w, names.sort((a, b) => a.toLowerCase().indexOf(needle) - b.toLowerCase().indexOf(needle) || a.localeCompare(b)).slice(0, r.int32()), (_, name) => {
        w.string(name)
        w.string('')
        w.bool(false)
      })
    },
    ConsoleInput: (_, r) => {
      this.run(r.string())
      return false
    },
    ChatTail: (w, r) => writeList(w, this.chat.slice(-r.int32()), writeChat),
    ChatInput: (_, r) => {
      const [username, message, color, userId] = [r.string(), r.string(), r.string(), r.string()]
      this.chat.push({ channel: 0, message, userId, username, color, time: now() })
      return false
    },
    Players: (w) => {
      for (const isOnline of [true, false]) {
        writeList(w, this.players.filter((x) => x.isOnline === isOnline), (_, player) => {
          w.uint64(player.steamId)
          w.uint64(0n)
          w.string(player.name)
          w.int32(isOnline ? player.ping : -1)
          w.string(isOnline ? player.address : '')
          w.uint64(player.netId)
          w.int32(isOnline ? now() - player.joined : 0)
          w.float(0)
          w.int32(0)
          w.int32(0)
          w.float(player.health)
          w.bool(player.team.length > 0)
          if (player.team.length > 0) {
            w.uint64(player.team[0])
            writeList(w, player.team, (_writer, member) => w.uint64(member))
          }
        })
      }
    },
    SendPlayerInventory: (w, r) => {
      const player = this.find(r.uint64().toString())
      if (!player) return false
      w.int32(player.isOnline && player.inventory.some((x) => x.container === BELT && x.position === 0) ? 0 : -1)
      const writeItems = (container: number) => writeList(w, player.inventory.filter((x) => x.container === container), writeItem)
      const photo = this.creations.find((x) => x.kind === 'photo')
      const writeDetails = (container: number) => {
        for (const item of player.inventory.filter((x) => x.container === container)) writeItemDetails(w, item, photo?.netId ?? 0n)
      }
      for (const container of [MAIN, BELT, WEAR]) writeItems(container)
      w.bool(false)
      const hasBackpack = player.inventory.some((x) => x.container === WEAR && x.position === BACKPACK_SLOT)
      w.bool(hasBackpack)
      if (hasBackpack) {
        w.int32(SLOTS[BACKPACK])
        writeItems(BACKPACK)
      }
      for (const container of [MAIN, BELT, WEAR]) writeDetails(container)
      if (hasBackpack) writeDetails(BACKPACK)
    },
    MoveInventoryItem: (_, r) => {
      const player = this.find(r.uint64().toString())
      const [from, fromPosition, to, toPosition] = [r.int32(), r.int32(), r.int32(), r.int32()]
      const item = player?.inventory.find((x) => x.container === from && x.position === fromPosition)
      if (!player || !item) return false
      if (to === DROP || to === DELETE) player.inventory.splice(player.inventory.indexOf(item), 1)
      else {
        const other = player.inventory.find((x) => x.container === to && x.position === toPosition)
        if (other && other !== item && other.id === item.id && item.condition === undefined) {
          other.amount += item.amount
          player.inventory.splice(player.inventory.indexOf(item), 1)
        } else {
          if (other) Object.assign(other, { container: from, position: fromPosition })
          Object.assign(item, { container: to, position: toPosition })
        }
      }
      return false
    },
    SearchContent: (w, r) => {
      const [kinds, filter, offset, count] = [r.int32(), r.string().toLowerCase(), r.int32(), r.int32()]
      const found = this.creations.filter((x) => {
        const authors = x.authors.map((i) => this.players[i])
        return kinds & (1 << CONTENT_KINDS.indexOf(x.kind)) && (!filter || x.netId.toString() === filter || `${x.shortName} ${x.text ?? ''}`.toLowerCase().includes(filter) || authors.some((a) => a.steamId.toString() === filter || a.name.toLowerCase().includes(filter)))
      })
      w.int32(found.length)
      writeList(w, found.slice(offset, offset + count), (_, x) => {
        w.uint64(x.netId)
        w.int32(CONTENT_KINDS.indexOf(x.kind))
        w.string(x.shortName)
        w.uint64(x.kind === 'photo' ? 0n : this.players[x.authors.at(-1)!].steamId)
        for (const value of x.kind === 'photo' ? [0, 0, 0] : [(x.x - 0.5) * WORLD_SIZE, heightAt(x.x, x.y), (x.y - 0.5) * WORLD_SIZE]) w.float(value)
        w.string(x.text ?? '')
        writeList(w, x.files, (_, file) => w.uint32(x.files.indexOf(file) + 1))
        writeList(w, x.authors, (_, i) => {
          w.uint64(this.players[i].steamId)
          w.string(this.players[i].name)
        })
      })
    },
    LoadContent: (w, r) => {
      const [netId, file] = [r.uint64(), r.uint32()]
      const data = this.creations.find((x) => x.netId === netId)?.files[file - 1]?.() ?? new Uint8Array()
      w.int32(data.length)
      w.bytes(data)
    },
    LoadFireworkPattern: (w, r) => {
      const netId = r.uint64()
      writeList(w, this.creations.find((x) => x.netId === netId)?.stars ?? [], (_, star) => {
        for (const value of [star.x, star.y, ...star.color]) w.float(value)
      })
    },
    ClearContent: (w, r) => {
      const netId = r.uint64()
      w.bool(this.clearCreations((x) => x.netId === netId) > 0)
    },
    ClearPlayerContent: (w, r) => {
      const steamId = r.uint64()
      w.int32(this.clearCreations((x) => x.authors.some((i) => this.players[i].steamId === steamId)))
    },
    EntityContainers: (w, r) => {
      const entity = r.uint64()
      const { shortName, type } = this.entities.find((x) => x.netId === entity) ?? {}
      const isBox = /box|storage|crate|loot/i.test(`${shortName} ${type}`)
      writeList(w, isBox ? [LOADOUTS[Number(entity % 2n)].main] : [], (_, items) => {
        const inside = items.slice(0, 5).map(([shortName, id, amount, condition], position) => ({ shortName, id, amount, condition, position }))
        w.int32(12)
        writeList(w, inside, writeItem)
        for (const item of inside) writeItemDetails(w, item, 0n)
      })
    },
    SearchEntities: (w, r) => {
      const [count, filter] = [r.int32(), r.string().toLowerCase()]
      const range = /^(\S+) (\S+) (\S+):([^:]+)(?::(.*))?$/.exec(filter)
      const text = range ? (range[5] ?? '') : filter
      const found = this.entities.filter((x) => {
        this.position(x)
        if (range && Math.hypot(...x.position.map((value, i) => value - Number(range[i + 1]))) > Number(range[4])) return false
        return x.type.toLowerCase().includes(text) || x.name.includes(text) || x.netId.toString().includes(text)
      })
      writeList(w, found.slice(0, count), (_, x) => {
        w.uint64(x.netId)
        w.string(x.name)
        w.string(x.shortName)
        w.uint32(prefabId(x.name))
        w.int32(0)
        for (const value of [...x.position, ...x.rotation]) w.float(value)
      })
    },
    EntityKinds: (w, r) => {
      const kinds = Map.groupBy(this.filtered(r), (x) => x.name)
      writeList(w, [...kinds.values()], (_, [first, ...others]) => {
        w.uint32(prefabId(first.name))
        w.string(first.name)
        w.string(first.shortName)
        w.string(first.type)
        w.int32(others.length + 1)
      })
    },
    EntityPlaces: (w, r) => {
      const filtered = this.filtered(r)
      const count = r.int32()
      const prefabs = new Set(Array.from({ length: r.int32() }, () => r.uint32()))
      const found = filtered.filter((x) => prefabs.has(prefabId(x.name)))
      w.int32(found.length)
      writeList(w, found.slice(0, count), (_, x) => {
        w.uint64(x.netId)
        w.uint32(prefabId(x.name))
        for (const value of worldPosition(x)) w.float(value)
        w.uint64(x.owner)
      })
    },
    EntityDetails: (w, r) => {
      const id = r.uint64()
      const entity = this.entities.find((x) => x.netId === id)
      if (!entity) return false
      this.writeEntity(w, entity)
    },
    EntitySave: (_, r) => {
      r.int32()
      const data = JSON.parse(r.string()) as SavedEntity
      const entity = this.entities.find((x) => x.netId === BigInt(data.NetId))
      if (!entity) return false
      entity.owner = BigInt(data.Owner)
      entity.skin = BigInt(data.Skin)
      entity.position = [data.PosX, data.PosY, data.PosZ]
      entity.rotation = [data.RotX, data.RotY, data.RotZ]
      entity.maxHealth = data.CombatEntity.MaxHealth
      entity.health = data.CombatEntity.Health
      const player = this.players.find((x) => x.netId === entity.netId)
      if (player) {
        const vitals = data.PlayerEntity
        Object.assign(player, { health: entity.health, x: entity.position[0] / WORLD_SIZE + 0.5, y: entity.position[2] / WORLD_SIZE + 0.5 })
        entity.vitals = [vitals.Thirst, vitals.MaxThirst, vitals.Hunger, vitals.MaxHunger, vitals.Rads, vitals.MaxRads, vitals.Bleed, vitals.MaxBleed]
      }
      return false
    },
    EntityKill: (_, r) => {
      const id = r.uint64()
      const player = this.players.find((x) => x.netId === id)
      if (player) Object.assign(player, { health: 100, ...spot() })
      else {
        const index = this.entities.findIndex((x) => x.netId === id)
        if (index >= 0) {
          const [gone] = this.entities.splice(index, 1)
          for (const child of this.entities.filter((x) => x.parent === gone)) this.entities.splice(this.entities.indexOf(child), 1)
        }
      }
      return false
    },
    Plugins: (w) => {
      writeList(w, DEMO_PLUGINS.filter((x) => this.loaded.has(x.file)), (_, x) => [x.name, x.file, x.version, x.author, x.description].forEach((value) => w.string(value)))
      writeStrings(w, DEMO_PLUGINS.filter((x) => !this.loaded.has(x.file) && this.files.hasPlugin(x.file) && !this.files.errorsIn(x.file).length).map((x) => plain(x.file)))
      const failed = DEMO_PLUGINS.filter((x) => this.files.errorsIn(x.file).length)
      writeList(w, failed, (_, x) => {
        w.string(plain(x.file))
        writeList(w, this.files.errorsIn(x.file), (_writer, error) => {
          w.string(error.message)
          w.string(error.code)
          w.int32(error.column)
          w.int32(error.line)
        })
      })
    },
    PluginsUnload: (_, r) => {
      const name = plain(r.string()).toLowerCase()
      const plugin = DEMO_PLUGINS.find((x) => x.name.toLowerCase() === name)
      if (plugin && this.loaded.delete(plugin.file)) {
        this.log('Log', `Unloaded plugin ${plugin.name} v${plugin.version} by ${plugin.author}`)
        this.pushPlugins()
      }
      return false
    },
    PluginsLoad: (_, r) => {
      const name = r.string().toLowerCase()
      const plugin = DEMO_PLUGINS.find((x) => plain(x.file).toLowerCase() === name)
      if (plugin) this.after(700, () => this.load(plugin.file))
      return false
    },
    PluginDetails: (w, r) => {
      const name = r.string()
      const plugin = DEMO_PLUGINS.find((x) => x.name === name && this.loaded.has(x.file))
      if (!plugin) return false
      const uptime = now() - this.loaded.get(plugin.file)!
      for (const value of [214 + plugin.name.length * 9, 11, uptime, 412_000 * plugin.hooks.length]) w.int32(value)
      w.bool(true)
      w.bool(false)
      writeStrings(w, plugin.permissions)
      writeList(w, plugin.hooks, (_, hook) => {
        const fires = Math.round(uptime * (hook === 'OnTick' ? 20 : 0.02 * hook.length))
        w.string(hook)
        w.uint32(rpcId(hook))
        w.float(fires * (hook === 'OnTick' ? 0.9 : 0.1 * hook.length))
        w.int32(fires)
        w.int32(fires * 12)
        w.int32(hook === 'OnTick' ? 3 : 0)
        w.int32(0)
        w.int32(0)
      })
    },
    ProfilesList: (w) =>
      writeList(w, this.recordings, (_, x) => {
        w.string(`${FOLDER}/${x.name}.cprf`)
        w.string(x.name)
        w.int64(BigInt(x.size))
        w.int32(x.time)
        w.bool(true)
        w.int32(PROTOCOL)
        w.float(x.duration)
        w.bool(false)
      }),
    ProfilesLoad: async (w, r) => {
      const path = r.string()
      const recording = this.recordings.find((x) => path.endsWith(`${x.name}.cprf`))
      if (!recording) return false
      const file = await recordingFile(Math.max(1, Math.round(recording.duration)))
      w.string(`${recording.name}.cprf`)
      w.int32(file.length)
      w.bytes(file)
    },
    ProfilesDelete: (_, r) => {
      const path = r.string()
      this.recordings = this.recordings.filter((x) => !path.endsWith(`${x.name}.cprf`))
      return false
    },
    ProfilesState: (w) => {
      w.bool(this.recordingSince !== null)
      w.bool(true)
      w.bool(false)
      w.float(this.recordingSince === null ? 0 : (Date.now() - this.recordingSince) / 1000)
    },
    ProfilesToggle: (_, r) => {
      const isCancel = r.bool()
      if (this.recordingSince === null) this.recordingSince = Date.now()
      else {
        const duration = (Date.now() - this.recordingSince) / 1000
        this.recordingSince = null
        const date = new Date()
        const [month, day, hour, minute, second] = [date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()].map((x) => String(x).padStart(2, '0'))
        if (!isCancel) this.recordings.unshift({ name: `profile-${date.getFullYear()}_${month}_${day}_${hour}${minute}${second}`, size: Math.round(4000 + duration * 1700), time: now(), duration })
      }
      return false
    },
    LoadMapInfo: async (w) => {
      const image = await mapImage()
      w.int32(IMAGE_SIZE)
      w.int32(IMAGE_SIZE)
      w.int32(image.length)
      w.bytes(image)
      w.uint32(WORLD_SIZE)
      writeList(w, MONUMENTS, (_, x) => {
        w.string(x.label)
        w.float(x.x)
        w.float(x.y)
      })
    },
    RequestMapEntities: (w, r) => {
      const types = Array.from({ length: r.int32() }, () => r.int32())
      writeList(w, this.players.filter((x) => types.includes(x.isOnline ? 0 : 1)), (_, x) => {
        w.int32(x.isOnline ? 0 : 1)
        w.uint64(x.netId)
        w.bool(true)
        w.string(x.name)
        w.float(x.x)
        w.float(x.y)
      })
      w.float(((now() * 0.6) % 1440) / 60)
    },
    LoadTerrain: (w) => {
      const bytes = terrainBytes()
      w.int32(RESOLUTION)
      w.int32(WORLD_SIZE)
      w.float(FLOOR)
      w.float(HEIGHT)
      w.int32(bytes.length)
      w.bytes(bytes)
    },
    LoadMap: (w) =>
      writeList(w, MONUMENTS, (_, x) => {
        const path = `assets/bundled/prefabs/autospawn/monument/${x.prefab}.prefab`
        w.string('Monument')
        w.uint32(prefabId(path))
        w.string(path)
        for (const value of [(x.x - 0.5) * WORLD_SIZE, Math.max(0, heightAt(x.x, x.y)), (x.y - 0.5) * WORLD_SIZE, 0, 0, 0, 1, 1, 1]) w.float(value)
      }),
    AddUi: () => false,
    DestroyUi: () => false,
    GetPermissionsMetadata: (w) => {
      const owners = DEMO_PLUGINS.filter((x) => this.loaded.has(x.file) && x.permissions.length > 0)
      writeStrings(w, [...this.groups.keys()])
      writeStrings(w, [...owners, ...DEMO_MODULES].flatMap((x) => x.permissions))
      for (const list of [owners, DEMO_MODULES]) {
        writeList(w, list, (_, x) => {
          w.string(x.name)
          w.string('author' in x ? (x.author as string) : '')
          writeStrings(w, x.permissions)
        })
      }
    },
    GetGroupPermissions: (w, r) => writeStrings(w, [...(this.groups.get(r.string()) ?? [])]),
    TogglePermission: (_, r) => {
      const [group, permission, owner] = [this.groups.get(r.string()), r.string(), r.string()]
      if (!group) return false
      const all = [...DEMO_PLUGINS, ...DEMO_MODULES].find((x) => x.name === owner)?.permissions ?? []
      if (permission === 'grantall') all.forEach((x) => group.add(x))
      else if (permission === 'revokeall') all.forEach((x) => group.delete(x))
      else if (!group.delete(permission)) group.add(permission)
      return false
    },
    SearchUsers: (w, r) => {
      const text = r.string().toLowerCase()
      writeList(w, [...this.users].filter(([id, x]) => id === text || x.name.toLowerCase().includes(text)), (_, [id, x]) => {
        w.string(x.name)
        w.string(id)
      })
    },
    GetUserMetadata: (w, r) => {
      const id = r.string()
      const user = this.users.get(id)
      if (!user) return false
      w.string(id)
      writeStrings(w, [...user.permissions])
      writeStrings(w, [...user.groups])
    },
    ToggleUserGroup: (_, r) => {
      const groups = this.users.get(r.string())?.groups
      const group = r.string()
      if (groups && !groups.delete(group)) groups.add(group)
      return false
    },
    ToggleUserPermission: (_, r) => {
      const permissions = this.users.get(r.string())?.permissions
      const permission = r.string()
      if (permissions && !permissions.delete(permission)) permissions.add(permission)
      return false
    },
  }
}

type AnyItem = Omit<DemoPlayer['inventory'][number], 'container'>

function writeItem(w: BinaryWriter, item: AnyItem) {
  w.int32(item.id)
  w.string(item.shortName)
  w.int32(item.amount)
  w.int32(item.position)
  w.float(100)
  w.float((item.condition ?? 1) * 100)
  w.float(item.condition ?? 1)
  w.bool(item.condition !== undefined)
}

function writeItemDetails(w: BinaryWriter, item: AnyItem, photo: bigint) {
  const isRifle = item.shortName === 'rifle.ak'
  w.uint64(0n)
  w.uint64(0n)
  w.string(isRifle ? 'Old Faithful' : '')
  w.string(item.shortName === 'note' ? 'Meet at the dome, bring the diesel' : '')
  w.string('')
  w.bool(isRifle)
  if (isRifle) {
    w.int32(21)
    w.int32(30)
    w.string('ammo.rifle')
  }
  writeList(w, isRifle ? [{ id: 442289265, shortName: 'weapon.mod.holosight', amount: 1, position: 0, condition: 0.8 }] : [], writeItem)
  w.int32(0)
  w.uint64(item.shortName === 'photo' ? photo : 0n)
}

function writeList<T>(writer: BinaryWriter, items: readonly T[], write: (writer: BinaryWriter, item: T) => void) {
  writer.int32(items.length)
  for (const item of items) write(writer, item)
}

const writeStrings = (writer: BinaryWriter, items: readonly string[]) => writeList(writer, items, (w, x) => w.string(x))

function writeLog(writer: BinaryWriter, line: LogLine) {
  writer.string(line.message)
  writer.string(line.type)
  writer.int32(line.time)
}

function writeChat(writer: BinaryWriter, message: ChatMessage) {
  writer.int32(message.channel)
  writer.string(message.message)
  writer.string(message.userId)
  writer.string(message.username)
  writer.string(message.color)
  writer.int32(message.time)
}
