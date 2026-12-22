// Compares every page of two builds of the site and lists what differs.
// node scripts/compare-builds.mjs <old folder> <new folder>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'node-html-parser'

const [oldDir, newDir] = process.argv.slice(2)
if (!newDir) throw new Error('Usage: node scripts/compare-builds.mjs <old folder> <new folder>')

// Files of the framework. Their names say nothing about the site.
const OWN = /^(assets|_nuxt|_data)\/|^(hashmap\.json|vp-icons\.css|_headers|_redirects|\.assetsignore)$/
const list = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((x) => x.isFile())
    .map((x) => join(x.parentPath, x.name).slice(dir.length + 1).replaceAll('\\', '/'))
    .filter((x) => !OWN.test(x))
    .sort()

const flat = (text) => text.replace(/[\s\u200b]+/g, ' ').trim()

const VOID_TEXT = new Set(['SCRIPT', 'STYLE', 'TEMPLATE'])
/** All text with a break at every element, so words of different elements never run together. */
function textOf(node) {
  if (node.nodeType === 3) return node.text
  if (VOID_TEXT.has(node.tagName)) return ''
  return node.childNodes.map(textOf).join('')
}

function read(html) {
  const page = parse(html, { comment: false, blockTextElements: { script: true, style: true, pre: false } })
  const attrs = (selector, name) => page.querySelectorAll(selector).map((x) => x.getAttribute(name) ?? '')
  const body = page.querySelector('body')
  return {
    title: page.querySelector('title')?.text ?? '',
    head: page
      .querySelectorAll('head meta, head link')
      .filter((x) => !/stylesheet|preload|prefetch/.test(x.getAttribute('rel') ?? '') && x.getAttribute('name') !== 'generator')
      .map((x) => JSON.stringify(Object.entries(x.attributes).sort()))
      .sort(),
    headings: page.querySelectorAll('h1, h2, h3, h4, h5, h6').map((x) => `${x.tagName} #${x.id} ${flat(textOf(x))}`),
    ids: attrs('body [id]', 'id').filter((x) => !/^(app|__nuxt|teleports|__NUXT_DATA__|tab-.*)$/.test(x)),
    text: flat(textOf(body)),
    links: attrs('body a', 'href'),
    pictures: attrs('body img, body video, body source', 'src'),
  }
}

const [before, after] = [list(oldDir), list(newDir)]
const missing = before.filter((x) => !after.includes(x))
const added = after.filter((x) => !before.includes(x))
console.log(`${before.length} files before, ${after.length} after. Missing: ${missing.join(', ') || 'none'}. New: ${added.join(', ') || 'none'}.`)

const show = (value) => (Array.isArray(value) ? value : [value])
let same = 0
let redirects = 0
const kinds = {}
for (const file of before.filter((x) => after.includes(x))) {
  const [a, b] = [oldDir, newDir].map((dir) => readFileSync(join(dir, file)))
  if (a.equals(b)) {
    if (file.endsWith('.html')) redirects++
    else same++
    continue
  }
  if (file === 'sitemap.xml') {
    const urls = [a, b].map((x) => [...x.toString().matchAll(/<loc>(.*?)<\/loc>/g)].map((y) => y[1]).sort().join('\n'))
    if (urls[0] === urls[1]) same++
    else console.log('sitemap.xml lists other addresses')
    continue
  }
  if (!file.endsWith('.html')) {
    console.log(`${file}: other content`)
    continue
  }

  const [x, y] = [read(a.toString()), read(b.toString())]
  const differing = Object.keys(x).filter((key) => JSON.stringify(x[key]) !== JSON.stringify(y[key]))
  if (!differing.length) same++
  for (const key of differing) {
    kinds[key] = (kinds[key] ?? 0) + 1
    if (kinds[key] > 8 && !process.argv.includes('--all')) continue
    console.log(`\n${file}: ${key}`)
    if (key === 'text') {
      let at = 0
      while (x.text[at] === y.text[at]) at++
      console.log(`  - …${x.text.slice(Math.max(0, at - 40), at + 80)}\n  + …${y.text.slice(Math.max(0, at - 40), at + 80)}`)
    } else {
      const [old, now] = [show(x[key]), show(y[key])]
      const at = old.findIndex((value, index) => value !== now[index])
      console.log(`  ${old.length} before, ${now.length} after\n  - ${old[at]}\n  + ${now[at < 0 ? old.length : at]}`)
    }
  }
}
console.log(`\n${same} pages and files the same, ${redirects} redirect pages the same to the byte. Pages that differ: ${JSON.stringify(kinds)}`)
if (missing.length || added.length || Object.keys(kinds).length) process.exitCode = 1
