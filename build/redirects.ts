import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

const rustlas = 'https://rustlas.com/public'

/** Old address: new address. `{id}` is filled from ?id= on the old address, or dropped with everything after it. */
export const redirects: Record<string, string> = {
  // Rust data lives on Rustlas now.
  '/references/items/': `${rustlas}/items`,
  '/references/items/details': `${rustlas}/items/{id}`,
  '/references/blueprints/': `${rustlas}/items`,
  '/references/blueprints/details': `${rustlas}/items/{id}?t=crafting`,
  '/references/entities/': `${rustlas}/entities`,
  '/references/entities/details': `${rustlas}/entities/{id}`,
  '/references/prefabs/': `${rustlas}/entities`,
  '/references/prefabs/details': `${rustlas}/entities/{id}`,
  '/references/loot/': `${rustlas}/items`,
  '/references/rust-convars/': `${rustlas}/commands`,
  '/references/rust-commands/': `${rustlas}/commands`,

  // Carbon's own references.
  '/references/convars/': '/references/commands/',

  // Server owners.
  '/news/legend': '/news/',
  '/owners/getting-started': '/owners/',
  '/owners/installing-carbon': '/owners/install',
  '/owners/configuring-carbon': '/owners/config',
  '/owners/auto-updates': '/owners/updates',
  '/owners/oxide-porting': '/owners/from-oxide',
  '/owners/carbon-3': '/carbon-3',
  '/owners/linux-gsm': '/owners/hosting',
  '/owners/features/minimal': '/owners/editions',
  '/owners/features/carbonauto': '/owners/gameplay',
  '/owners/features/webcontrolpanel': '/owners/web-panel',
  '/owners/features/carbon-rsm': '/owners/hosting',
  '/owners/features/profiler': '/owners/performance',
  '/owners/features/vault': '/owners/vault',
  '/owners/modules/what-are-modules': '/modules/',
  '/owners/modules/admin-module': '/modules/admin',
  '/owners/modules/color-picker-module': '/modules/color-picker',
  '/owners/modules/date-picker-module': '/modules/date-picker',
  '/owners/modules/file-picker-module': '/modules/file',
  '/owners/modules/image-db-module': '/modules/image-database',
  '/owners/modules/modal-module': '/modules/modal',
  '/owners/modules/optional-modules/autowipe-module': '/modules/auto-wipe',
  '/owners/modules/optional-modules/gather-manager-module': '/modules/gather-manager',
  '/owners/modules/optional-modules/selective-eac-module': '/modules/selective-eac',
  '/owners/modules/optional-modules/stack-manager-module': '/modules/stack-manager',
  '/owners/modules/optional-modules/vanish-module': '/modules/vanish',
  '/owners/modules/optional-modules/whitelist-module': '/modules/whitelist',
  '/how-to-ask': '/help',
  '/how-to-read': '/help',

  // Developers.
  '/devs/local-server-hosting': '/devs/setup',
  '/devs/creating-your-project': '/devs/setup',
  '/devs/creating-your-first-plugin': '/devs/first-plugin',
  '/devs/plugin-basics': '/devs/plugin-anatomy',
  '/devs/creating-hooks': '/devs/internals/writing-hooks',
  '/devs/cookbook': '/devs/recipes',
  '/devs/features/async-shutdown': '/devs/shutdown',
  '/devs/features/bridge': '/devs/bridge',
  '/devs/features/client-entities': '/devs/client-entities',
  '/devs/features/commands': '/devs/commands',
  '/devs/features/conditionals': '/devs/compiler',
  '/devs/features/custom-vitals-manager': '/devs/vitals',
  '/devs/features/extensions': '/devs/extensions',
  '/devs/features/lightweight-ui': '/devs/lui',
  '/devs/features/modifiers': '/devs/modifiers',
  '/devs/features/mono-profiler': '/devs/profiling',
  '/devs/features/permissions': '/devs/permissions',
  '/devs/features/timers': '/devs/timers',
  '/devs/features/vault': '/devs/vault',
  '/devs/features/web-requests': '/devs/web-requests',
  '/devs/features/zip-script-packages': '/devs/zip-plugins',
  '/devs/modules/integrating-modules': '/devs/using-modules',
  '/devs/modules/color-picker-module': '/modules/color-picker',
  '/devs/modules/date-picker-module': '/modules/date-picker',
  '/devs/modules/file-picker-module': '/modules/file',
  '/devs/modules/image-db-module': '/modules/image-database',
  '/devs/modules/modal-module': '/modules/modal',
  '/tutorials': '/devs/',
  '/tutorials/beginners-guide': '/devs/first-plugin',
  '/tutorials/beginners-guide/first-plugin': '/devs/first-plugin',
  '/tutorials/beginners-guide/hooks': '/devs/hooks',
  '/tutorials/beginners-guide/config-management': '/devs/config',
  '/tutorials/beginners-guide/localization': '/devs/localization',
}

function page(target: string) {
  const fallback = target.split('/{id}')[0]
  const script = target.includes('{id}')
    ? `var i=new URLSearchParams(location.search).get('id');location.replace(/^-?\\d+$/.test(i||'')?${JSON.stringify(target)}.replace('{id}',i):${JSON.stringify(fallback)})`
    : `location.replace(${JSON.stringify(target)}+${target.startsWith('/') ? 'location.hash' : "''"})`
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>This page moved</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${fallback.startsWith('/') ? 'https://carbonmod.gg' : ''}${fallback}">
<script>${script}</script>
<meta http-equiv="refresh" content="1; url=${fallback}">
<body style="background:#141312;color:#ece8e2;font:16px system-ui;padding:40px">This page moved to <a style="color:#ff5b38" href="${fallback}">${fallback}</a>.
</html>
`
}

/** GitHub Pages has no redirects, so every old address gets a small page that forwards. */
export async function writeRedirects(outDir: string) {
  for (const [from, to] of Object.entries(redirects)) {
    const files = from.endsWith('/') ? [`${from}index.html`] : [`${from}.html`]
    for (const file of files) {
      const path = join(outDir, file)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, page(to), { flag: 'wx' }) // Fails when a real page has this address.
    }
  }
}

export function devRedirects(): Plugin {
  return {
    name: 'carbon-redirects',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0]
        const target = redirects[path] ?? redirects[`${path}/`] ?? redirects[path.replace(/\/$/, '')]
        if (!target || !request.headers.accept?.includes('text/html')) return next()
        response.setHeader('Content-Type', 'text/html')
        response.end(page(target))
      })
    },
  }
}
