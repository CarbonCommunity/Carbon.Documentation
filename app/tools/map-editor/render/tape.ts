import type { Vec3 } from '../format/world-file'
import { distance, flatDistance } from '../model/routes'
import { type Dots, type Lines } from './lines'

/** How far apart things on the map are, how much higher one is, and how steep it is between them. */
export const between = (a: Vec3, b: Vec3) => {
  const flat = flatDistance(a, b)
  return { length: distance(a, b), flat, rise: b[1] - a[1], steep: (Math.atan2(b[1] - a[1], flat) * 180) / Math.PI }
}

const meters = (value: number) => `${value < 100 ? value.toFixed(1) : Math.round(value).toLocaleString('en-US')} m`

/** A line that was measured, with what it measured written on it. */
export class Tape {
  private readonly labels: HTMLElement[] = []
  private points: Vec3[] = []

  constructor(
    private readonly container: HTMLElement,
    private readonly lines: Lines,
    private readonly dots: Dots
  ) {}

  set(points: Vec3[], next: Vec3 | null) {
    this.points = next ? [...points, next] : points
    this.lines.set(this.points.length > 1 ? [{ points: this.points, color: '#ffffff', width: 2.5 }] : [])
    this.dots.set(points.map((at) => ({ at, color: '#ffd54a' })))
    while (this.labels.length > Math.max(0, this.points.length - 1)) this.labels.pop()!.remove()
    for (let i = 1; i < this.points.length; i++) {
      let label = this.labels[i - 1]
      if (!label) {
        label = document.createElement('div')
        label.className = 'map-editor-readout tape'
        this.container.append(label)
        this.labels.push(label)
      }
      const { length, rise } = between(this.points[i - 1], this.points[i])
      const text = `${meters(length)}${Math.abs(rise) > 0.05 ? `  ${rise > 0 ? '↑' : '↓'} ${meters(Math.abs(rise))}` : ''}`
      if (label.textContent !== text) label.textContent = text
    }
  }

  /** Keeps the words on the line while the camera moves. */
  update(onScreen: (at: Vec3) => { x: number; y: number } | null) {
    for (let i = 0; i < this.labels.length; i++) {
      const [a, b] = [this.points[i], this.points[i + 1]]
      const at = onScreen([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2])
      this.labels[i].hidden = !at
      if (at) this.labels[i].style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -50%)`
    }
  }

  clear() {
    this.points = []
    this.lines.clear()
    for (const label of this.labels.splice(0)) label.remove()
  }
}
