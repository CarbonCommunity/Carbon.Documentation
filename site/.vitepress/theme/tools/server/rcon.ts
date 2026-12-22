import { CallError, SocketLink } from './link'
import { BinaryReader, BinaryWriter, rpcId } from './protocol'
import type { Writer } from './types'

interface RconMessage {
  Message: string
  Identifier: number
  Type: 'Generic' | 'Error' | 'Warning' | 'Chat' | 'Report' | 'ClientPerf'
}

type Json = Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const number = (value: unknown) => (typeof value === 'number' ? value : 0)

/** `server.description: "text"` */
const variable = (message: string) => /^[\w.]+:\s*"([\s\S]*)"\s*$/.exec(message)?.[1] ?? ''

const INPUT = 1

/** Rust's RCON commands that stand in for Carbon's calls, with the way their answers are written as one. */
const QUESTIONS: Record<string, { id: number; command: string; answer: (writer: Writer, message: string) => void }> = {
  ServerInfo: {
    id: 2,
    command: 'serverinfo',
    answer(writer, message) {
      const info = JSON.parse(message) as Json
      writer.string(text(info.Hostname))
      for (const key of ['MaxPlayers', 'Players', 'Queued', 'Joining', 'ReservedSlots', 'EntityCount']) writer.int32(number(info[key]))
      writer.string(text(info.GameTime))
      writer.int32(number(info.Uptime))
      writer.string(text(info.Map))
      writer.float(number(info.Framerate))
      for (const key of ['Memory', 'MemoryUsageSystem', 'Collections', 'NetworkIn', 'NetworkOut']) writer.int32(number(info[key]))
      writer.bool(info.Restarting === true)
      writer.string(text(info.SaveCreatedTime))
      writer.int32(number(info.Version))
      writer.string(text(info.Protocol))
    },
  },
  CarbonInfo: { id: 3, command: 'c.version', answer: (writer, message) => writer.string(message.startsWith('Carbon') ? message.trim() : '') },
  ServerHeaderImage: { id: 4, command: 'server.headerimage', answer: (writer, message) => writer.string(variable(message)) },
  ServerDescription: { id: 5, command: 'server.description', answer: (writer, message) => writer.string(variable(message)) },
  Players: {
    id: 6,
    command: 'playerlist',
    answer(writer, message) {
      const players = JSON.parse(message) as Json[]
      writer.int32(players.length)
      for (const player of players) {
        writer.uint64(BigInt(text(player.SteamID) || 0))
        writer.uint64(BigInt(text(player.OwnerSteamID) || 0))
        writer.string(text(player.DisplayName))
        writer.int32(number(player.Ping))
        writer.string(text(player.Address))
        writer.uint64(BigInt(number(player.EntityId)))
        writer.int32(number(player.ConnectedSeconds))
        writer.float(number(player.ViolationLevel))
        writer.int32(0)
        writer.int32(0)
        writer.float(number(player.Health))
        writer.bool(false)
      }
      writer.int32(0)
    },
  },
  ConsoleTail: {
    id: 7,
    command: 'console.tail',
    answer(writer, message) {
      const entries = JSON.parse(message) as Json[]
      writer.int32(entries.length)
      for (const entry of entries) {
        writer.string(text(entry.Message))
        writer.string(text(entry.Type) || 'Log')
        writer.int32(number(entry.Time))
      }
    },
  },
  ChatTail: {
    id: 8,
    command: 'chat.tail',
    answer(writer, message) {
      const entries = JSON.parse(message) as Json[]
      writer.int32(entries.length)
      for (const entry of entries) writeChat(writer, entry)
    },
  },
}

function writeChat(writer: Writer, entry: Json) {
  writer.int32(number(entry.Channel))
  writer.string(text(entry.Message))
  writer.string(text(entry.UserId))
  writer.string(text(entry.Username))
  writer.string(text(entry.Color))
  writer.int32(number(entry.Time))
}

/** What RCON can do, in the order of Carbon's permissions: console, chat and players with their addresses. */
const PERMISSIONS = 21
const ALLOWED = 6

/** Rust's own RCON, wrapped so it answers Carbon's calls as far as it can. */
export class RconConnection extends SocketLink {
  readonly kind = 'rcon'
  protected readonly noGreeting = 'It connected, but didn’t answer like RCON. This may be the port of Carbon’s panel, or the server is still starting.'

  protected greet() {
    this.transmit('ServerInfo')
  }

  private command(id: number, command: string) {
    this.write(JSON.stringify({ Identifier: id, Message: command, Name: 'WebRcon' }))
  }

  private answer(name: string, write: (writer: Writer) => void) {
    const writer = new BinaryWriter()
    write(writer)
    this.receive(rpcId(name), writer.finish())
  }

  protected transmit(name: string, write?: (writer: Writer) => void) {
    const question = QUESTIONS[name]
    if (question) {
      this.command(question.id, question.command)
      return
    }

    const args = new BinaryWriter()
    write?.(args)
    const reader = new BinaryReader(args.finish())

    if (name === 'ConsoleInput') {
      this.command(INPUT, reader.string())
    } else if (name === 'ChatInput') {
      reader.string()
      this.command(INPUT, `say ${reader.string()}`)
    } else if (name === 'AccountPermissions') {
      queueMicrotask(() =>
        this.answer(name, (writer) => {
          for (let i = 0; i < PERMISSIONS; i++) writer.bool(i < ALLOWED)
        })
      )
    } else {
      throw new CallError('unsupported', 'RCON can’t do this. Connect to Carbon’s panel instead.')
    }
  }

  protected handle(data: ArrayBuffer | string) {
    let message: RconMessage
    try {
      message = JSON.parse(data as string) as RconMessage
    } catch {
      return false
    }
    if (typeof message.Message !== 'string') return false

    const question = Object.entries(QUESTIONS).find(([, x]) => x.id === message.Identifier)
    if (question) {
      try {
        this.answer(question[0], (writer) => question[1].answer(writer, message.Message))
      } catch {
        // Log lines written while a command runs come back under its number too.
        this.log(message)
      }
    } else if (message.Type === 'Chat') {
      this.answer('ChatLog', (writer) => writeChat(writer, JSON.parse(message.Message) as Json))
    } else if (message.Type !== 'Report' && message.Type !== 'ClientPerf') {
      this.log(message)
    }
    return true
  }

  private log(message: RconMessage) {
    this.answer('ConsoleLog', (writer) => {
      writer.string(message.Message)
      writer.string(message.Type === 'Generic' ? 'Log' : message.Type)
      writer.int32(Math.floor(Date.now() / 1000))
    })
  }
}
