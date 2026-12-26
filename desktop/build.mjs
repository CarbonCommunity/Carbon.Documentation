/** Builds the tools as pages of their own, and the app around it. Vite, Vue and Tailwind come from the site's node_modules. */
import { copyFileSync, cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { build, runnerImport } from 'vite'

// Loading the data below makes Vite think of all this as development, with Vue's slow checks in it.
process.env.NODE_ENV = 'production'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))

// Some of the site's data is put into the code while it is built. It looks for that from the root of the repository.
process.chdir(at('..'))
const { dataLoaders } = (await runnerImport(at('../build/data.ts'), { configFile: false, logLevel: 'error' })).module

await build({
  configFile: false,
  root: at('page'),
  resolve: { alias: { '@': at('../app') } },
  plugins: [dataLoaders(), vue(), tailwindcss()],
  // Nuxt sets these for the site.
  define: { 'import.meta.client': 'true', 'import.meta.server': 'false', 'import.meta.dev': 'false' },
  worker: { format: 'es' },
  build: { outDir: at('dist/page'), emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 4000 },
})

// The site has these beside its code: the examples of the Layout Designer, and the blurred pictures behind the pages.
for (const name of ['layout-designer', 'scenes']) cpSync(at(`../site/public/${name}`), at(`dist/page/${name}`), { recursive: true })

// A preload script has to be CommonJS while the page is sandboxed.
for (const [name, format, file] of [['main', 'es', 'main.js'], ['preload', 'cjs', 'preload.cjs'], ['swap', 'cjs', 'swap.cjs']]) {
  await build({
    configFile: false,
    root: at('.'),
    publicDir: false,
    build: {
      ssr: at(`src/${name}.ts`),
      outDir: at('dist'),
      emptyOutDir: false,
      target: 'esnext',
      rollupOptions: { external: ['electron', 'original-fs'], output: { format, entryFileNames: file } },
    },
  })
}

// It needs Rust's own files to build, see the README. Without it the app works, but can't test maps in the game.
const mod = at('server-mod/bin/Release/MapTest.dll')
if (existsSync(mod)) copyFileSync(mod, at('dist/MapTest.dll'))
else if (process.env.CI) throw new Error('The server mod isn’t built.')
else console.warn('No server mod: testing maps in the game won’t work.')

// Rust's items come along, so the pickers for loot and shops work even if the app never was online.
const response = await fetch('https://api.carbonmod.gg/meta/rust/items.json')
if (!response.ok) throw new Error(`Rust's items didn't load: ${response.status}`)
const items = (await response.json()).map(({ Id, ShortName, DisplayName, Hidden }) => ({ Id, ShortName, DisplayName, Hidden }))
mkdirSync(at('dist'), { recursive: true })
writeFileSync(at('dist/items.json'), JSON.stringify(items))
console.log(`${items.length} items`)
