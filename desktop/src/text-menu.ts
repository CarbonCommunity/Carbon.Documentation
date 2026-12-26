import { type BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'

/** Browsers have this menu by themselves, Electron doesn't. Where a tool shows its own menu, this one isn't asked for. */
export function addTextMenu(window: BrowserWindow) {
  window.webContents.on('context-menu', (_event, { isEditable, selectionText, editFlags, frame }) => {
    const copy: MenuItemConstructorOptions = { role: 'copy', label: 'Copy', enabled: editFlags.canCopy }
    const items: MenuItemConstructorOptions[] = isEditable
      ? [
          { role: 'undo', label: 'Undo', enabled: editFlags.canUndo },
          { role: 'redo', label: 'Redo', enabled: editFlags.canRedo },
          { type: 'separator' },
          { role: 'cut', label: 'Cut', enabled: editFlags.canCut },
          copy,
          { role: 'paste', label: 'Paste', enabled: editFlags.canPaste },
          { type: 'separator' },
          { role: 'selectAll', label: 'Select all', enabled: editFlags.canSelectAll },
        ]
      : selectionText.trim()
        ? [copy]
        : []
    if (items.length) Menu.buildFromTemplate(items).popup({ window, frame: frame ?? undefined })
  })
}
