export interface Frontmatter {
  title?: string
  titleTemplate?: string
  description?: string
  /**
   * doc:  sidebar, text and outline. The default.
   * wide: sidebar and a wide column, for reference lists.
   * page: one centered column without a sidebar.
   * landing: the whole width, the page lays itself out.
   * app:  a tool that fills the window.
   * home and missing are only used once.
   */
  layout?: 'doc' | 'wide' | 'page' | 'landing' | 'app' | 'home' | 'missing'
  /** false keeps the page out of the search */
  search?: boolean
  /** Where "Change this page" leads, for pages made from Carbon's source */
  source?: string
  [key: string]: any
}

export interface PageData {
  title: string
  description: string
  frontmatter: Frontmatter
  /** Path in site/ */
  file: string
  /** What the page is about, for pages that are made from data */
  params?: unknown
}
