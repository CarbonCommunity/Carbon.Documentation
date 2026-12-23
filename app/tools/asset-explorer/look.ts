import { reactive, ref } from 'vue'
import type { Look } from './snippets'

interface PictureLook extends Look {
  /** Null until someone picks one: sprites and textures start out on different ones. */
  back: Back | null
  /** For textures. Many keep something other than transparency in there. */
  isTransparent: boolean
}

export const BACKS = ['checks', 'dark', 'light'] as const
export type Back = (typeof BACKS)[number]

/** How pictures are shown. It stays the same from one to the next. */
export const look = reactive<PictureLook>({ color: [1, 1, 1, 1], isSliced: false, back: null, isTransparent: false })

/** The kind of code someone copies, by its name. */
export const codeTab = ref('')
