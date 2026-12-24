import type { Axis } from '../model/arrange'

const AXES = ['x', 'y', 'z'] as const
const COLORS = ['#ef6b62', '#8fc46f', '#7fa9e9']

/** A few words next to the pointer while something is dragged, and the number typed meanwhile. */
export class Readout {
  private readonly element = document.createElement('div')
  private text = ''
  typed = ''

  constructor(container: HTMLElement) {
    this.element.className = 'map-editor-readout'
    this.element.hidden = true
    container.append(this.element)
  }

  /** The typed number, or null when there is none yet. */
  get number() {
    const value = Number(this.typed.replace(',', '.'))
    return this.typed && this.typed !== '-' && this.typed !== '.' && Number.isFinite(value) ? value : null
  }

  /** Takes a key. Gives whether it was a part of a number. */
  type(key: string) {
    if (key === 'Backspace' && this.typed) this.typed = this.typed.slice(0, -1)
    else if (key === '-') this.typed = this.typed.startsWith('-') ? this.typed.slice(1) : `-${this.typed}`
    else if (/^[\d.,]$/.test(key) && this.typed.length < 9) this.typed += key
    else return false
    return true
  }

  /** `x` and `y` are pixels of the canvas. */
  show(text: string, x: number, y: number, axis: Axis | null = null) {
    const all = this.typed ? `${axis === null ? '' : `${AXES[axis].toUpperCase()} `}${this.typed}▏` : text
    if (all !== this.text) this.element.textContent = this.text = all
    this.element.style.setProperty('--at', axis === null ? '#ffd54a' : COLORS[axis])
    this.element.style.transform = `translate(${Math.round(x + 18)}px, ${Math.round(y + 16)}px)`
    this.element.hidden = !all
  }

  hide() {
    this.typed = this.text = ''
    this.element.hidden = true
  }

  dispose() {
    this.element.remove()
  }
}
