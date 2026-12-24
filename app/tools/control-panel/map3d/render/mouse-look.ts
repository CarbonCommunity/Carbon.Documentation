/** A move this long (pixels) may be the browser's mistake: some jump by half the screen once in a while when the mouse is locked. */
const JUMP = 180
/** It is one if it's also this many times as long as the moves around it. */
const TIMES = 8
/** Longer apart than this (ms) and two moves say nothing about each other. */
const APART = 60

/** Reads a locked mouse. A move that looks like a mistake waits for the next one, which shows whether the hand is really that fast. */
export class MouseLook {
  /** What to turn by after `read`, in pixels. */
  x = 0
  y = 0
  private heldX = 0
  private heldY = 0
  private last = 0
  private time = -Infinity

  read({ movementX, movementY, timeStamp }: MouseEvent) {
    this.x = movementX
    this.y = movementY
    const long = Math.hypot(movementX, movementY)
    const held = Math.hypot(this.heldX, this.heldY)
    const isNear = timeStamp - this.time < APART
    if (held && isNear) {
      const isSameWay = movementX * this.heldX + movementY * this.heldY > 0
      if (isSameWay && long * TIMES > held) {
        this.x += this.heldX
        this.y += this.heldY
      }
    } else if (long > JUMP && long > (isNear ? this.last : 0) * TIMES) {
      this.heldX = movementX
      this.heldY = movementY
      this.x = this.y = 0
      this.time = timeStamp
      return
    }
    this.heldX = this.heldY = 0
    this.last = long
    this.time = timeStamp
  }
}

/** Hides the mouse and keeps it in place. Without the system's own speeding up, it turns the same way for the same move of the hand, as in the game. */
export function lockMouse(canvas: HTMLCanvasElement, isRaw: boolean, onFail: () => void = () => {}) {
  const ask = (options?: { unadjustedMovement: boolean }) => canvas.requestPointerLock(options) as unknown as Promise<void> | undefined
  try {
    const asked = ask(isRaw ? { unadjustedMovement: true } : undefined)
    asked?.catch((ex: unknown) => {
      // Not every system can leave that out.
      if (isRaw && ex instanceof DOMException && ex.name === 'NotSupportedError') lockMouse(canvas, false, onFail)
      else onFail()
    })
  } catch {
    // Not allowed here: dragging still looks around, as far as the screen goes.
    onFail()
  }
}
