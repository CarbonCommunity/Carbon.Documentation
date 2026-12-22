import { layoutSlot, type ContainerLayout } from './elements/container'
import { getDefinition } from './elements/registry'
import { defaultCanvas, type LayoutData } from './layout'
import type { ColorRGBA, DesignerElement, ElementType, LayoutPreset, ListDataSource, TextAlign, Vec2 } from './types'

const COLOR = {
  white: { r: 0.95, g: 0.95, b: 0.97, a: 1 },
  dim: { r: 0.62, g: 0.65, b: 0.7, a: 1 },
  window: { r: 0.1, g: 0.1, b: 0.12, a: 0.96 },
  strip: { r: 0.12, g: 0.13, b: 0.16, a: 1 },
  row: { r: 0.18, g: 0.2, b: 0.24, a: 1 },
  ember: { r: 0.99, g: 0.35, b: 0.23, a: 1 },
  red: { r: 0.82, g: 0.24, b: 0.2, a: 1 },
} satisfies Record<string, ColorRGBA>

/** Anchor min, anchor max, offset min, offset max. */
type Box = [x0: number, y0: number, x1: number, y1: number, left: number, bottom: number, right: number, top: number]

interface TextOptions {
  size: number
  align: TextAlign
  color: ColorRGBA
  name: string
  passthrough?: boolean
}

/** Puts a layout together from the same parts the editor adds by hand. */
class Builder {
  readonly data: LayoutData & { elements: DesignerElement[] } = { elements: [], dataSources: [], canvas: defaultCanvas() }
  private count = 0

  make(type: ElementType, parentId: string | null, name: string, [x0, y0, x1, y1, left, bottom, right, top]: Box): DesignerElement {
    const el = this.create(type, parentId)
    const point = (x: number, y: number): Vec2 => ({ x, y })
    el.anchorMin = point(x0, y0)
    el.anchorMax = point(x1, y1)
    el.offsetMin = point(left, bottom)
    el.offsetMax = point(right, top)
    el.name = name
    this.data.elements.push(el)
    this.data.elements.push(...(getDefinition(type).seedChildren?.(el, (t, pid) => this.create(t, pid)) ?? []))
    return el
  }

  panel(parentId: string | null, name: string, box: Box, color: ColorRGBA) {
    const el = this.make('panel', parentId, name, box)
    if (el.type === 'panel') el.props.color = { ...color }
    return el
  }

  text(parentId: string, text: string, box: Box, { size, align, color, name, passthrough }: TextOptions) {
    const el = this.make('text', parentId, name, box)
    if (el.type === 'text') Object.assign(el.props, { text, fontSize: size, align, color: { ...color } })
    if (passthrough) el.passthrough = true
    return el
  }

  button(parentId: string, name: string, caption: string, box: Box, color: ColorRGBA, options: { size: number; command?: string; close?: string }) {
    const el = this.make('button', parentId, name, box)
    if (el.type === 'button') {
      el.props.color = { ...color }
      if (options.command) el.props.command = options.command
      if (options.close) el.props.close = options.close
    }
    const label = this.childText(el.id)
    if (label) Object.assign(label.props, { text: caption, fontSize: options.size })
    return el
  }

  childText(parentId: string) {
    return this.data.elements.find((x) => x.parentId === parentId && x.type === 'text')
  }

  /** The window most starters share: a title bar with a button that closes it. */
  window(name: string, title: string, box: Box) {
    const win = this.panel(null, name, box, COLOR.window)
    win.modifiers = { cursor: true }
    const bar = this.panel(win.id, 'Title Bar', [0, 1, 1, 1, 0, -40, 0, 0], COLOR.strip)
    this.text(bar.id, title, [0, 0, 1, 1, 14, 0, -44, 0], { size: 16, align: 'MiddleLeft', color: COLOR.white, name: 'Title', passthrough: true })
    this.button(bar.id, 'Close Button', 'X', [1, 0.5, 1, 0.5, -34, -13, -8, 13], COLOR.red, { size: 14, close: win.id })
    return win
  }

  private create(type: ElementType, parentId: string | null) {
    const n = ++this.count
    return getDefinition(type).create({ id: `el-${n}`, n, parentId, index: this.data.elements.length, color: { ...COLOR.ember } })
  }
}

const BUILD: Record<LayoutPreset, (b: Builder) => void> = {
  empty() {},

  default(b) {
    const win = b.window('Window', 'Window Title', [0.5, 0.5, 0.5, 0.5, -240, -150, 240, 150])
    b.text(win.id, 'Body content goes here.', [0, 0, 1, 1, 20, 56, -20, -52], { size: 14, align: 'UpperLeft', color: COLOR.dim, name: 'Body' })
    b.button(win.id, 'OK Button', 'OK', [1, 0, 1, 0, -116, 12, -12, 48], COLOR.ember, { size: 14, close: win.id })
  },

  confirm(b) {
    const win = b.panel(null, 'Confirm Dialog', [0.5, 0.5, 0.5, 0.5, -190, -85, 190, 85], COLOR.window)
    win.modifiers = { cursor: true }
    b.text(win.id, 'Are you sure you want to do this?', [0, 0.45, 1, 1, 16, 0, -16, -10], { size: 15, align: 'MiddleCenter', color: COLOR.white, name: 'Message' })
    b.button(win.id, 'Cancel Button', 'Cancel', [0.5, 0, 0.5, 0, -172, 14, -8, 50], COLOR.strip, { size: 13, close: win.id })
    b.button(win.id, 'Confirm Button', 'Confirm', [0.5, 0, 0.5, 0, 8, 14, 172, 50], COLOR.ember, { size: 13, command: 'ui.confirm' })
  },

  menu(b) {
    const win = b.window('Menu', 'Menu Title', [0.5, 0.5, 0.5, 0.5, -180, -130, 180, 130])
    b.button(win.id, 'First Button', 'First button', [0, 1, 1, 1, 24, -100, -24, -60], COLOR.row, { size: 15, command: 'ui.first' })
    b.button(win.id, 'Second Button', 'Second button', [0, 1, 1, 1, 24, -148, -24, -108], COLOR.row, { size: 15, command: 'ui.second' })
    b.button(win.id, 'Third Button', 'Third button', [0, 1, 1, 1, 24, -196, -24, -156], COLOR.row, { size: 15, command: 'ui.third' })
  },

  tabbed(b) {
    const win = b.window('Menu', 'Menu', [0.5, 0.5, 0.5, 0.5, -280, -180, 280, 180])
    b.make('tabs', win.id, 'Menu View', [0.5, 0.5, 0.5, 0.5, -264, -168, 264, 96])
  },

  list(b) {
    const win = b.window('Menu', 'Kits', [0.5, 0.5, 0.5, 0.5, -180, -150, 180, 150])
    // Real item ids only. An id that doesn't exist crashes the player's game.
    const kits: ListDataSource = {
      id: 'ds-1',
      name: 'Kits',
      kind: 'list',
      typeName: 'Kit',
      columns: [
        { key: 'Title', kind: 'text' },
        { key: 'ItemId', kind: 'itemid' },
      ],
      items: [
        { Title: 'Starter', ItemId: '-97956382' },
        { Title: 'Builder', ItemId: '-2099697608' },
        { Title: 'Lumberjack', ItemId: '-151838493' },
        { Title: 'Scrapper', ItemId: '69511070' },
        { Title: 'Raider', ItemId: '-97956382' },
        { Title: 'Farmer', ItemId: '-151838493' },
      ],
    }
    b.data.dataSources = [kits]

    const layout: ContainerLayout = { direction: 'vertical', itemsPerLine: 1, itemWidth: 312, itemHeight: 44, gapX: 8, gapY: 8, padding: 0, scroll: 'vertical' }
    const list = b.make('container', win.id, 'Kit List', [0, 0, 1, 1, 24, 24, -24, -56])
    if (list.type === 'container') list.props.layout = layout
    list.repeat = { source: kits.id }

    const slot = layoutSlot(layout, 0)
    const row = b.button(list.id, 'Kit Row', 'Kit', [0, 1, 0, 1, slot.offsetMin.x, slot.offsetMin.y, slot.offsetMax.x, slot.offsetMax.y], COLOR.row, { size: 14, command: 'kit.claim' })
    const caption = b.childText(row.id)
    if (caption) caption.itemBindings = { text: 'Title' }
    const icon = b.panel(row.id, 'Kit Icon', [0, 0.5, 0, 0.5, 4, -18, 40, 18], { r: 1, g: 1, b: 1, a: 1 })
    if (icon.type === 'panel') icon.props.image = { kind: 'itemicon', itemId: -97956382, skinId: 0 }
    icon.itemBindings = { 'image.itemId': 'ItemId' }
  },

  hud(b) {
    b.data.canvas.rootLayer = 'Hud'
    const strip = b.panel(null, 'Status Strip', [0, 1, 0, 1, 16, -64, 232, -16], { r: 0.05, g: 0.06, b: 0.08, a: 0.7 })
    const icon = b.panel(strip.id, 'Status Icon', [0, 0.5, 0, 0.5, 8, -16, 40, 16], { r: 1, g: 1, b: 1, a: 1 })
    if (icon.type === 'panel') icon.props.image = { kind: 'itemicon', itemId: -97956382, skinId: 0 }
    b.text(strip.id, 'Players online: 42', [0, 0, 1, 1, 48, 0, -10, 0], { size: 14, align: 'MiddleLeft', color: COLOR.white, name: 'Status Text' })
  },
}

export function buildStarter(preset: LayoutPreset): LayoutData {
  const builder = new Builder()
  BUILD[preset](builder)
  return builder.data
}

export const STARTERS: { id: LayoutPreset; name: string; hint: string }[] = [
  { id: 'default', name: 'Window', hint: 'A title, some text and an OK button' },
  { id: 'confirm', name: 'Question', hint: 'Yes or no, before something happens' },
  { id: 'menu', name: 'Menu', hint: 'Buttons that run commands' },
  { id: 'tabbed', name: 'Menu with tabs', hint: 'Two pages and the buttons to switch' },
  { id: 'list', name: 'List', hint: 'One row you design, repeated for every entry' },
  { id: 'hud', name: 'Status bar', hint: 'Stays on screen while people play' },
  { id: 'empty', name: 'Blank', hint: 'Nothing on it yet' },
]
