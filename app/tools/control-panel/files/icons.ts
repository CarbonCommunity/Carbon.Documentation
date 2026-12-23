import { File, FileArchive, FileBraces, FileCode, FileCog, FileDigit, FileImage, FileLock, FileSymlink, FileTerminal, FileText, ScrollText } from '@lucide/vue'
import type { Component } from 'vue'
import type { FileEntry } from '../../server/files'
import { languageOf } from './languages'

type Look = { icon: Component; color: string }

const BY_LANGUAGE: Record<string, Look> = {
  csharp: { icon: FileCode, color: '#8fc98a' },
  json: { icon: FileBraces, color: '#e6b574' },
  console: { icon: FileCog, color: '#ff8467' },
  ini: { icon: FileCog, color: '#b0a9a0' },
  toml: { icon: FileCog, color: '#b0a9a0' },
  yaml: { icon: FileCog, color: '#c9c2f0' },
  log: { icon: ScrollText, color: '#7fa9c9' },
  shell: { icon: FileTerminal, color: '#a3c987' },
  powershell: { icon: FileTerminal, color: '#7fa9c9' },
  text: { icon: FileText, color: '#b0a9a0' },
  markdown: { icon: FileText, color: '#7fa9c9' },
}
const CODE: Look = { icon: FileCode, color: '#c9c2f0' }
const FAINT = 'var(--faint)'

export function lookOf({ name, kind }: Pick<FileEntry, 'name' | 'kind'>): Look {
  if (kind === 'closed') return { icon: FileLock, color: 'var(--warn)' }
  if (kind === 'link') return { icon: FileSymlink, color: FAINT }
  if (kind === 'binary') {
    if (/\.(png|jpe?g|gif|bmp|webp|tga|dds|ico|psd)$/i.test(name)) return { icon: FileImage, color: FAINT }
    if (/\.(zip|gz|7z|rar|tar|xz|bz2|cszip|nupkg)$/i.test(name)) return { icon: FileArchive, color: FAINT }
    return { icon: FileDigit, color: FAINT }
  }
  if (!name.includes('.')) return { icon: File, color: '#b0a9a0' }
  return BY_LANGUAGE[languageOf(name)] ?? CODE
}
