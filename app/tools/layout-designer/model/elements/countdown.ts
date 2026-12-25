// Countdown element — a text whose `%TIME_LEFT%` placeholder is replaced with the remaining time,
// counting client-side from Start to End seconds; optionally runs a command at the end. Oxide: a
// CuiElement with a CuiTextComponent (the text) + a CuiCountdownComponent (the timer). Carbon:
// cui.v2.CreateCountdown (bundles both). The `color` prop is the text color.
// The timer itself is CommunityEntity.UI.Countdown.cs in Facepunch/Rust.Community.

import { anchorPair, chain, color, esc, intStr, lf, nameRef, offExpr, offsetPair, parentRef, posExpr, staggeredBox } from './emit'
import type { CreateArgs, ElementDefinition, EmitContext } from './emit'
import { fontDef } from '../types'
import type { BaseElement, ColorRGBA, CuiComponent, TextAlign, TextFont } from '../types'

export interface CountdownProps {
  /** Text (font) color. */
  color: ColorRGBA
  /** Display text — `%TIME_LEFT%` is substituted with the formatted remaining time. */
  text: string
  fontSize: number
  font?: TextFont
  align: TextAlign
  /** Countdown bounds, in seconds. */
  startTime: number
  endTime: number
  /** Seconds decremented per tick. */
  step: number
  /** Seconds between two ticks. */
  interval: number
  /** How the time is written. Absent => plain seconds. */
  format?: TimerFormat
  /** The .NET format for plain seconds and for `Custom`. */
  numberFormat?: string
  /** Stays on screen at the end. Without it the game removes the element. */
  stays?: boolean
  /** Optional command run when the countdown ends. */
  command: string
  /** Carbon command protection (Carbon-only). */
  isProtected: boolean
}

export const TIMER_FORMATS = [
  'None',
  'SecondsHundreth',
  'MinutesSeconds',
  'MinutesSecondsHundreth',
  'HoursMinutes',
  'HoursMinutesSeconds',
  'HoursMinutesSecondsMilliseconds',
  'HoursMinutesSecondsTenths',
  'DaysHoursMinutes',
  'DaysHoursMinutesSeconds',
  'Custom',
] as const
export type TimerFormat = (typeof TIMER_FORMATS)[number]

/** The time as the game writes it. .NET formats of one's own aren't read, so those show plain seconds. */
export function formatTime(seconds: number, format: TimerFormat = 'None'): string {
  const pad = (v: number, length = 2) => String(Math.floor(v)).padStart(length, '0')
  const t = Math.abs(seconds)
  const [d, h, m, s] = [Math.floor(t / 86400), pad((t / 3600) % 24), pad((t / 60) % 60), pad(t % 60)]
  const total = Math.floor(t / 3600)
  const ms = Math.round((t % 1) * 1000)
  switch (format) {
    case 'SecondsHundreth':
      return `${s}.${pad(ms / 10)}`
    case 'MinutesSeconds':
      return `${m}:${s}`
    case 'MinutesSecondsHundreth':
      return `${m}:${s}.${pad(ms / 10)}`
    case 'HoursMinutes':
      return `${total}:${m}`
    case 'HoursMinutesSeconds':
      return `${total}:${m}:${s}`
    case 'HoursMinutesSecondsMilliseconds':
      return `${total}:${m}:${s}:${pad(ms, 3)}`
    case 'HoursMinutesSecondsTenths':
      return `${total}:${m}:${s}.${Math.floor(ms / 100)}`
    case 'DaysHoursMinutes':
      return `${d}.${h}:${m}`
    case 'DaysHoursMinutesSeconds':
      return `${d}.${h}:${m}:${s}`
    default:
      return String(Math.round(seconds * 10000) / 10000)
  }
}

export interface CountdownElement extends BaseElement {
  type: 'countdown'
  props: CountdownProps
}

function oxide(el: CountdownElement, ctx: EmitContext): string[] {
  const parent = esc(parentRef(el, ctx))
  const name = esc(nameRef(el, ctx))
  const t = el.props
  return [
    'container.Add(new CuiElement',
    '{',
    `    Name = "${name}",`,
    `    Parent = "${parent}",`,
    '    Components =',
    '    {',
    '        new CuiTextComponent',
    '        {',
    `            Text = "${esc(t.text)}",`,
    `            FontSize = ${intStr(t.fontSize)},`,
    `            Font = "${fontDef(t.font).oxide}",`,
    `            Align = TextAnchor.${t.align},`,
    `            Color = "${color(t.color)}"`,
    '        },',
    '        new CuiCountdownComponent',
    '        {',
    `            StartTime = ${lf(t.startTime, 2)},`,
    `            EndTime = ${lf(t.endTime, 2)},`,
    `            Step = ${lf(t.step, 2)},`,
    `            Interval = ${lf(t.interval, 2)},`,
    ...(t.format && t.format !== 'None' ? [`            TimerFormat = TimerFormat.${t.format},`] : []),
    ...(t.numberFormat ? [`            NumberFormat = "${esc(t.numberFormat)}",`] : []),
    // Always written. Carbon's class starts with false, Oxide's and the game with true.
    `            DestroyIfDone = ${!t.stays},`,
    `            Command = "${esc(t.command)}"`,
    '        },',
    '        new CuiRectTransformComponent',
    '        {',
    `            AnchorMin = "${anchorPair(el.anchorMin)}",`,
    `            AnchorMax = "${anchorPair(el.anchorMax)}",`,
    `            OffsetMin = "${offsetPair(el.offsetMin)}",`,
    `            OffsetMax = "${offsetPair(el.offsetMax)}"`,
    '        }',
    '    }',
    '});',
    '',
  ]
}

function carbon(el: CountdownElement, ctx: EmitContext): string[] {
  const parent = esc(parentRef(el, ctx))
  const name = esc(nameRef(el, ctx))
  const t = el.props
  // CreateCountdown(parent, pos, off, fontSize, color, text, alignment, startTime, endTime, step, interval, command, isProtected, name).
  const command = t.command ? `"${esc(t.command)}"` : 'null'
  const calls =
    (t.format && t.format !== 'None' ? `.SetCountdownTimerFormat(TimerFormat.${t.format})` : '') +
    // SetCountdown keeps the start and end it is given, and CreateCountdown has no argument for the format.
    (t.numberFormat ? `.SetCountdown(${lf(t.startTime, 2)}, ${lf(t.endTime, 2)}, numberFormat: "${esc(t.numberFormat)}")` : '') +
    (t.stays ? '.SetCountdownDestroy(false)' : '')
  const lines = [
    `cui.v2.CreateCountdown("${parent}",`,
    `    ${posExpr(el)},`,
    `    ${offExpr(el)},`,
    `    ${intStr(t.fontSize)}, "${color(t.color)}", "${esc(t.text)}", TextAnchor.${t.align}, ${lf(t.startTime, 2)}, ${lf(t.endTime, 2)}, ${lf(t.step, 2)}, ${lf(t.interval, 2)}, ${command}, ${t.isProtected}, "${name}");`,
    '',
  ]
  return chain(lines, calls)
}

function adduiComponents(el: CountdownElement): CuiComponent[] {
  const t = el.props
  return [
    { type: 'UnityEngine.UI.Text', text: t.text, fontSize: Math.max(1, Math.round(t.fontSize)), font: fontDef(t.font).oxide, align: t.align, color: color(t.color) },
    {
      type: 'Countdown',
      startTime: t.startTime,
      endTime: t.endTime,
      step: t.step,
      interval: t.interval,
      ...(t.format && t.format !== 'None' ? { timerFormat: t.format } : {}),
      ...(t.numberFormat ? { numberFormat: t.numberFormat } : {}),
      ...(t.stays ? { destroyIfDone: false } : {}),
      command: t.command,
    },
  ]
}

export const countdownDefinition: ElementDefinition<CountdownElement> = {
  type: 'countdown',
  label: 'Countdown',
  create({ id, n, parentId, index }: CreateArgs): CountdownElement {
    return {
      id,
      name: `Countdown.${n}`,
      parentId,
      type: 'countdown',
      ...staggeredBox(index, 90, 16),
      props: { color: { r: 1, g: 1, b: 1, a: 1 }, text: '%TIME_LEFT%', fontSize: 18, font: 'RobotoCondensedRegular', align: 'MiddleCenter', startTime: 60, endTime: 0, step: 1, interval: 1, command: '', isProtected: true },
    }
  },
  cloneProps(el) {
    return { ...el.props, color: { ...el.props.color } }
  },
  oxide,
  carbon,
  adduiComponents,
  // The timer runs client-side once created; re-pushing it on an `update:true` restarts the countdown.
  dynamicWireComponents: ['Countdown'],
}
