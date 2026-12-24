// Writes app/tools/map-editor/spawn-places.json: where a server puts loot, guards, doors and the like in monuments and junk piles.
// Players' files don't have that, a server's do. Run it again when an update of Rust changes monuments:
//   node scripts/make-spawn-places.mjs <folder of a dedicated server>/Bundles
import { build } from 'esbuild'
import { mkdtemp, open, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const bundles = process.argv[2]
if (!bundles) {
  console.error('Which server? node scripts/make-spawn-places.mjs <folder of a dedicated server>/Bundles')
  process.exit(1)
}
const root = fileURLToPath(new URL('..', import.meta.url))
const folder = await mkdtemp(join(tmpdir(), 'spawn-places-'))
const library = join(folder, 'library.mjs')
await build({
  stdin: { contents: `export { UnityLibrary } from './app/tools/rust-files/unity/unity-library'\nexport { mat4FromTRS, mat4Identity, mat4Multiply } from './app/tools/rust-files/unity/scene-extract'`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile: library, logLevel: 'error',
  // Sound tables and the like, which nothing here reads.
  plugins: [{ name: 'files', setup(b) { b.onResolve({ filter: /\?/ }, ({ path }) => ({ path, namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default ""' })) } }],
})
const { UnityLibrary, mat4FromTRS, mat4Identity, mat4Multiply } = await import(pathToFileURL(library).href)

const paths = (await readdir(bundles, { recursive: true, withFileTypes: true })).filter((x) => x.isFile()).map((x) => join(x.parentPath, x.name).slice(bundles.length).replaceAll('\\', '/').replace(/^\/+/, ''))
const files = await Promise.all(paths.filter((x) => !/^maps|audio/.test(x)).map(async (name) => {
  const file = await open(join(bundles, name))
  const { size } = await file.stat()
  return { name, size, async read(offset, length) { const out = new Uint8Array(length); await file.read(out, 0, length, offset); return out } }
}))
const lib = await UnityLibrary.open(files)
const { db } = lib
const names = await lib.prefabNames()

/** What is in the game but not in a map of its own, or only there for an event. */
const SKIPPED = /GameModeSpawnGroup|NexusOnly/
const prefabs = []
const numbers = new Map()
const numberOf = (path) => {
  if (!numbers.has(path)) numbers.set(path, prefabs.push(path) - 1)
  return numbers.get(path)
}
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits

/** The rotation in a matrix, as a quaternion. */
function turnOf(m) {
  const long = [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]) || 1)
  const [a, b, c, d, e, f, g, h, i] = [m[0] / long[0], m[1] / long[0], m[2] / long[0], m[4] / long[1], m[5] / long[1], m[6] / long[1], m[8] / long[2], m[9] / long[2], m[10] / long[2]]
  const q = [Math.sqrt(Math.max(0, 1 + a - e - i)) / 2, Math.sqrt(Math.max(0, 1 - a + e - i)) / 2, Math.sqrt(Math.max(0, 1 - a - e + i)) / 2, Math.sqrt(Math.max(0, 1 + a + e + i)) / 2]
  return [Math.sign(f - h || 1) * q[0], Math.sign(g - c || 1) * q[1], Math.sign(b - d || 1) * q[2], q[3]]
}
const placeOf = (m) => [...[m[12], m[13], m[14]].map((v) => round(v, 2)), ...turnOf(m).map((v) => round(v, 3))]

async function placesIn(path) {
  const found = await lib.prefabRoot(path)
  if (!found) return []
  const groups = []
  const fixed = new Map()
  const walk = async (file, info, parent, depth, above) => {
    const transform = await file.read(info)
    const owner = await db.resolve(file, transform.m_GameObject)
    if (!owner) return
    const object = await owner.file.read(owner.info)
    if (depth && !object.m_IsActive) return
    const matrix = depth ? mat4Multiply(parent, mat4FromTRS(transform.m_LocalPosition, transform.m_LocalRotation, transform.m_LocalScale)) : mat4Identity()
    let inside = above
    let entity = null
    for (const { component } of object.m_Component) {
      const script = await db.resolve(owner.file, component)
      if (script?.info.classID !== 114) continue
      const name = await db.scriptName(script.file, script.info)
      if (SKIPPED.test(name)) return
      const data = await script.file.read(script.info)
      if (data.m_Enabled === 0) continue
      if (Array.isArray(data.prefabs) && 'maxPopulation' in data) {
        const kinds = data.prefabs.map((x) => [names.byGuid.get(x.prefab?.guid), x.weight]).filter(([kind, weight]) => kind && weight > 0)
        // Those that wait for something, such as a crate being opened.
        if (!kinds.length || !(data.maxPopulation > 0) || !data.wantsInitialSpawn) continue
        const group = { of: kinds.map(([kind, weight]) => [numberOf(kind), weight]), most: data.maxPopulation, at: [], stays: false }
        groups.push(group)
        inside = [...inside, group]
      } else if (data.entityPrefab?.guid && 'oneTimeSpawner' in data) {
        const kind = names.byGuid.get(data.entityPrefab.guid)
        if (kind) groups.push({ of: [[numberOf(kind), 1]], most: 1, at: [placeOf(matrix)] })
      } else if ('spawnPointType' in data) for (const group of inside) {
        group.at.push(placeOf(matrix))
        if (!data.dropToGround) group.stays = true
        if (data.radius > 0) group.around = Math.max(group.around ?? 0, round(data.radius, 1))
      }
      else if (depth && data.serializedPrefabID) entity = names.byHash.get(Number(data.serializedPrefabID))
    }
    if (entity) {
      const number = numberOf(entity)
      if (!fixed.has(number)) fixed.set(number, [])
      fixed.get(number).push(placeOf(matrix))
      return
    }
    for (const child of transform.m_Children ?? []) {
      const next = await db.resolve(file, child)
      if (next) await walk(next.file, next.info, matrix, depth + 1, inside)
    }
  }
  await walk(found.file, found.root, mat4Identity(), 0, [])
  return [...groups.filter((x) => x.at.length), ...[...fixed].map(([number, at]) => ({ of: [[number, 1]], most: at.length, at }))]
    .map(({ of, most, at, around, stays }) => ({ of: of.flat(), most: around ? Math.min(most, 20) : Math.min(most, at.length), at: at.flat(), around, falls: stays === undefined ? undefined : !stays || undefined }))
}

const places = {}
const wanted = (await lib.catalog()).paths.prefab.map((x) => x.toLowerCase()).filter((x) => /^assets\/bundled\/prefabs\/(?!fx\/)|\/(junkpile|divesite)[^/]*\/[^/]*$/.test(x)).sort()
for (const path of wanted) {
  const list = await placesIn(path)
  if (list.length) places[path] = list
}
const out = join(root, 'app/tools/map-editor/spawn-places.json')
const text = `{"prefabs":${JSON.stringify(prefabs)},\n"places":{\n${Object.entries(places).map(([path, list]) => `${JSON.stringify(path)}:${JSON.stringify(list)}`).join(',\n')}\n}}\n`
await writeFile(out, text)
await rm(folder, { recursive: true })
console.log(`${Object.keys(places).length} prefabs with ${Object.values(places).flat().reduce((sum, x) => sum + x.at.length / 7, 0)} places for ${prefabs.length} kinds of things, ${Math.round(text.length / 1024)} KB`)
process.exit(0)
