import { ClipboardCopy, Copy, Download, FolderInput, History, Pencil, Trash2 } from '@lucide/vue'
import { copyText } from '../model/clipboard'
import type { Layout } from '../model/layout'
import { confirmDialog, notify, promptDialog } from '../state/dialogs'
import { downloadLayouts, exportJson } from '../state/files'
import { deleteLayout, duplicateLayout, folders, persist, renameLayout, restoreBackup, setLayoutFolder } from '../state/layouts'
import type { MenuItem } from './menu'

async function rename({ id, name }: Layout) {
  const next = await promptDialog({ title: 'Rename the layout', confirm: 'Rename', field: { label: 'Name', value: name } })
  if (next) renameLayout(id, next)
}

async function move({ id, folder }: Layout) {
  const next = await promptDialog({
    title: 'Move to a folder',
    confirm: 'Move',
    field: { label: 'Folder', value: folder ?? '', suggestions: folders.value, canBeEmpty: true, hint: 'A new name makes a new folder. Leave it empty for no folder.' },
  })
  if (next !== null) setLayoutFolder(id, next)
}

async function revert({ id, name }: Layout) {
  if (await confirmDialog({ title: 'Go back to how it was opened?', text: `“${name}” goes back to what it looked like when you last opened it.`, confirm: 'Go back' })) restoreBackup(id)
}

async function destroy({ id, name }: Layout) {
  if (await confirmDialog({ title: `Delete “${name}”?`, text: 'It is only stored in this browser, so it can’t be brought back.', confirm: 'Delete', danger: true })) deleteLayout(id)
}

export async function copyLayouts(items: Layout[]) {
  persist()
  if (await copyText(exportJson(items))) notify('Copied. Paste it into “Import” to get it back.')
  else notify('The browser didn’t allow copying. Save it as a file instead.', true)
}

export const layoutItems = (layout: Layout): MenuItem[] => [
  { label: 'Rename', icon: Pencil, run: () => void rename(layout) },
  { label: 'Duplicate', icon: Copy, run: () => duplicateLayout(layout.id) },
  { label: 'Move to a folder', icon: FolderInput, run: () => void move(layout) },
  { label: 'Save as a file', icon: Download, isFirst: true, run: () => downloadLayouts([layout]) },
  { label: 'Copy to the clipboard', icon: ClipboardCopy, run: () => void copyLayouts([layout]) },
  { label: 'Go back to how it was opened', icon: History, isDisabled: !layout.backup, run: () => void revert(layout) },
  { label: 'Delete', icon: Trash2, isDanger: true, isFirst: true, run: () => void destroy(layout) },
]
