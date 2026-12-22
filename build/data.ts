import { resolve } from 'node:path'
import { runnerImport, type Plugin } from 'vite'

interface Loaded {
  code: string
  files: string[]
}

/** Runs the file and keeps the list of files it was made from. */
export async function runFile<T>(file: string) {
  const { module, dependencies } = await runnerImport<T>(file, { configFile: false, root: resolve(file, '..'), logLevel: 'error' })
  return { module, files: dependencies.map((x) => resolve(file, '..', x)) }
}

/** Replaces every *.data.ts file with the data it loads: `import { data } from './hooks.data'` */
export function dataLoaders(): Plugin {
  const loaded = new Map<string, Promise<Loaded>>()
  const sources = new Map<string, Set<string>>()

  async function run(file: string): Promise<Loaded> {
    const { module, files } = await runFile<{ default: { load: () => unknown } }>(file)
    const data = await module.default.load()
    return { code: `export const data = JSON.parse(${JSON.stringify(JSON.stringify(data))})`, files }
  }

  return {
    name: 'carbon:data',
    enforce: 'pre',
    async load(id) {
      const file = id.split('?')[0]!
      if (!file.endsWith('.data.ts')) return
      // The browser and the server get the same data, so it's read once.
      if (!loaded.has(file)) loaded.set(file, run(file))
      const { code, files } = await loaded.get(file)!
      sources.set(file, new Set([resolve(file), ...files]))
      for (const source of files) this.addWatchFile(source)
      return { code, map: null, moduleSideEffects: false }
    },
    handleHotUpdate({ file, server }) {
      // Files in data/ aren't here. When one of those changes, the dev server starts over.
      for (const id of loaded.keys()) {
        if (!sources.get(id)?.has(resolve(file))) continue
        loaded.delete(id)
        for (const module of server.moduleGraph.getModulesByFile(id) ?? []) server.moduleGraph.invalidateModule(module)
        server.ws.send({ type: 'full-reload' })
      }
    },
  }
}
