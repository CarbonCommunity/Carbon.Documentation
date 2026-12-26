import { desktopCapturer, ipcMain, type Session } from 'electron'
import type { ScreenSource } from '../../app/tools/map-editor/model/desktop'

/** The Layout Designer can show the running game behind a layout. A browser asks which window by itself; here the page does (page/ScreenPicker.vue). */
export function startScreens(session: Session) {
  let round = 0
  session.setDisplayMediaRequestHandler(async ({ frame }, answer) => {
    if (!frame) return answer(null)
    const sources = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 320, height: 180 } }).catch(() => [])
    if (frame.isDestroyed()) return answer(null)
    const number = ++round
    const list = sources.map(({ id, name, thumbnail }): ScreenSource => ({ id, name, picture: thumbnail.isEmpty() ? '' : thumbnail.toDataURL() }))
    const hear = (event: Electron.IpcMainEvent, answered: unknown, id: unknown) => {
      // Another question in the meantime ends this one.
      if (answered === number && event.senderFrame !== frame) return
      ipcMain.off('screen-picked', hear)
      const source = answered === number ? sources.find((x) => x.id === id) : undefined
      answer(source ? { video: source } : null)
    }
    ipcMain.on('screen-picked', hear)
    frame.send('pick-screen', number, list)
  })
}
