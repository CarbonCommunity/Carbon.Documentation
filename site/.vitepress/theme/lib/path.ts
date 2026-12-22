const clean = (path: string) => path.replace(/(index)?\.html$/, '').replace(/index$/, '').replace(/(.)\/$/, '$1')

export const isCurrent = (path: string, link: string) => clean(path) === clean(link)

/** Whether `path` is `link` or a page under it. */
export const isUnder = (path: string, link: string) => clean(path) === clean(link) || clean(path).startsWith(clean(link) + '/')
