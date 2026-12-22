import names from './repositories.json'

const GITHUB = 'https://api.github.com/repos/CarbonCommunity'
const MAX_PAGES = 3
/** Visitors share 60 requests an hour with everything else on their connection. These stay unused. */
const RESERVE = 5
const CACHE_MINUTES = 10

export interface Commit {
  sha: string
  repository: string
  time: Date
  /** The GitHub account when it's known, otherwise the name in the commit */
  author: string
  title: string
  body: string
  /** Only the default branch if it's on that one, otherwise every branch that has it */
  branches: string[]
}

export interface Repository {
  name: string
  defaultBranch: string
  /** Branch name to newest commit */
  branches: Map<string, string>
}

export interface History {
  commits: Commit[]
  repositories: Repository[]
}

export interface Update extends History {
  /** Repositories GitHub didn't answer for */
  failed: string[]
  /** Branches left out to stay under GitHub's limit */
  skipped: number
}

interface SavedHistory {
  repositories: { name: string; defaultBranch: string; branches: [string, string][] }[]
  authors: string[]
  commits: [repository: number, sha: string, time: number, author: number, title: string, body: string, branches: number[]][]
}

interface GitHubCommit {
  sha: string
  message: string
  name: string
  login?: string
  date: string
}

/** What was saved when the site was built, or null when that file isn't there. */
export async function loadSaved(): Promise<History | null> {
  const response = await fetch('/data/commits.json')
  if (!response.ok || !response.headers.get('Content-Type')?.includes('json')) return null
  const saved: SavedHistory = await response.json()

  return {
    repositories: saved.repositories.map((x) => ({ ...x, branches: new Map(x.branches) })),
    commits: saved.commits.map(([repository, sha, time, author, title, body, branches]) => ({
      sha,
      repository: saved.repositories[repository].name,
      time: new Date(time * 1000),
      author: saved.authors[author],
      title,
      body,
      branches: branches.map((index) => saved.repositories[repository].branches[index][0]),
    })),
  }
}

let remaining = Infinity

async function ask<T>(path: string): Promise<T> {
  const response = await fetch(GITHUB + path, { headers: { Accept: 'application/vnd.github+json' } })
  remaining = Number(response.headers.get('X-RateLimit-Remaining') ?? remaining)
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  return response.json()
}

async function cached<T>(key: string, minutes: number, load: () => Promise<T>): Promise<T> {
  const id = `carbon:commits:${key}`
  try {
    const entry: { value: T; time: number } | null = JSON.parse(sessionStorage.getItem(id) ?? 'null')
    if (entry && Date.now() - entry.time < minutes * 60_000) return entry.value
  } catch {
    // Storage is blocked. Ask GitHub instead.
  }
  const value = await load()
  try {
    sessionStorage.setItem(id, JSON.stringify({ value, time: Date.now() }))
  } catch {
    // Storage is blocked or full.
  }
  return value
}

const loadBranches = (name: string, isForced: boolean) =>
  cached(`branches:${name}`, isForced ? 0 : CACHE_MINUTES, async () => {
    const branches: [string, string][] = []
    for (let page = 1; page <= 5; page++) {
      const batch = await ask<{ name: string; commit: { sha: string } }[]>(`/${name}/branches?per_page=100&page=${page}`)
      branches.push(...batch.map((x): [string, string] => [x.name, x.commit.sha]))
      if (batch.length < 100) break
    }
    return branches
  })

/** Commits on a branch, newest first, up to the first known one. */
const loadCommits = (name: string, head: string, known: Set<string>) =>
  cached(`from:${name}:${head}`, Infinity, async () => {
    const commits: GitHubCommit[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const batch = await ask<{ sha: string; commit: { message: string; author: { name: string; date: string } }; author: { login: string } | null }[]>(`/${name}/commits?per_page=100&page=${page}&sha=${head}`)
      for (const { sha, commit, author } of batch) {
        if (known.has(sha)) return commits
        commits.push({ sha, message: commit.message, name: commit.author.name, date: commit.author.date, login: author?.login })
      }
      if (batch.length < 100) break
    }
    return commits
  })

/** Adds what was pushed since `history`. Without any history it gets the newest commits of the default branches. */
export async function loadUpdate(history: History | null, isForced = false): Promise<Update> {
  const commits = new Map((history?.commits ?? []).map((commit) => [commit.sha, commit]))
  const known = new Set(commits.keys())
  const repositories: Repository[] = []
  const failed: string[] = []
  let skipped = 0

  for (const name of names) {
    const saved = history?.repositories.find((x) => x.name === name)
    try {
      const defaultBranch = saved?.defaultBranch ?? (await cached(`default:${name}`, 24 * 60, () => ask<{ default_branch: string }>(`/${name}`))).default_branch
      const branches = await loadBranches(name, isForced)
      const repository = { name, defaultBranch, branches: new Map(branches) }
      repositories.push(repository)

      // The default branch goes first, so its commits get its name.
      const wanted = branches.filter(([branch, head]) => !known.has(head) && (saved || branch === defaultBranch)).sort(([a], [b]) => Number(b === defaultBranch) - Number(a === defaultBranch))
      for (const [branch, head] of wanted) {
        if (remaining <= RESERVE) {
          skipped++
          continue
        }
        for (const { sha, message, name: person, date, login } of await loadCommits(name, head, known)) {
          const found = commits.get(sha)
          if (found) {
            if (!known.has(sha) && found.branches[0] !== defaultBranch && !found.branches.includes(branch)) found.branches.push(branch)
            continue
          }
          const [title, ...rest] = message.trim().split('\n')
          commits.set(sha, { sha, repository: name, time: new Date(date), author: login ?? person, title: title.trim(), body: rest.join('\n').trim(), branches: [branch] })
        }
      }
    } catch {
      failed.push(name)
      if (saved && !repositories.some((x) => x.name === name)) repositories.push(saved)
    }
  }

  return { commits: [...commits.values()].sort((a, b) => b.time.getTime() - a.time.getTime()), repositories, failed, skipped }
}
