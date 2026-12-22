import apiJson from '../../../../../data/api.json'
import meta from '../../../../../data/meta.json'
import { groupOf } from './groups'
import { signatureWords, typeKey } from './syntax'
import type { AnchoredMember, ApiType, Member, MemberLink, TypeDetails } from './types'
import { usageOf } from './usage'

// Runs in Node, for the pages and the data loaders. Never import this from a component.

export const api = apiJson as unknown as ApiType[]

export const repository = `https://github.com/CarbonCommunity/Carbon/blob/${meta.commit}/`

export const fullName = (type: ApiType) => (type.namespace ? `${type.namespace}.${type.name}` : type.name)

const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const byKey = new Map<string, ApiType[]>()
const byName = new Map<string, ApiType[]>()
for (const type of api) {
  push(byKey, typeKey(fullName(type)), type)
  push(byName, typeKey(type.name), type)
}
// "CarbonModule" is enough to mean "CarbonModule<C, D>" when there is no plain one.
for (const map of [byKey, byName]) {
  for (const [key, types] of [...map]) {
    const plain = key.replace(/`\d/g, '')
    if (!map.has(plain)) map.set(plain, types)
  }
}

/** Names that mean Rust's, Unity's or .NET's own type when no Carbon type is in scope. */
const GAME_NAMES = new Set(['Canvas', 'Connection', 'File', 'Harmony', 'Item', 'Random', 'Time'])

/** The type a name in a signature means, looked up the way C# does: from the inside out. */
export function resolve(name: string, from: ApiType): ApiType | undefined {
  const key = typeKey(name)
  const scope = typeKey(fullName(from)).split('.')
  for (let depth = scope.length; depth >= 0; depth--) {
    const found = byKey.get([...scope.slice(0, depth), key].join('.'))
    if (found) return found[0]
  }

  if (GAME_NAMES.has(name)) return undefined
  const candidates = byName.get(key) ?? []
  return candidates.length === 1 ? candidates[0] : candidates.find((x) => x.assembly === from.assembly)
}

const anchors = new Map<string, AnchoredMember[]>()

/** The palette links to the lowercase name, so the first member with a name gets exactly that. */
export function membersOf(type: ApiType): AnchoredMember[] {
  const known = anchors.get(type.slug)
  if (known) return known

  // The page itself already has the id "content".
  const used = new Map([['content', 1]])
  const members = (type.members ?? []).map((member) => {
    const id = member.kind === 'constructor' ? 'constructor' : member.name.toLowerCase().replace(/\s+/g, '-')
    const count = (used.get(id) ?? 0) + 1
    used.set(id, count)
    const { file, ...rest } = member
    return { ...rest, ...(file && file !== type.file && { file }), id: count > 1 ? `${id}-${count}` : id }
  })
  anchors.set(type.slug, members)
  return members
}

const link = (type: ApiType): MemberLink => ({ text: type.name, link: `/api/${type.slug}` })

/** The links for every type named in these texts. */
export function linksIn(texts: string[], from: ApiType) {
  const links: Record<string, string> = {}
  for (const name of new Set(texts.flatMap(signatureWords))) {
    const type = resolve(name, from)
    if (type && type !== from) links[name] = type.slug
  }
  return links
}

const parents = new Map<ApiType, ApiType>()
const derived = new Map<string, ApiType[]>()
for (const type of api) {
  for (const base of type.bases ?? []) {
    const found = resolve(base, type)
    if (!found || found === type) continue
    push(derived, found.slug, type)
    if (found.kind !== 'interface' && !parents.has(type)) parents.set(type, found)
  }
}

/** What a member gives back: the type before its name. */
const resultOf = (member: Member) => {
  if (!['property', 'field', 'method'].includes(member.kind)) return undefined
  const head = member.signature.split(/[({]/)[0].trim().replace(/<[^<>]*>$/, '').split(' ')
  return head.at(-2)
}

const sources = new Map<string, MemberLink[]>()
for (const type of api) {
  const seen = new Set<string>()
  for (const member of membersOf(type)) {
    const result = resultOf(member)
    const found = result && resolve(result, type)
    if (!found || found === type || seen.has(member.name)) continue
    seen.add(member.name)
    push(sources, found.slug, { text: `${type.name}.${member.name}`, link: `/api/${type.slug}#${member.id}` })
  }
}

function ancestors(type: ApiType) {
  const found: ApiType[] = []
  for (let current = parents.get(type); current && !found.includes(current); current = parents.get(current)) found.push(current)
  return found
}

function inheritedBy(type: ApiType) {
  const seen = new Set(membersOf(type).map((x) => x.name))
  return ancestors(type)
    .map((ancestor) => ({
      name: ancestor.name,
      slug: ancestor.slug,
      members: membersOf(ancestor)
        .filter((x) => x.kind !== 'constructor' && x.kind !== 'operator' && !seen.has(x.name) && seen.add(x.name))
        .map((x) => ({ text: x.name, link: `/api/${ancestor.slug}#${x.id}` })),
    }))
    .filter((x) => x.members.length > 0)
}

const EDITION_GAPS: Record<string, TypeDetails['missingFrom']> = { 'Carbon.Oxide': 'vanilla', 'Carbon.Modules': 'minimal' }

export function detailsOf(type: ApiType): TypeDetails {
  const members = membersOf(type)
  const usage = usageOf(type)
  return {
    name: type.name,
    slug: type.slug,
    namespace: type.namespace,
    kind: type.kind,
    declaration: type.declaration,
    summary: type.summary,
    remarks: type.remarks,
    example: type.example,
    obsolete: type.obsolete,
    group: groupOf(type),
    missingFrom: EDITION_GAPS[type.assembly],
    usage,
    members,
    inherited: inheritedBy(type),
    sources: (sources.get(type.slug) ?? []).slice(0, 8),
    derived: (derived.get(type.slug) ?? []).map(link),
    nested: api.filter((x) => x.namespace === type.namespace && x.name.startsWith(`${type.name}.`) && !x.name.slice(type.name.length + 1).replace(/<.*>/, '').includes('.')).map(link),
    links: linksIn([type.declaration, ...members.map((x) => x.signature), ...[type, ...members].flatMap((x) => (x.summary ?? '').match(/`[^`]+`/g) ?? [])], type),
    repository,
    file: type.file,
    line: type.line,
  }
}
