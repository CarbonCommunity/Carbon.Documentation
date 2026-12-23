import { computed, inject, ref } from 'vue'
import { editorKey } from '../editor'
import type { LogicItem, LootProfile, ObjectOptions, Shop } from '../model/logic'

type Profile = LootProfile | Shop

/** The loot or the shops of a map: one of them is open, and every change to it can be undone. Objects know them by name. */
export function useProfiles<T extends Profile>(kind: T['kind'], make: () => Omit<T, 'key' | 'kind' | 'name'>, firstName: string) {
  const editor = inject(editorKey)!
  const field = kind === 'loot' ? 'loot' : 'shop'
  const key = ref<number | null>(null)
  const items = computed<LogicItem[]>(() => {
    void editor.document.value?.revision.value
    return [...(editor.document.value?.logic.values() ?? [])]
  })
  const all = computed(() => items.value.filter((x) => x.kind === kind) as unknown as T[])
  const open = computed(() => all.value.find((x) => x.key === key.value) ?? all.value[0] ?? null)
  const users = (name: string) => items.value.filter((x): x is ObjectOptions => x.kind === 'options' && x[field] === name)

  function freeName(wanted: string, own?: number) {
    let name = wanted
    for (let i = 2; all.value.some((x) => x.name === name && x.key !== own); i++) name = `${wanted} ${i}`
    return name
  }

  function add(from?: T) {
    const document = editor.document.value!
    const item = { ...(from ? plain(from) : make()), key: document.nextKey(), kind, name: freeName(from?.name ?? firstName) } as T
    document.edit('Add', () => document.change('logic', [item]))
    key.value = item.key
  }

  function change(name: string, by: Partial<T>, series = '') {
    const document = editor.document.value!
    document.edit(name, () => document.change('logic', [{ ...open.value!, ...by }]), series && `${series}-${open.value!.key}`)
  }

  function rename(wanted: string) {
    const document = editor.document.value!
    const profile = open.value!
    const name = freeName(wanted.trim() || profile.name, profile.key)
    document.edit('Rename', () => document.change('logic', [{ ...profile, name }, ...users(profile.name).map((x) => ({ ...x, [field]: name }))]))
  }

  function remove() {
    const document = editor.document.value!
    const profile = open.value!
    document.edit('Delete', () => document.change('logic', users(profile.name).map((x) => ({ ...x, [field]: undefined })), [profile.key]))
  }

  /** The objects that have it. */
  const wearers = computed(() => (open.value ? users(open.value.name).map((x) => x.object) : []))
  const show = () => {
    editor.tool.value = 'select'
    editor.select(wearers.value)
    editor.focusSelection()
  }

  return { all, open, key, add, change, rename, remove, wearers, show }
}

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
