import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/jetbrains-mono'
import '@/styles/tokens.css'
import '@/styles/base.css'
import '@/styles/prose.css'
import '@/styles/code.css'
import '@/styles/depth.css'
import '@/styles/tailwind.css'
import './page.css'
import { createApp } from 'vue'
import { needsPlainPicker, setPlainPicker } from '@/tools/rust-files/plain-picker'
import App from './App.vue'

// The site starts with the picker that can't be remembered, as browsers refuse Program Files in the other one. The app allows it.
for (const what of ['folder', 'map'] as const) if (needsPlainPicker(what) === null) setPlainPicker(what, false)

createApp(App).mount('#app')
