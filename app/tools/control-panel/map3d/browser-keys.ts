/** Chromium lets a page that fills the screen have keys of the browser, like Ctrl+W: that is walking while crouched. */
const { keyboard } = (import.meta.client ? navigator : {}) as { keyboard?: { lock?(keys: string[]): Promise<void>; unlock?(): void } }

/** Call when the page went into fullscreen. */
export const takeKeys = (keys: string[]) => void keyboard?.lock?.(keys).catch(() => {})
export const giveKeysBack = () => keyboard?.unlock?.()
