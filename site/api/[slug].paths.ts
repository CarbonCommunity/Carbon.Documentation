import { api, detailsOf, repository } from '../.vitepress/theme/reference/api/read'

// The whole page comes from here, so each one can have its own title and description.
export default {
  paths: () =>
    api.map((type) => {
      const params = detailsOf(type)
      const description = type.summary?.split('\n')[0] ?? `Members of ${type.name}, a ${type.kind} in ${type.namespace || 'the global namespace'} of Carbon.`
      return {
        params,
        content: `---
title: ${JSON.stringify(type.name)}
description: ${JSON.stringify(description)}
layout: wide
search: false
source: ${repository}${type.file}#L${type.line}
---

<script setup>
import ApiType from '@/reference/api/ApiType.vue'
</script>

<ApiType />
`,
      }
    }),
}
