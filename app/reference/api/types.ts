export interface Member {
  kind: 'constructor' | 'property' | 'field' | 'method' | 'event' | 'value' | 'operator' | 'delegate'
  name: string
  signature: string
  summary?: string
  remarks?: string
  returns?: string
  example?: string
  params?: { name: string; summary: string }[]
  obsolete?: string
  file?: string
  line?: number
}

export type TypeKind = 'class' | 'struct' | 'interface' | 'enum' | 'record' | 'attribute'

/** One entry of data/api.json. */
export interface ApiType {
  slug: string
  /** With the types it is nested in: "CUI.Handler". */
  name: string
  namespace: string
  assembly: string
  kind: TypeKind
  declaration: string
  bases?: string[]
  summary?: string
  remarks?: string
  example?: string
  obsolete?: string
  file: string
  line: number
  members?: Member[]
}

/** A member with the id it has on its page. */
export interface AnchoredMember extends Member {
  id: string
}

export interface MemberLink {
  text: string
  link: string
}

/** Everything the page of one type needs. */
export interface TypeDetails {
  name: string
  slug: string
  namespace: string
  kind: TypeKind
  declaration: string
  summary?: string
  remarks?: string
  example?: string
  obsolete?: string
  group: string
  /** Edition the type is missing from. */
  missingFrom?: 'vanilla' | 'minimal'
  usage?: { code?: string; guide?: MemberLink }
  members: AnchoredMember[]
  inherited: { name: string; slug: string; members: MemberLink[] }[]
  /** Members of other types that hand you one of these. */
  sources: MemberLink[]
  derived: MemberLink[]
  nested: MemberLink[]
  /** Type names on this page that have a page of their own. */
  links: Record<string, string>
  repository: string
  file: string
  line: number
}
