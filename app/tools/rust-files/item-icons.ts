import { onScopeDispose, shallowReactive, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { AssetClient } from './client'
import type { IconFolder } from './folder'
import type { PictureRenderer } from './render/picture-renderer'
import { iconFiles } from './use-rust-files'

/**
 * The pictures of the game's items for the whole site, out of the visitor's own Rust folder. Each is read when it is first
 * asked for and kept until another folder is picked.
 */

const { icons, client, library, step, error } = iconFiles

/** For visitors without a Rust folder, and until the browser lets the page read the one from last time. */
const online = (shortName: string) => `https://cdn.carbonmod.gg/items/${encodeURIComponent(shortName)}.png`

/** By short name. Null when the folder has none. */
const pictures = shallowReactive(new Map<string, string | null>())
const asked = new Set<string>()
/** Those in a pack are unpacked a few at a time, so they don't hold up models. */
const AT_ONCE = 4
let waiting: (() => Promise<void>)[] = []
let running = 0

watch(
  icons,
  () => {
    for (const url of pictures.values()) if (url) URL.revokeObjectURL(url)
    pictures.clear()
    asked.clear()
    waiting = []
  },
  { flush: 'sync' }
)

/** The address of an item's picture: undefined while it is on its way, null when there is none. Reactive. */
export function itemIcon(shortName: string): string | null | undefined {
  const folder = icons.value
  if (folder === undefined) return undefined
  if (folder === null) return online(shortName)
  const known = pictures.get(shortName)
  if (known !== undefined) return known
  if (folder !== 'pack') ask(shortName, folder, () => fileOf(folder, shortName))
  else if (library.value) {
    const from = client.value!
    ask(shortName, folder, () => drawn(from, shortName))
  } else if (error.value && !step.value) return online(shortName)
  return undefined
}

/** Whether `itemIcon` has something to show right away. */
export const hasItemIcon = (shortName: string) => icons.value === null || pictures.has(shortName)

function ask(shortName: string, folder: IconFolder, read: () => Promise<Blob | null>) {
  if (asked.has(shortName)) return
  asked.add(shortName)
  waiting.push(async () => {
    const from = client.value
    const blob = await read().catch(() => null)
    if (icons.value !== folder) return
    // The workers stopped on the way. It is asked for again once they are back.
    if (!blob && folder === 'pack' && from?.isStopped) asked.delete(shortName)
    else pictures.set(shortName, blob && URL.createObjectURL(blob))
  })
  // Not while whoever asks is still drawing.
  queueMicrotask(next)
}

function next() {
  while (running < AT_ONCE && waiting.length) {
    running++
    void waiting.shift()!().finally(() => {
      running--
      next()
    })
  }
}

async function fileOf(folder: Exclude<IconFolder, 'pack'>, shortName: string): Promise<File | null> {
  const name = `${shortName}.png`
  return folder instanceof Map ? (folder.get(name) ?? null) : (await folder.getFileHandle(name)).getFile()
}

let renderer: Promise<PictureRenderer> | null = null

async function drawn(from: AssetClient, shortName: string): Promise<Blob | null> {
  const picture = await from.itemIcon(shortName)
  if (!picture) return null
  // It comes with three.js, which most visitors with icons don't need.
  renderer ??= import('./render/picture-renderer').then((x) => new x.PictureRenderer())
  const canvas = (await renderer).draw(picture)
  return canvas && new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
}

/** Looks for the folder, and keeps a pack open for as long as the calling component shows icons. */
export function useItemIcons(isUsed: MaybeRefOrGetter<boolean> = true) {
  let release: (() => void) | undefined
  const letGo = () => {
    release?.()
    release = undefined
  }
  watch(
    () => toValue(isUsed) && (icons.value ?? 'none'),
    (folder) => {
      if (folder) iconFiles.find()
      if (folder !== 'pack') letGo()
      else release ??= iconFiles.hold()
    },
    { immediate: true }
  )
  onScopeDispose(letGo)
}
