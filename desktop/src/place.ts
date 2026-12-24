import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, type BrowserWindow, type Rectangle, screen } from 'electron'

/** Where the window was last, and whether it filled the screen. */
interface Place {
  bounds: Rectangle
  isMaximized: boolean
}

const path = () => join(app.getPath('userData'), 'window.json')

/** Null the first time, and when it was on a screen that isn't there anymore. */
export function lastPlace(): Place | null {
  try {
    const { bounds, isMaximized } = JSON.parse(readFileSync(path(), 'utf8')) as Place
    const { x, y, width, height } = bounds
    const { workArea } = screen.getDisplayMatching(bounds)
    // Enough of its top has to be there to drag it by.
    const isSeen = x + width > workArea.x + 100 && x < workArea.x + workArea.width - 100 && y > workArea.y - 20 && y < workArea.y + workArea.height - 60
    return isSeen && height > 0 ? { bounds, isMaximized: !!isMaximized } : null
  } catch {
    return null
  }
}

export function rememberPlace(window: BrowserWindow) {
  try {
    writeFileSync(path(), JSON.stringify({ bounds: window.getNormalBounds(), isMaximized: window.isMaximized() } satisfies Place))
  } catch {
    // Then it opens the way it does the first time.
  }
}
