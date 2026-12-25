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

export const SPEEDS = [0.1, 0.25, 0.5, 1, 2]

/** How animations and effects play, from one to the next as well. */
export const playback = reactive({ speed: 1, isLooping: true, isMuted: false })

/** What fonts write and how large, from one to the next. Without a text each font shows one of its own. */
export const writing = reactive({ text: '', size: 34 })

/** Whether skins are shown on what they are for, or as their icon. */
export const skinView = ref<'icon' | 'model'>('icon')

/** The kind of code someone copies, by its name. */
export const codeTab = ref('')
