import { type Component, computed, shallowReactive } from 'vue'

/**
 * Something the editor can do. One line adds it everywhere: to the search (Ctrl K), to a menu, to the list of keys, and its key works.
 *
 *     editor.commands.add({ id: 'mirror', name: 'Mirror', kind: 'Edit', menu: 'Edit', key: 'Shift M', run: () => mirror() })
 *
 * `add` gives back what takes it away again, for parts of the editor that come and go.
 */
export interface Command {
  id: string
  name: string
  /** What it belongs to, shown small next to it. */
  kind: string
  /** The column of the menu it goes into: File, Edit, Selected, Windows (the panels, and View with them) or Help. Without one only the search and its key know it. */
  menu?: string
  /** As people read it: "Shift M", "Ctrl Alt 3", "F8", "[". Keys the editor has already are still free with another of Ctrl, Shift and Alt. */
  key?: string
  /** What else people may call it. */
  words?: string
  /** A sentence about it, for the list of keys and the search. */
  about?: string
  icon?: Component
  isOff?: () => boolean
  /** For what is on or off. */
  isOn?: () => boolean
  /** Holding the key down does it again and again. */
  repeats?: boolean
  href?: string
  run?: () => void
}

/** Whether an event is this key, with exactly these of Ctrl, Shift and Alt. */
export function isKey(event: KeyboardEvent, key: string) {
  const parts = key.split(' ')
  const last = parts.pop()!
  if (parts.includes('Ctrl') !== (event.ctrlKey || event.metaKey) || parts.includes('Alt') !== event.altKey) return false
  const isLetter = /^[A-Z]$/.test(last)
  // Signs such as ? already need Shift on some keyboards.
  if ((isLetter || last.length > 1 || /\d/.test(last)) && parts.includes('Shift') !== event.shiftKey) return false
  if (isLetter) return event.code === `Key${last}`
  if (/^\d$/.test(last)) return event.code === `Digit${last}`
  return event.key === last || (last === 'Del' && event.key === 'Delete') || (last === 'Space' && event.code === 'Space')
}

export class Commands {
  private readonly own = shallowReactive(new Map<string, Command>())
  readonly all = computed(() => [...this.own.values()])

  add(...commands: Command[]) {
    for (const x of commands) this.own.set(x.id, x)
    return () => {
      for (const x of commands) if (this.own.get(x.id) === x) this.own.delete(x.id)
    }
  }

  of(menu: string) {
    return this.all.value.filter((x) => x.menu === menu)
  }

  /** Runs what this key belongs to. False when it belongs to nothing here. */
  press(event: KeyboardEvent) {
    for (const x of this.own.values()) {
      if (!x.key || !x.run || !isKey(event, x.key)) continue
      if (!x.isOff?.() && (!event.repeat || x.repeats)) x.run()
      return true
    }
    return false
  }
}
