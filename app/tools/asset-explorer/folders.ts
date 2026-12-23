export interface Folder {
  /** With a slash at the end. */
  path: string
  /** Folders with nothing but one folder in them are one line: "content/ui". */
  name: string
  count: number
  folders: Folder[]
}

interface Node {
  count: number
  own: number
  folders: Map<string, Node>
}

/** The folders a list of paths is in. */
export function foldersOf(paths: string[]): Folder[] {
  const root: Node = { count: 0, own: 0, folders: new Map() }
  for (const path of paths) {
    const parts = path.split('/')
    let node = root
    for (let i = 0; i < parts.length - 1; i++) {
      let next = node.folders.get(parts[i])
      if (!next) {
        next = { count: 0, own: 0, folders: new Map() }
        node.folders.set(parts[i], next)
      }
      next.count++
      node = next
    }
    node.own++
  }
  return listOf(root, '')
}

function listOf(node: Node, prefix: string): Folder[] {
  return [...node.folders]
    .map(([part, child]) => {
      let name = part
      while (child.own === 0 && child.folders.size === 1) {
        const [[next, only]] = child.folders
        name += `/${next}`
        child = only
      }
      const path = `${prefix}${name}/`
      return { path, name, count: child.count, folders: listOf(child, path) }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
}
