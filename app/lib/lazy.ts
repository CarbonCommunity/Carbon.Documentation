import { defineAsyncComponent, type AsyncComponentLoader } from 'vue'

/**
 * A component whose code loads when it is first shown. Everything here sits inside the <Suspense> of Nuxt,
 * which would mount such a component early and out of the page. Dialogs can't open there.
 */
export const lazy = (loader: AsyncComponentLoader) => defineAsyncComponent({ loader, suspensible: false })
