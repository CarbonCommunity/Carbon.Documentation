import { existsSync, readFileSync } from 'node:fs'
import { allDetails } from '../.vitepress/theme/reference/modules/read'

/** Written by hand, one file for a module. A module without one still gets its page. */
function guideFor(slug: string) {
  const file = new URL(`./guides/${slug}.md`, import.meta.url)
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

// The whole page comes from here, so each one can have its own title and description.
export default {
  paths: () =>
    allDetails().map((module) => ({
      params: module,
      content: `---
title: ${JSON.stringify(`${module.title} module`)}
description: ${JSON.stringify(module.summary?.split('\n')[0] ?? `What the ${module.title} module does, how to turn it on, and its settings, permissions and commands.`)}
---

<script setup>
import ModulePage from '@/reference/modules/ModulePage.vue'
</script>

<ModulePage>

${guideFor(module.slug)}

</ModulePage>
`,
    })),
}
