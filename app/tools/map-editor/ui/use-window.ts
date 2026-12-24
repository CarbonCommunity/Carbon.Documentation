import { onBeforeUnmount, onMounted, watch } from 'vue'
import type { Editor } from '../editor'
import type { AppFile } from '../format/file-handle'
import { desktopApp } from '../model/desktop'

/** What the window around the editor shows: the map's name in the title, and in the Windows app how far things are in the taskbar. */
export function useWindow({ document }: Editor, progress: () => number | null, open: (file: AppFile) => void) {
  const app = desktopApp()

  onMounted(() => {
    const { title } = window.document
    const stop = watch(() => document.value && `${document.value.isChanged.value ? '• ' : ''}${document.value.name.value || 'Map'} - Map Editor`, (next) => (window.document.title = next || title), { immediate: true })
    onBeforeUnmount(() => {
      stop()
      window.document.title = title
    })
  })

  if (!app) return
  watch(progress, (part) => app.setProgress(part))
  onMounted(() => app.onOpen((id, name) => open({ isInApp: true, id, name })))
}
