// Saves every commit on every branch of Carbon's repositories to site/public/data/commits.json.
// Uses commit-only clones, so it needs no GitHub token. The commits page loads this file and asks
// GitHub only for what was pushed since.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const cache = join(root, 'site/.vitepress/cache/commit-repos')
const output = join(root, 'site/public/data/commits.json')
const repositories = JSON.parse(await readFile(join(root, 'site/.vitepress/theme/reference/commits/repositories.json'), 'utf8'))

const OWNER = 'CarbonCommunity'
const MAX_BODY = 2000
const FIELD = '\x1f'
const RECORD = '\x1e'

/** People who committed with an address GitHub can't tie to their account. */
const ACCOUNTS = {
  raul: 'raulssorban',
  'Raul-Sorin Sorban': 'raulssorban',
  David: 'david7-dev',
  Death: 'Deathicated',
  Kopter: 'kop7er',
  'evs.ptr': 'evs-ptr',
  'João Brázio': 'jbrazio',
  'Joao Brazio': 'jbrazio',
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
const lines = (text) => text.trim().split('\n').filter(Boolean)

async function sync(name) {
  const dir = join(cache, `${name}.git`)
  if (existsSync(dir)) {
    git(dir, 'fetch', '--quiet', '--prune', '--filter=tree:0', 'origin', '+refs/heads/*:refs/heads/*')
  } else {
    await mkdir(cache, { recursive: true })
    git(cache, 'clone', '--quiet', '--bare', '--filter=tree:0', `https://github.com/${OWNER}/${name}.git`, dir)
  }
  const main = /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(git(dir, 'ls-remote', '--symref', 'origin', 'HEAD'))?.[1]
  if (!main) throw new Error(`Couldn't find the default branch of ${name}`)
  return { dir, main }
}

/** GitHub's private addresses contain the account name. Without one, the name in the commit has to do. */
const accountOf = (name, email) => ACCOUNTS[name] ?? /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i.exec(email)?.[1] ?? name

const authors = []
const authorIndex = new Map()
const commits = []
const saved = []

for (const [repository, name] of repositories.entries()) {
  const { dir, main } = await sync(name)

  const branches = lines(git(dir, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads'))
    .map((line) => line.split(' '))
    .sort(([a], [b]) => (a === main ? -1 : b === main ? 1 : a.localeCompare(b)))

  // A commit on the default branch belongs to that one only. Others list every branch they are on.
  const membership = new Map()
  for (const [index, [branch]] of branches.entries()) {
    if (branch === main) continue
    for (const sha of lines(git(dir, 'rev-list', `refs/heads/${branch}`, '--not', `refs/heads/${main}`))) {
      membership.set(sha, [...(membership.get(sha) ?? []), index])
    }
  }

  const log = git(dir, 'log', '--branches', `--format=${['%H', '%at', '%an', '%ae', '%B'].join('%x1f')}%x1e`)
  const records = log.split(RECORD).map((record) => record.trimStart()).filter(Boolean)
  for (const record of records) {
    const [sha, time, person, email, message] = record.split(FIELD)
    const author = accountOf(person, email)
    const key = author.toLowerCase()
    if (!authorIndex.has(key)) authorIndex.set(key, authors.push(author) - 1)

    const [title, ...rest] = message.trim().split('\n')
    const body = rest.join('\n').trim()
    commits.push([repository, sha, Number(time), authorIndex.get(key), title.trim(), body.length > MAX_BODY ? `${body.slice(0, MAX_BODY)}…` : body, membership.get(sha) ?? [0]])
  }

  saved.push({ name, defaultBranch: main, branches })
  console.log(`${name}: ${records.length} commits, ${branches.length} branches`)
}

commits.sort((a, b) => b[2] - a[2])

await mkdir(join(output, '..'), { recursive: true })
await writeFile(output, JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), repositories: saved, authors, commits }))
console.log(`${commits.length} commits, ${((await stat(output)).size / 1024 / 1024).toFixed(2)} MB`)
