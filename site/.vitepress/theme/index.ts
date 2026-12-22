import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/jetbrains-mono'
import './styles/tokens.css'
import './styles/base.css'
import './styles/prose.css'
import './styles/code.css'
import './styles/depth.css'

import type { Theme } from 'vitepress'
import type { Component } from 'vue'
import Layout from './Layout.vue'

// Everything in content/ can be used in Markdown by its file name.
const content = import.meta.glob<{ default: Component }>('./content/*.vue', { eager: true })

export default {
  Layout,
  enhanceApp({ app }) {
    for (const [path, module] of Object.entries(content)) {
      app.component(path.slice('./content/'.length, -'.vue'.length), module.default)
    }
  },
} satisfies Theme
