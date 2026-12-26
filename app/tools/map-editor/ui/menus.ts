import { ArrowDownToLine, ArrowLeftRight, ArrowRightLeft, BookOpen, Boxes, ClipboardPaste, Copy, CopyPlus, Crosshair, Download, Eye, EyeOff, FolderCog, FolderOpen, Footprints, Gamepad2, GraduationCap, Group, History, Keyboard, Lock, LockOpen, Map as MapIcon, MapPinned, Maximize, Mountain, PackageSearch, PanelsTopLeft, Play, Redo2, Replace, ReplaceAll, RotateCcw, Save, SaveAll, ScanEye, Scissors, Search, Server, SlidersHorizontal, SquareDashed, Trash2, Undo2, Ungroup, Unlink, Users } from '@lucide/vue'
import { type Component, computed, type ComputedRef, type Ref } from 'vue'
import type { Editor } from '../editor'
import type { Guide } from '../guide/guide'
import { lessonFor } from '../guide/lessons'
import { HAS_NEXT_CARBON } from '../model/awaited'
import { canDownload, desktopApp, DOWNLOAD } from '../model/desktop'
import { readableName } from '../model/prefabs'
import type { Command } from './commands'
import { PANELS, TOOLS } from './tools'
import { VIEWS } from './views'
import type { Workspace } from './workspace'

export interface MenuItem {
  name: string
  key?: string
  isOff?: boolean
  /** Shows a check in front when it's on. */
  isOn?: boolean
  /** A line above it. */
  starts?: boolean
  href?: string
  icon?: Component
  /** For the search: what else people may call it. */
  words?: string
  run?: () => void
}

export interface MenuGroup {
  /** What commands say they belong to (see commands.ts). */
  id: 'File' | 'Edit' | 'Selected' | 'Windows' | 'Help'
  name: string
  items: MenuItem[]
}

/** What only the page itself can do. */
interface Actions {
  isSaving: Ref<boolean>
  isWalking: Ref<boolean>
  isFull: Ref<boolean>
  hasFiles: ComputedRef<boolean>
  /** Views that are kept, by their numbers, and the next free number. */
  kept: Ref<Record<string, unknown>>
  free: Ref<number>
  start: () => void
  save: (isNew?: boolean) => void
  openFiles: () => void
  openVersions: () => void
  search: () => void
  walk: () => void
  seeAll: () => void
  openMap: () => void
  toggleFull: () => void
  toggleDark: () => void
  breakApart: () => void
  findPrefab: (use?: 'place' | 'replace') => void
  /** Looks through the map, which offers to convert it too. */
  check: () => void
  keepView: (number: number) => void
  goToView: (number: number) => void
}

export function useMenus(editor: Editor, workspace: Workspace, guide: Guide, act: Actions) {
  const { selected, tool } = editor

  const groups = computed<MenuGroup[]>(() => {
    const map = editor.document.value
    if (!map) return []
    const has = selected.value.length > 0
    const [first] = selected.value
    const path = first && editor.prefabs.pathOf(first.prefab)
    const what = !has ? 'nothing' : selected.value.length > 1 ? `${selected.value.length.toLocaleString('en-US')} objects` : path ? readableName(path) : 'one object'
    return [
      { id: 'File', name: 'This map', items: [
        { name: 'New or open', key: 'Ctrl O', icon: FolderOpen, words: 'load import start screen', run: act.start },
        { name: 'Save', key: 'Ctrl S', icon: Save, isOff: act.isSaving.value, words: 'export download write file', run: () => act.save() },
        { name: 'Save as', key: 'Ctrl Shift S', icon: SaveAll, isOff: act.isSaving.value, run: () => act.save(true) },
        { name: 'Earlier versions', icon: History, words: 'history backup restore older recover', run: act.openVersions },
        { name: 'Edit it with others', icon: Users, words: 'share join invite link multiplayer together collaborate', run: () => workspace.open('share') },
        { name: 'Import or export heights', icon: Mountain, words: 'height map heightmap png raw terrain', run: () => workspace.open('map') },
        { name: 'Map settings', key: 'Shift M', icon: MapIcon, words: 'name size', run: () => workspace.open('map') },
        { name: act.hasFiles.value ? 'Change Rust’s folder' : 'Open Rust’s folder', icon: FolderCog, words: 'bundles models game files', run: act.openFiles },
        ...(desktopApp() ? [{ name: 'Test in game', icon: Gamepad2, words: 'play rust server try live local', run: () => workspace.open('test') }] : []),
        { name: 'Use it on your server', icon: Server, words: 'custom map upload levelurl', href: '/owners/custom-maps' },
        ...(HAS_NEXT_CARBON && map.old.size ? [{ name: 'Convert to Carbon', icon: ArrowRightLeft, words: 'rustedit rustscape migrate move import puzzles', run: act.check }] : []),
        { name: 'Settings', key: ',', icon: SlidersHorizontal, starts: true, words: 'graphics sound options quality fps', run: () => workspace.open('graphics') },
      ] },
      { id: 'Edit', name: 'Edit', items: [
        { name: map.undoName.value ? `Undo ${map.undoName.value.toLowerCase()}` : 'Undo', key: 'Ctrl Z', icon: Undo2, isOff: !map.undoName.value, run: () => map.undo() },
        { name: map.redoName.value ? `Redo ${map.redoName.value.toLowerCase()}` : 'Redo', key: 'Ctrl Y', icon: Redo2, isOff: !map.redoName.value, run: () => map.redo() },
        { name: 'Cut', key: 'Ctrl X', icon: Scissors, isOff: !has, starts: true, run: () => (editor.copy(), editor.remove()) },
        { name: 'Copy', key: 'Ctrl C', icon: Copy, isOff: !has, run: () => editor.copy() },
        { name: 'Paste', key: 'Ctrl V', icon: ClipboardPaste, isOff: !editor.canPaste.value, run: () => ((tool.value = 'select'), editor.paste()) },
        { name: 'Select all', key: 'Ctrl A', icon: SquareDashed, starts: true, run: () => editor.selectAll() },
        { name: 'Select the others', key: 'Ctrl I', icon: ReplaceAll, words: 'invert instead', run: () => editor.invertSelection() },
        { name: 'Show everything', key: 'Alt Shift H', icon: Eye, isOff: !editor.hidden.value.size, run: () => editor.show(editor.hidden.value) },
        { name: 'Unlock everything', key: 'Alt Shift L', icon: LockOpen, isOff: !editor.locked.value.size, run: () => editor.unlock(editor.locked.value) },
        { name: 'Find a prefab to place', key: 'Shift P', icon: PackageSearch, isOff: !editor.prefabs.isKnown.value, starts: true, run: () => act.findPrefab() },
      ] },
      { id: 'Selected', name: `Selected: ${what}`, items: [
        { name: 'Look at it', key: 'F', icon: Crosshair, isOff: !has, words: 'selection focus go to', run: () => editor.focusSelection() },
        { name: 'Duplicate', key: 'Ctrl D', icon: CopyPlus, isOff: !has, run: () => editor.duplicate() },
        { name: 'Drop to the ground', key: 'End', icon: ArrowDownToLine, isOff: !has, run: () => editor.drop() },
        { name: 'Replace', icon: Replace, isOff: !has || !editor.prefabs.isKnown.value, words: 'with another prefab swap', run: () => act.findPrefab('replace') },
        { name: 'Break apart', key: 'Ctrl B', icon: Unlink, isOff: !has || !editor.client.value, run: act.breakApart },
        { name: 'Delete', key: 'Del', icon: Trash2, isOff: !has, run: () => editor.remove() },
        { name: 'Select all like it', key: 'Shift A', icon: Boxes, isOff: !has, starts: true, run: () => editor.selectSame() },
        { name: 'Group', key: 'Ctrl G', icon: Group, isOff: selected.value.length < 2, run: () => editor.group() },
        { name: 'Ungroup', key: 'Ctrl Shift G', icon: Ungroup, isOff: !selected.value.some((x) => x.group !== undefined), run: () => editor.ungroup() },
        { name: 'Hide', key: 'Alt H', icon: EyeOff, isOff: !has, starts: true, run: () => editor.hide() },
        { name: 'Hide everything else', key: 'Alt I', icon: ScanEye, isOff: !has, run: () => editor.showOnly() },
        { name: 'Lock', key: 'Alt L', icon: Lock, isOff: !has, run: () => editor.lock() },
      ] },
      { id: 'Windows', name: 'Panels', items: [
        // The others are in the first column.
        ...PANELS.slice(0, PANELS.findIndex((x) => x.id === 'map')).map((x) => ({ name: x.name, key: x.id === 'tool' ? 'U or K' : x.key, isOn: workspace.isSeen(x.id), words: 'panel window', run: () => workspace.toggle(x.id) })),
        { name: 'Hide panels', key: 'Tab', starts: true, icon: PanelsTopLeft, words: 'only the map toggle ui show windows focus mode', run: () => (workspace.isHidden.value = !workspace.isHidden.value) },
        { name: 'Fit the map between the panels', isOn: workspace.isFitted.value, words: 'viewport render only visible area performance dock transparent blur behind below', run: () => (workspace.isFitted.value = !workspace.isFitted.value) },
        { name: 'Swap left and right', icon: ArrowLeftRight, words: 'layout sides panels', run: () => workspace.swap() },
        { name: 'Put all panels back', icon: RotateCcw, words: 'reset layout default windows', run: () => workspace.reset() },
        { name: 'Whole map from above', key: 'Home', starts: true, icon: MapPinned, words: 'zoom out overview top', run: act.seeAll },
        { name: 'Map', key: 'M', icon: MapIcon, words: 'world map whole overview 2d image go to', run: act.openMap },
        { name: 'Walk around', key: 'G', isOff: act.isWalking.value, icon: Footprints, words: 'on foot first person player', run: act.walk },
        { name: act.isFull.value ? 'Leave fullscreen' : 'Fullscreen', key: 'F11', icon: Maximize, run: act.toggleFull },
      ] },
      { id: 'Help', name: 'Help', items: [
        { name: 'Search everything', key: 'Ctrl K', icon: Search, run: act.search },
        { name: 'Tutorial', icon: GraduationCap, words: 'learn first steps start', run: () => guide.start('first') },
        ...(guide.kept.lesson && !guide.lesson.value ? [{ name: 'Go on where you left it', icon: Play, words: 'tutorial lesson resume', run: () => guide.resume() }] : []),
        ...(lessonFor(tool.value) ? [{ name: `Show me: ${TOOLS.find((x) => x.id === tool.value)!.name.toLowerCase()}`, icon: Play, run: () => guide.start(lessonFor(tool.value)!.id) }] : []),
        { name: 'Tips while you work', isOn: guide.tips.kept.isOn, run: () => guide.tips.toggle() },
        { name: 'Keys and shortcuts', key: '?', icon: Keyboard, words: 'keyboard hotkeys', run: () => workspace.open('keys') },
        ...(canDownload() ? [{ name: 'Get Carbon Suite for Windows', icon: Download, starts: true, href: DOWNLOAD }] : []),
        { name: 'Guides on carbonmod.gg', icon: BookOpen, starts: !canDownload(), words: 'documentation docs site', href: '/owners/' },
      ] },
    ]
  })

  /** With what other parts of the editor added. What is about the view has no column of its own, as View has a button. */
  const menus = computed(() => groups.value.map((group): MenuGroup => {
    const added = group.id === 'Windows' ? [...editor.commands.of('View'), ...editor.commands.of('Windows')] : editor.commands.of(group.id)
    return { ...group, items: [...group.items, ...added.map((x, i): MenuItem => ({ name: x.name, key: x.key, isOff: x.isOff?.(), isOn: x.isOn?.(), starts: !i, icon: x.icon, href: x.href, run: x.run }))] }
  }))

  /** What View has at the top right, for the search. */
  const views = computed<MenuItem[]>(() => [
    ...VIEWS.map((x) => ({ name: x.name, key: x.key, icon: Eye, isOn: editor.view[x.id], run: () => (editor.view[x.id] = !editor.view[x.id]) })),
    { name: 'Dark tunnels and rooms', key: 'Shift D', icon: Eye, isOn: editor.graphics.environmentVolumes, run: act.toggleDark },
    { name: 'Keep this view', key: `Ctrl Shift ${act.free.value}`, icon: Eye, run: () => act.keepView(act.free.value) },
    ...Object.keys(act.kept.value).map((x) => ({ name: `Go to view ${x}`, key: `Shift ${x}`, icon: Eye, run: () => act.goToView(Number(x)) })),
  ])

  /** Everything in the menu, and what isn't in it. */
  const searchable = computed<Command[]>(() => {
    const isPanel = new Set(PANELS.map((x) => x.name))
    const commandOf = (kind: string, x: MenuItem): Command => ({ id: `menu ${kind} ${x.name.replace(/^(Undo|Redo) .*/, '$1')}`, name: kind === 'Panels' && isPanel.has(x.name) ? `${x.name} panel` : x.name, kind, key: x.key, isOff: () => !!x.isOff, isOn: x.isOn === undefined ? undefined : () => !!x.isOn, icon: x.icon, words: x.words, href: x.href, run: x.run })
    return [
      ...groups.value.flatMap(({ id, name, items }) => items.map((x) => commandOf(id === 'Selected' ? 'Selected' : name, x))),
      ...views.value.map((x) => commandOf('View', x)),
      ...editor.commands.all.value,
    ]
  })

  return { menus, searchable }
}
