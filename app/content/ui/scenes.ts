import type { UiElement } from './lui'

export interface Scene {
  label: string
  /** x, y, width and height of the part to show, from the top left of the 1280x720 canvas. */
  view: [number, number, number, number]
  elements: UiElement[]
}

const FULL = [0, 0, 1, 1] as UiElement['at']
const CENTER = [0.5, 0.5, 0.5, 0.5] as UiElement['at']
const spaced = (text: string) => text.toUpperCase().split('').join('\u200a\u200a\u200a')

/** The window from the first example on the LUI page. */
const welcome = (votes: string | null): UiElement[] => [
  { id: 'window', at: CENTER, offset: [-180, -100, 180, 100], color: '0.11 0.11 0.1 0.97' },
  { id: 'bar', parent: 'window', at: [0, 1, 1, 1], offset: [0, -40, 0, 0], color: '0.8 0.21 0.13 1' },
  { parent: 'bar', at: FULL, offset: [14, 0, -14, 0], text: 'Welcome', size: 16, bold: true, align: 'MiddleLeft' },
  { parent: 'window', at: FULL, offset: [16, 56, -16, -54], text: 'Hi Raven.\nThe map wipes on Thursday at 18:00.', size: 14, textColor: '0.9 0.88 0.85 1', align: 'UpperLeft' },
  { id: 'close', parent: 'window', at: [1, 0, 1, 0], offset: [-112, 12, -12, 44], color: '0.26 0.25 0.23 1' },
  { parent: 'close', at: FULL, text: 'Close', size: 14 },
  ...(votes
    ? ([
        { id: 'vote', parent: 'window', at: [0, 0, 0, 0], offset: [12, 12, 132, 44], color: '0.3 0.46 0.24 1' },
        { parent: 'vote', at: FULL, text: 'Vote for night', size: 14 },
        { parent: 'window', at: [0, 0, 0, 0], offset: [144, 12, 240, 44], text: votes, size: 14, align: 'MiddleLeft' },
      ] satisfies UiElement[])
    : []),
]

const ROWS = ['Raven', 'Bolt', 'Old Greg', 'Mina', 'Tarkin', 'Pip', 'Sable', 'Juno', 'Kestrel']

const list: UiElement[] = [
  { id: 'window', at: CENTER, offset: [-150, -130, 150, 130], color: '0.11 0.11 0.1 0.97' },
  { parent: 'window', at: [0, 1, 1, 1], offset: [14, -40, -14, 0], text: 'Online now', size: 16, bold: true, align: 'MiddleLeft' },
  { id: 'scroll', parent: 'window', at: FULL, offset: [10, 10, -10, -44], clip: true },
  ...ROWS.flatMap((name, i): UiElement[] => [
    { id: `row${i}`, parent: 'scroll', at: [0, 1, 1, 1], offset: [0, -i * 34 - 30, -10, -i * 34], color: '0.2 0.19 0.18 1' },
    { parent: `row${i}`, at: FULL, offset: [10, 0, -10, 0], text: name, size: 14, align: 'MiddleLeft' },
  ]),
  { parent: 'scroll', at: [1, 0, 1, 1], offset: [-4, 0, 0, 0], color: '0.16 0.15 0.14 1' },
  { parent: 'scroll', at: [1, 1, 1, 1], offset: [-4, -138, 0, 0], color: '0.8 0.21 0.13 1' },
]

const classic: UiElement[] = [
  { id: 'panel', at: [0.35, 0.4, 0.65, 0.6], color: '0.1 0.1 0.1 0.95' },
  { parent: 'panel', at: [0, 0.4, 1, 1], text: 'Hello from CUI', size: 18 },
  { id: 'close', parent: 'panel', at: [0.35, 0.1, 0.65, 0.35], color: '0.7 0.2 0.2 1' },
  { parent: 'close', at: FULL, text: 'Close', size: 14 },
]

// The three module windows below use the numbers from ModalModule.cs, ColorPickerModule.cs and DatePickerModule.cs.
const MODULE_WINDOW: UiElement['at'] = [0.3, 0.275, 0.7, 0.825]
const module = (veil: number): UiElement[] => [
  { at: FULL, color: `0 0 0 ${veil}` },
  { id: 'main', at: MODULE_WINDOW, color: '0.09 0.09 0.09 0.85' },
]

function modal(): UiElement[] {
  const field = (index: number, name: string, isRequired = false): UiElement[] => [
    { id: `f${index}`, parent: 'content', at: [0, 0.8, 1, 1], offset: [0, index * -60, 0, index * -60], color: '0 0 0 0.5' },
    { parent: `f${index}`, at: [0.03, 0, 1, 0.85], text: spaced(name) + (isRequired ? '   *' : ''), size: 11, bold: true, align: 'UpperLeft' },
    { id: `o${index}`, parent: `f${index}`, at: [0, 0, 1, 0.55], color: '0.1 0.1 0.1 0.75' },
  ]
  const value = (index: number, text: string): UiElement => ({ parent: `o${index}`, at: [0.025, 0, 1, 1], text, size: 15, align: 'MiddleLeft' })

  return [
    ...module(0.99),
    { id: 'inner', parent: 'main', at: [0.1, 0.2, 0.9, 0.9] },
    { parent: 'inner', at: [0.025, 0, 1, 0.985], text: 'New event', size: 20, textColor: '1 1 1 0.7', align: 'UpperLeft' },
    { id: 'content', parent: 'inner', at: FULL, offset: [0, -35, 0, -35] },
    ...field(0, 'Name', true),
    value(0, 'Scrap rush'),
    ...field(1, 'Reward'),
    value(1, '500'),
    ...field(2, 'Difficulty'),
    { parent: 'o2', at: [0, 0, 0.5, 1], color: '0.1 0.1 0.1 0.75', text: '<', size: 10, textColor: '1 1 1 0.7' },
    { parent: 'o2', at: [0.5, 0, 1, 1], color: '0.1 0.1 0.1 0.75', text: '>', size: 10, textColor: '1 1 1 0.7' },
    { parent: 'o2', at: FULL, text: 'Normal', size: 12 },
    ...field(3, 'Announce in chat'),
    { parent: 'o3', at: [0.025, 0.1, 0.085, 0.9], color: '0.1 0.1 0.1 0.8', text: '\u2713', size: 14 },
    { parent: 'main', at: [0.05, 0.05, 1, 1], text: `*   ${spaced('Assign all required field values.')}\n     ${spaced('The modal is valid.')}`, size: 9, align: 'LowerLeft', textColor: '0.55 0.75 0.5 1' },
    { id: 'buttons', parent: 'main', at: [0.075, 0.025, 0.925, 0.1] },
    { parent: 'buttons', at: [0.7, 0, 0.84, 1], color: '0.1 0.1 0.1 0.85', text: spaced('Cancel'), size: 10, textColor: '1 1 1 0.7' },
    { parent: 'buttons', at: [0.85, 0, 1, 1], color: '0.49 0.75 0.22 0.6', text: spaced('Confirm'), size: 10, textColor: '1 1 1 0.7' },
  ]
}

function colorPicker(): UiElement[] {
  type Color = [number, number, number]
  const mix = (a: Color, b: Color, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Color
  const [red, green, blue, yellow]: Color[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 0.92, 0.016],
  ]
  const cells: UiElement[] = []
  const cell = (color: Color, x: number, y: number) =>
    cells.push({ parent: 'picker', at: [0, 0.95, 0.05, 1], offset: [x * 15.4, -y * 15.4, x * 15.4, -y * 15.4], color: `${color.map((v) => v.toFixed(3)).join(' ')} 1` })

  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) cell(mix(mix(red, yellow, (x + y) / 32), mix(blue, green, y / 20), x / 20), x, y)
    cell(mix([1, 1, 1], [0, 0, 0], y / 20), 21, y)
    cell(mix([0, 0, 0], [1, 1, 1], y / 20), y, 21)
  }

  return [
    ...module(0.75),
    { parent: 'main', at: [0, 0.8, 1, 0.98], text: 'Color Picker', size: 18, bold: true, textColor: '1 1 1 0.8', align: 'UpperCenter' },
    { id: 'picker', parent: 'main', at: [0.175, 0.1, 0.8, 0.9] },
    ...cells,
    { parent: 'main', at: [0.805, 0.085, 0.94, 0.15], offset: [0, -30, 0, -30], color: '0.1 0.1 0.1 0.9', text: ' #', size: 10, align: 'MiddleLeft' },
    { parent: 'main', at: [0.015, 0.085, 0.14, 0.15], offset: [0, -30, 0, -30], color: '0.1 0.1 0.1 0.9', text: '1 ', size: 10, align: 'MiddleRight' },
    { parent: 'main', at: [0.96, 0.95, 0.99, 0.99], color: '0.6 0.2 0.2 0.9', textColor: '1 0.5 0.5 1', text: 'X', size: 8 },
  ]
}

function datePicker(): UiElement[] {
  const months = 'January February March April May June July August September October November December'.split(' ')
  return [
    ...module(0.75),
    { parent: 'main', at: [0, 0.8, 1, 0.98], text: 'Date Picker', size: 18, bold: true, textColor: '1 1 1 0.8', align: 'UpperCenter' },
    { id: 'year', parent: 'main', at: [0.15, 0.86, 0.85, 0.92], color: '1 1 1 0.1', text: '2027', size: 10, textColor: '1 1 1 0.7' },
    { parent: 'year', at: [0, 0, 0.1, 1], color: '1 1 1 0.2', text: '<', size: 8 },
    { parent: 'year', at: [0.9, 0, 1, 1], color: '1 1 1 0.2', text: '>', size: 8 },
    { id: 'months', parent: 'main', at: [0.15, 0.71, 0.85, 0.85] },
    ...months.map((text, i): UiElement => {
      const x = (i % 6) / 6
      const y = i < 6 ? 0.5 : 0
      return { parent: 'months', at: [x, y, x + 1 / 6, y + 0.5], color: `1 1 1 ${i === 1 ? 0.2 : 0.1}`, text, size: 8, textColor: '1 1 1 0.7' }
    }),
    { id: 'days', parent: 'main', at: [0.15, 0.15, 0.85, 0.7] },
    ...Array.from({ length: 28 }, (_, i): UiElement => {
      const x = (i % 7) / 7
      const y = 1 - Math.floor(i / 7) * 0.2
      return { parent: 'days', at: [x, y - 0.2, x + 1 / 7, y], color: `1 1 1 ${i === 3 ? 0.2 : 0.05}`, text: `${i + 1}`, size: 8, textColor: '1 1 1 0.7' }
    }),
    { parent: 'main', at: [0.4, 0.05, 0.6, 0.12], color: '0.3 1 0.3 0.2', textColor: '0.8 1 0.8 1', text: spaced('Confirm'), size: 8 },
    { parent: 'main', at: [0.9, 0.95, 0.95, 0.99], color: '0.2 0.6 0.2 0.5', textColor: '0.5 1 0.5 1', text: 'NOW', size: 9 },
    { parent: 'main', at: [0.96, 0.95, 0.99, 0.99], color: '0.6 0.2 0.2 0.9', textColor: '1 0.5 0.5 1', text: 'X', size: 8 },
  ]
}

export const SCENES = {
  welcome: { label: 'A window titled Welcome with two lines of text and a Close button', view: [400, 230, 480, 260], elements: welcome(null) },
  votes: { label: 'The same window with a Vote for night button and the text 12 votes', view: [400, 230, 480, 260], elements: welcome('12 votes') },
  list: { label: 'A window with a scrolling list of player names', view: [400, 210, 480, 300], elements: list },
  classic: { label: 'A dark panel with the text Hello from CUI and a red Close button', view: [400, 250, 480, 220], elements: classic },
  modal: { label: 'The modal window with a name, a reward, a difficulty and a checkbox', view: [340, 100, 600, 450], elements: modal() },
  'color-picker': { label: 'The color picker with a grid of 400 colors, a brightness row and a column of grays', view: [340, 100, 600, 450], elements: colorPicker() },
  'date-picker': { label: 'The date picker with a year, twelve months and the days of the month', view: [340, 100, 600, 450], elements: datePicker() },
} satisfies Record<string, Scene>
