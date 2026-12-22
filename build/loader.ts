/** Marks what a *.data.ts file exports. `load` runs while the site is built, and only its result reaches the browser. */
export const defineLoader = <T>(loader: { load: () => T | Promise<T> }) => loader
