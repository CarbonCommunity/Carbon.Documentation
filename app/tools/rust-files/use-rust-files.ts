import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { AssetClient } from './client'
import { folderFromFileList, forgetFolder, type IconFolder, pickWithDirectoryPicker, rememberedFolder, supportsDirectoryPicker, validate, type PickedFolder, type RememberedFolder } from './folder'
import type { LibraryInfo } from './library'
import { isWindows, needsPlainPicker, setPlainPicker } from './plain-picker'

/**
 * The Rust client's folder, picked once for the whole site: every page that draws something out
 * of the game shares the folder, the workers that read it and the state shown while it opens.
 */

const folder = ref('')
/** What is happening to the folder right now, null when nothing is. */
const step = ref<'scan' | 'index' | null>(null)
const found = ref(0)
const indexed = ref(0)
const library = shallowRef<LibraryInfo | null>(null)
const error = ref('')
/** The folder picker closed without a folder. Chrome won't open anything in Program Files with it, and reports that as a cancel. */
const refused = ref(false)
/** The <input> opens the folder, because the browser's own picker would refuse it. Taken for granted on Windows until the other one worked. */
const isPlain = ref(false)
/** A folder from an earlier visit that the browser wants a click for. */
const remembered = shallowRef<RememberedFolder | null>(null)
/** Reads the folder. There as soon as it starts to open, ready once `library` is set. */
const client = shallowRef<AssetClient | null>(null)

/** Files picked in a browser that can't remember folders: they last until the page is reloaded. */
const held = shallowRef<PickedFolder | null>(null)
/** Undefined until someone looked for a folder, null without one that can be read. Stays when the workers stop. */
const icons = shallowRef<IconFolder | null>()
/** The name of the folder that is open, or would be once a page needs it. */
const known = computed(() => folder.value || remembered.value?.name || held.value?.name || '')
/** The name of a folder that is closed, but can be opened without picking it. */
const closed = computed(() => remembered.value?.name || (!library.value && !step.value && held.value?.name) || '')
/** Goes up whenever a folder is opened or closed, so a slower one before it can't win. */
let opening = 0
let openName = ''
let users = 0
let resting: ReturnType<typeof setTimeout> | undefined

const messageOf = (ex: unknown) => (ex instanceof Error ? ex.message : String(ex))

const onScan = (count: number, name: string) => {
  if (count === 0) begin(name)
  found.value = count
}

/** Icons that were read stay when a page opens the folder they are from. */
async function setIcons(next: IconFolder | null, current: number) {
  const now = icons.value
  const isHandle = (x: typeof now): x is FileSystemDirectoryHandle => !!x && x !== 'pack' && 'isSameEntry' in x
  if (isHandle(next) && isHandle(now) && (await next.isSameEntry(now))) return
  if (current === opening) icons.value = next
}

function begin(name: string) {
  step.value = 'scan'
  folder.value = name
  found.value = 0
  indexed.value = 0
  error.value = ''
  refused.value = false
}

function fail(ex: unknown) {
  step.value = null
  folder.value = openName
  error.value = messageOf(ex)
}

/** Stops the workers. The folder stays known, so it opens again without asking. */
function close() {
  opening++
  client.value?.dispose()
  client.value = null
  library.value = null
  folder.value = openName = ''
  error.value = ''
  step.value = null
}

async function open(picked: PickedFolder) {
  const problem = validate(picked)
  if (problem) return fail(problem)
  close()
  const current = opening
  begin(picked.name)
  found.value = picked.files.length
  step.value = 'index'
  const opened = new AssetClient()
  client.value = opened
  try {
    const info = await opened.open(picked, (done, total) => {
      if (current !== opening) return
      indexed.value = done
      found.value = total
    })
    if (current !== opening) return
    openName = picked.name
    remembered.value = null
    held.value = picked
    void setIcons(picked.icons, current)
    step.value = null
    library.value = info
  } catch (ex) {
    if (current !== opening) return
    close()
    fail(ex)
  }
}

async function pick() {
  refused.value = false
  try {
    await open(await pickWithDirectoryPicker(onScan))
    if (library.value && !error.value) setPlainPicker('folder', (isPlain.value = false))
  } catch (ex) {
    if (ex instanceof DOMException && ex.name === 'AbortError') refused.value = true
    else fail(ex)
  }
}

async function pickFromInput(files: FileList) {
  await open(folderFromFileList(files))
  if (library.value && !error.value && supportsDirectoryPicker) setPlainPicker('folder', (isPlain.value = true))
}

async function reopen() {
  const current = opening
  const picked = remembered.value ? await remembered.value.open(onScan) : held.value
  if (current !== opening) return
  if (picked) await open(picked)
  else fail('The browser wasn’t allowed to read the folder.')
}

/** Gives back the memory the files take. The folder stays picked. */
async function unload() {
  close()
  const current = opening
  // Read afresh when it can be: the game may have been updated by then.
  const value = await rememberedFolder()
  if (value && value.name === held.value?.name && current === opening && !client.value && !step.value) remembered.value = value
}

async function forget() {
  close()
  remembered.value = null
  held.value = null
  icons.value = null
  await forgetFolder()
}

/** Finds the folder of last time, and opens it when that needs no click. */
async function wake(isOpening: boolean) {
  const current = opening
  const value = await rememberedFolder()
  isPlain.value = supportsDirectoryPicker && (needsPlainPicker('folder') ?? (!value && isWindows()))
  if (current !== opening || users === 0 || client.value || step.value) return
  if (value) {
    remembered.value = value
    if (isOpening && value.granted) await reopen()
  } else if (isOpening && held.value) {
    await open(held.value)
  }
}

let looking: Promise<void> | undefined

/** Finds the icons of the folder of last time, unless a page opened one already. */
function findIcons() {
  looking ??= (async () => {
    const value = await rememberedFolder()
    const found = value?.granted ? await value.icons().catch(() => null) : null
    if (icons.value === undefined) icons.value = found
  })()
}

/**
 * Uses the folder for as long as the calling component lives. The workers hold on to a lot of memory, so
 * they stop when nothing uses them anymore, `linger` milliseconds later. Without `isOpening` a folder that
 * isn't open yet stays closed.
 */
export function useRustFiles(linger = 0, isOpening = true) {
  onScopeDispose(holdFolder(linger, isOpening))
  return { folder, step, found, indexed, library, known, closed, error, remembered, refused, isPlain, client, pick, pickFromInput, reopen, unload, forget }
}

/** The same for what isn't tied to one component. Returns what lets go of it, to call once. */
function holdFolder(linger: number, isOpening: boolean) {
  users++
  clearTimeout(resting)
  if (!client.value && !step.value) void wake(isOpening)
  return () => {
    if (--users > 0) return
    if (linger) resting = setTimeout(close, linger)
    else close()
  }
}

/** What item-icons.ts needs, which reads icons without opening the bundles. */
export const iconFiles = { icons, client, library, step, error, find: findIcons, hold: () => holdFolder(30_000, true) }

export type RustFiles = ReturnType<typeof useRustFiles>
