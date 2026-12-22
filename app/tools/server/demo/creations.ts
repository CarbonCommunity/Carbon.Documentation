import type { ContentKind, Star } from '../calls'

/** Pictures and patterns the demo's players made. */

const WIDTH = 384
const HEIGHT = 192

interface Drawing {
  background: string
  ink: string
  lines: string[]
}

const SIGNS: Drawing[] = [
  { background: '#6d4a2c', ink: '#f2e6cf', lines: ['TRADING POST', 'knock first'] },
  { background: '#23303b', ink: '#8fd0ff', lines: ['PLEASE', 'DON’T RAID'] },
  { background: '#f0e9da', ink: '#b5371f', lines: ['BEWARE', 'OF THE CHICKEN'] },
  { background: '#39502b', ink: '#e9f0c8', lines: ['PUMPKIN FARM', 'do not eat'] },
  { background: '#1d1b1a', ink: '#ff7a4d', lines: ['OPEN 24/7'] },
  { background: '#c9a04a', ink: '#2a2118', lines: ['WANTED', 'Old Salt', '500 scrap'] },
]

function bytesOf(canvas: HTMLCanvasElement, type: string) {
  return Uint8Array.from(atob(canvas.toDataURL(type, 0.85).split(',')[1]), (x) => x.charCodeAt(0))
}

function canvasOf(width: number, height: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  return [canvas, canvas.getContext('2d')!] as const
}

function drawSign({ background, ink, lines }: Drawing) {
  const [canvas, context] = canvasOf(WIDTH, HEIGHT)
  context.fillStyle = background
  context.fillRect(0, 0, WIDTH, HEIGHT)
  context.strokeStyle = context.fillStyle = ink
  context.lineWidth = 6
  context.strokeRect(12, 12, WIDTH - 24, HEIGHT - 24)
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  lines.forEach((line, i) => {
    context.font = `${i === 0 ? 700 : 500} ${i === 0 ? 42 : 28}px sans-serif`
    context.fillText(line, WIDTH / 2, HEIGHT / 2 + (i - (lines.length - 1) / 2) * 44, WIDTH - 50)
  })
  return bytesOf(canvas, 'image/png')
}

/** Hills in the evening, a little different each time. */
function drawPhoto(seed: number) {
  const [canvas, context] = canvasOf(384, 216)
  const sky = context.createLinearGradient(0, 0, 0, 216)
  sky.addColorStop(0, ['#31486b', '#5c7fa3', '#2b2f45'][seed % 3])
  sky.addColorStop(1, ['#e79a62', '#dfe3d4', '#b0608a'][seed % 3])
  context.fillStyle = sky
  context.fillRect(0, 0, 384, 216)
  context.fillStyle = '#ffe9bd'
  context.beginPath()
  context.arc(90 + seed * 70, 105, 17, 0, Math.PI * 2)
  context.fill()
  for (const [i, color] of ['#4a5a55', '#35443b', '#222c25'].entries()) {
    context.fillStyle = color
    context.beginPath()
    context.moveTo(0, 216)
    for (let x = 0; x <= 384; x += 8) context.lineTo(x, 125 + i * 26 + Math.sin(x / (46 - i * 9) + seed * 2 + i) * (17 - i * 3))
    context.lineTo(384, 216)
    context.fill()
  }
  return bytesOf(canvas, 'image/jpeg')
}

function heart(): Star[] {
  return Array.from({ length: 26 }, (_, i) => {
    const t = (i / 26) * Math.PI * 2
    return { x: (16 * Math.sin(t) ** 3) / 18, y: (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 18, color: i % 2 ? [1, 0.25, 0.35] : [1, 0.7, 0.4] }
  })
}

/** A snowman, the way Rust stores a sculpture. Its LZ4 has nothing but plain bytes in it. */
function carve() {
  const [width, height, depth] = [30, 36, 30]
  const balls = [[0, 8, 0, 9], [0, 19, 0, 6.5], [0, 28, 0, 4.8], [0, 28, 5, 1.5], [7, 20, 0, 1.8], [-7, 20, 0, 1.8]]
  const field = new Uint8Array(width * height * depth)
  for (let i = 0; i < field.length; i++) {
    const [x, y, z] = [(i % width) - 14.5, Math.floor(i / width) % height, Math.floor(i / (width * height)) - 14.5]
    const distance = Math.max(1 - y, Math.min(...balls.map(([bx, by, bz, radius]) => Math.hypot(x - bx, y - by, z - bz) - radius)))
    field[i] = Math.min(255, Math.max(0, (distance / 10 + 0.5) * 255))
  }
  const size = new DataView(new ArrayBuffer(17))
  size.setUint16(0, 0x0a0f)
  for (const [i, value] of [width, height, depth].entries()) {
    size.setUint8(2 + i * 5, 13 + i * 8)
    size.setFloat32(3 + i * 5, value, true)
  }
  const message = [...new Uint8Array(size.buffer), 18, (field.length & 127) | 128, ((field.length >> 7) & 127) | 128, field.length >> 14, ...field]
  const rest = message.length - 15
  return Uint8Array.from([0xf0, ...Array<number>(Math.floor(rest / 255)).fill(255), rest % 255, ...message])
}

export interface DemoCreation {
  kind: ContentKind
  shortName: string
  text?: string
  /** Which players of the demo worked on it, the last one first. */
  authors: number[]
  files?: (() => Uint8Array)[]
  stars?: Star[]
}

const sign = (index: number) => () => drawSign(SIGNS[index])
const photo = (seed: number) => () => drawPhoto(seed)

export const CREATIONS: DemoCreation[] = [
  { kind: 'photo', shortName: 'photo.entity', authors: [0], files: [photo(0)] },
  { kind: 'sign', shortName: 'sign.large.wood', authors: [4], files: [sign(0)] },
  { kind: 'sign', shortName: 'sign.neon.xl.animated', authors: [2, 7], files: [sign(4), sign(1), sign(2)] },
  { kind: 'shop', shortName: 'vendingmachine.deployed', text: 'Rook’s fair prices', authors: [6] },
  { kind: 'sign', shortName: 'sign.pictureframe.landscape', authors: [1], files: [sign(2)] },
  { kind: 'firework', shortName: 'mortarpattern', authors: [5], stars: heart() },
  { kind: 'photo', shortName: 'photo.entity', authors: [9], files: [photo(1)] },
  { kind: 'sign', shortName: 'sign.wooden.huge', authors: [7, 5], files: [sign(3)] },
  { kind: 'sculpture', shortName: 'sculpture.ice.deployed', authors: [3], files: [carve] },
  { kind: 'sign', shortName: 'sign.medium.wood', authors: [4, 0], files: [sign(5)] },
  { kind: 'photo', shortName: 'photo.entity', authors: [4], files: [photo(2)] },
  { kind: 'sign', shortName: 'sign.post.single', authors: [10], files: [sign(1)] },
]
