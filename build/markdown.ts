import { readdirSync } from 'node:fs'
import { componentPlugin } from '@mdit-vue/plugin-component'
import { frontmatterPlugin } from '@mdit-vue/plugin-frontmatter'
import { sfcPlugin } from '@mdit-vue/plugin-sfc'
import { titlePlugin } from '@mdit-vue/plugin-title'
import { transformerCompactLineOptions, transformerNotationDiff, transformerNotationHighlight } from '@shikijs/transformers'
import MarkdownIt from 'markdown-it'
import anchor from 'markdown-it-anchor'
import attrsPlugin from 'markdown-it-attrs'
import containerPlugin from 'markdown-it-container'
import { bundledLanguages, createHighlighter, type LanguageInput, type ShikiTransformer } from 'shiki'
import type { Frontmatter, PageData } from '../app/lib/page-data'
import { isPartial, siteDir } from './content'

const THEME = 'vesper'

interface Env {
  /** Path of the file in site/, so ids that have to be unique come out the same in every build */
  file: string
  frontmatter?: Frontmatter
  title?: string
  sfcBlocks?: { scripts: { content: string }[]; styles: { content: string }[] }
  /** Pages of this site it links to */
  links?: string[]
  groups?: number
}

type Rule = NonNullable<MarkdownIt['renderer']['rules'][string]>

// ---------- Headings ----------

/** Makes the id of a heading. Links from everywhere lead to these, so this must never change. */
export const slugify = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/g, '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase()

const permalink = anchor.permalink.linkInsideHeader({
  symbol: '&ZeroWidthSpace;',
  renderAttrs: (slug, state) => {
    const index = state.tokens.findIndex((token) => token.attrGet('id') === slug)
    return { 'aria-label': `Permalink to "${state.tokens[index + 1]!.content}"` }
  },
})

// ---------- Code ----------

/** "cs{3,5-7} [Shop.cs]" */
function readInfo(info: string) {
  const title = info.match(/\[(.*)\]/)?.[1]
  const lang = info.replace(/\[.*\]/, '').replace(/\{.*$/, '').trim().split(' ')[0]!.toLowerCase()
  return { lang, title }
}

const expand = (lines: string) =>
  lines.split(',').flatMap((part) => {
    const [from, to] = part.split('-').map(Number) as [number, number?]
    return to ? Array.from({ length: to - from + 1 }, (_, index) => from + index) : [from]
  })

/** Server commands and output. Has no grammar, only a name. */
const consoleLanguage = { name: 'console', scopeName: 'source.console', patterns: [], repository: {} } as unknown as LanguageInput

const PLAIN = new Set(['', 'txt', 'text', 'plain', 'plaintext', 'console'])

const clean: ShikiTransformer = {
  name: 'carbon',
  pre(node) {
    this.addClassToHast(node, 'vp-code')
    delete node.properties.style
    node.properties['v-pre'] = ''
  },
  // Keeps empty lines as high as the others.
  code(node) {
    for (const line of node.children) {
      if (line.type === 'element' && line.children.length === 0) line.children.push({ type: 'element', tagName: 'wbr', properties: {}, children: [] })
    }
  },
}

const shiki = await createHighlighter({ themes: [THEME], langs: [consoleLanguage] })

/** Rendering can't wait, so the languages of a page are loaded before. */
async function loadLanguages(source: string) {
  for (const [, info] of source.matchAll(/^[ \t>]*`{3,}([^\n`]*)$/gm)) {
    const { lang } = readInfo(info!.trim())
    if (PLAIN.has(lang) || shiki.getLoadedLanguages().includes(lang)) continue
    if (!(lang in bundledLanguages)) throw new Error(`There is no highlighting for "${lang}". Use console or text.`)
    await shiki.loadLanguage(lang as keyof typeof bundledLanguages)
  }
}

const fence: Rule = (tokens, index) => {
  const token = tokens[index]!
  const { lang } = readInfo(token.info)
  // The attributes plugin has already taken "{3,5-7}" out of the info and kept it as the name of an attribute.
  const marked = token.attrs?.find(([name]) => /^[\d,-]+$/.test(name))?.[0]
  const lines = marked ? expand(marked) : []
  const code = shiki.codeToHtml(token.content.trimEnd(), {
    lang: lang || 'txt',
    themes: { light: THEME, dark: THEME },
    defaultColor: false,
    transformers: [
      transformerNotationDiff({ matchAlgorithm: 'v3' }),
      transformerNotationHighlight({ matchAlgorithm: 'v3' }),
      transformerCompactLineOptions(lines.map((line) => ({ line, classes: ['highlighted'] }))),
      clean,
    ],
  })
  const active = token.meta?.isActive ? ' active' : ''
  return `<div class="language-${lang}${active}"><button title="Copy Code" class="copy"></button><span class="lang">${lang}</span>${code}</div>\n`
}

// ---------- ::: blocks ----------

// The types of these are written for another build of markdown-it.
type Plugin = (md: MarkdownIt, ...params: any[]) => void
const container = containerPlugin as unknown as Plugin
const attrs = attrsPlugin as unknown as Plugin

function addContainers(md: MarkdownIt) {
  const note = (name: string, fallback: string) =>
    md.use(container, name, {
      render: (tokens: { nesting: number; info: string }[], index: number, _options: unknown, env: Env) => {
        const isDetails = name === 'details'
        if (tokens[index]!.nesting !== 1) return isDetails ? '</details>\n' : '</div>\n'
        const title = md.renderInline(tokens[index]!.info.trim().slice(name.length).trim() || fallback, { file: env.file })
        return isDetails ? `<details class="details custom-block"><summary>${title}</summary>\n` : `<div class="${name} custom-block"><p class="custom-block-title">${title}</p>\n`
      },
    })

  note('tip', 'TIP')
  note('info', 'INFO')
  note('warning', 'WARNING')
  note('danger', 'DANGER')
  note('details', 'Details')

  md.use(container, 'code-group', {
    render: (tokens: ReturnType<MarkdownIt['parse']>, index: number, _options: unknown, env: Env) => {
      if (tokens[index]!.nesting !== 1) return '</div></div>\n'
      env.groups = (env.groups ?? 0) + 1
      const group = `${slugify(env.file)}-${env.groups}`
      let tabs = ''
      let count = 0
      for (let i = index + 1; tokens[i]!.type !== 'container_code-group_close'; i++) {
        const token = tokens[i]!
        if (token.type !== 'fence') continue
        const { title, lang } = readInfo(token.info)
        const text = md.utils.escapeHtml(title || lang || 'txt')
        const id = `tab-${group}-${++count}`
        tabs += `<input type="radio" name="group-${group}" id="${id}" ${count === 1 ? 'checked' : ''}><label data-title="${text}" for="${id}">${text}</label>`
        if (count === 1) token.meta = { ...token.meta, isActive: true }
      }
      return `<div class="vp-code-group"><div class="tabs">${tabs}</div><div class="blocks">\n`
    },
  })
}

// ---------- Tables ----------

/** Below this many rows, everything is seen at a glance. */
const SORTED_ROWS = 4

/** Puts a button into every heading of a longer table, see app/content/SortTable.vue. */
function addSorting(md: MarkdownIt) {
  md.core.ruler.push('sorting', ({ tokens }) => {
    for (const [start, token] of tokens.entries()) {
      if (token.type !== 'table_open') continue
      const end = tokens.findIndex((x, i) => i > start && x.type === 'table_close')
      const inside = tokens.slice(start, end)
      if (inside.filter((x) => x.type === 'tr_open').length <= SORTED_ROWS) continue
      token.meta = tokens[end]!.meta = { isSorted: true }
      for (const [i, x] of inside.entries()) {
        const text = inside[i + 1]
        // A heading that is a link stays one.
        if (x.type !== 'th_open' || !text?.content || text.children?.some((child) => child.type === 'link_open')) continue
        x.meta = inside[i + 2]!.meta = { isSorted: true }
      }
    }
  })
  const { rules } = md.renderer
  rules.table_open = (tokens, index) => (tokens[index]!.meta?.isSorted ? '<SortTable tabindex="0">\n' : '<table tabindex="0">\n')
  rules.table_close = (tokens, index) => (tokens[index]!.meta?.isSorted ? '</SortTable>\n' : '</table>\n')
  rules.th_open = (tokens, index, options, _env, self) => self.renderToken(tokens, index, options) + (tokens[index]!.meta?.isSorted ? '<button type="button" class="sort">' : '')
  rules.th_close = (tokens, index, options, _env, self) => (tokens[index]!.meta?.isSorted ? '</button>' : '') + self.renderToken(tokens, index, options)
}

// ---------- Links and pictures ----------

const isExternal = (url: string) => /^(?:[a-z]+:|\/\/)/i.test(url)

const linkOpen: Rule = (tokens, index, options, env: Env, self) => {
  const token = tokens[index]!
  const url = token.attrGet('href')
  if (url && token.attrIndex('target') < 0 && token.attrIndex('download') < 0) {
    if (isExternal(url)) {
      token.attrSet('target', '_blank')
      token.attrSet('rel', 'noreferrer')
    } else {
      token.attrSet('href', decodeURI(url))
      if (!url.startsWith('#')) (env.links ??= []).push(url)
    }
  }
  return self.renderToken(tokens, index, options)
}

function createMarkdown() {
  const md = new MarkdownIt({ html: true, linkify: true })
  md.linkify.set({ fuzzyLink: false })
  md.use(componentPlugin)
  addContainers(md)
  md.use(attrs)
  md.use(anchor, { slugify, permalink })
  md.use(frontmatterPlugin).use(sfcPlugin).use(titlePlugin)

  const { rules } = md.renderer
  const image = rules.image!
  rules.fence = fence
  rules.link_open = linkOpen
  addSorting(md)
  rules.image = (tokens, index, options, env, self) => {
    tokens[index]!.attrSet('loading', 'lazy')
    return image(tokens, index, options, env, self)
  }
  return md
}

const md = createMarkdown()

/** `file` is the path in site/. */
export async function renderMarkdown(source: string, file: string) {
  await loadLanguages(source)
  const env: Env = { file }
  const html = md.render(source, env)
  const { frontmatter = {}, title = '', links = [], sfcBlocks } = env
  const page: PageData = { title: frontmatter.title ?? title, description: frontmatter.description ?? '', frontmatter, file }
  return { html, page, links, scripts: sfcBlocks?.scripts ?? [], styles: sfcBlocks?.styles ?? [] }
}

/** Everything in app/content can be used in Markdown by its file name. A page only loads what it uses. */
const COMPONENTS = new Map(
  readdirSync(`${siteDir}/../app/content`)
    .filter((file) => file.endsWith('.vue'))
    .map((file) => [file.slice(0, -'.vue'.length), `@/content/${file}`])
)
COMPONENTS.set('ClientOnly', '#app/components/client-only')

function withComponents(html: string, scripts: string[]) {
  const own = scripts.join('\n')
  const used = [...new Set([...html.matchAll(/<([A-Z]\w+)/g)].map((x) => x[1]!))].filter((name) => COMPONENTS.has(name) && !own.includes(`import ${name} `))
  const imports = used.map((name) => `import ${name} from '${COMPONENTS.get(name)}'`).join('\n')
  if (!imports) return scripts
  const setup = scripts.findIndex((x) => /<script[^>]*\bsetup\b/.test(x))
  if (setup < 0) return [...scripts, `<script setup>\n${imports}\n</script>`]
  return scripts.with(setup, scripts[setup]!.replace(/<script[^>]*>/, (tag) => `${tag}\n${imports}`))
}

/** Browsers with JavaScript read what's inside as text, so Vue has to take it as text too. */
const keepNoscript = (html: string) =>
  html.replace(/<noscript>([\s\S]*?)<\/noscript>/g, (_, inner: string) => `<noscript v-html="${JSON.stringify(inner.trim()).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></noscript>`)

/** Turns a Markdown file into a Vue component. Its title and the rest of its frontmatter are in the option `page`. */
export async function markdownToVue(source: string, file: string) {
  const { html: rendered, page, scripts, styles } = await renderMarkdown(source, file)
  const html = keepNoscript(rendered)
  // Guides are a part of another page and lay out as if they were written there.
  const isPart = isPartial(file)
  return {
    page,
    code: [
      ...(isPart ? [] : [`<script>export default { page: JSON.parse(${JSON.stringify(JSON.stringify(page)).replaceAll('</', '<\\/')}) }</script>`]),
      ...withComponents(html, scripts.map((x) => x.content)),
      `<template>${isPart ? html : `<div>${html}</div>`}</template>`,
      ...styles.map((x) => x.content),
    ].join('\n'),
  }
}
