/**
 * Puts a downloaded version of the zipped app in place of the old one. It runs out of the new version, in <app>/.update/app, after the old one closed.
 * Everything slow happens before the first file is touched. After that there are only renames, which are undone if one fails.
 *
 *   swap.cjs <folder of the app> <name of its exe> open|close
 */
import { spawn } from 'node:child_process'
import { appendFileSync, promises as fs } from 'node:fs'
import { join } from 'node:path'

// app.asar is one file here, not a folder.
;(process as { noAsar?: boolean }).noAsar = true

const [folder, exe, then] = process.argv.slice(2) as [string, string, string]
const work = join(folder, '.update')
const from = join(work, 'app')
const next = join(work, 'next')
const old = join(work, 'old')
const swapping = join(work, 'swapping')

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const exists = (path: string) => fs.access(path).then(() => true, () => false)
const remove = (path: string) => fs.rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })

/** Virus scanners like to hold on to new files for a moment. */
async function retry(action: () => Promise<unknown>, ms: number) {
  for (const end = Date.now() + ms; ; await wait(200)) {
    try {
      return await action()
    } catch (ex) {
      if (Date.now() > end) throw ex
    }
  }
}

/** Windows doesn't let anyone write to a program that runs. */
const closed = () => retry(async () => (await fs.open(join(folder, exe), 'r+')).close(), 60_000)

async function swap() {
  await closed()
  await remove(next)
  await remove(old)
  await fs.cp(from, next, { recursive: true })
  await fs.mkdir(old)
  // It may have been opened again meanwhile.
  await closed()

  // The exe comes last. What isn't part of the app, like maps somebody keeps in here, stays as it is.
  const names = (await fs.readdir(next)).sort((a, b) => Number(a === exe) - Number(b === exe))
  await fs.writeFile(swapping, '')
  const moved: string[] = []
  const placed: string[] = []
  try {
    for (const name of names) {
      if (await exists(join(folder, name))) {
        await retry(() => fs.rename(join(folder, name), join(old, name)), 5000)
        moved.push(name)
      }
      await retry(() => fs.rename(join(next, name), join(folder, name)), 5000)
      placed.push(name)
    }
  } catch (ex) {
    for (const name of placed.reverse()) await retry(() => fs.rename(join(folder, name), join(next, name)), 10_000)
    for (const name of moved.reverse()) await retry(() => fs.rename(join(old, name), join(folder, name)), 10_000)
    await remove(swapping)
    throw ex
  }
  await remove(swapping)
}

void swap()
  .catch((ex) => {
    try {
      appendFileSync(join(work, 'failed.txt'), `${new Date().toISOString()} ${ex}\n`)
    } catch {
      // Then nobody gets to know why. The old version is still there.
    }
  })
  .finally(() => {
    if (then !== 'open') return
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env
    spawn(join(folder, exe), ['--updated'], { cwd: folder, env, detached: true, stdio: 'ignore' }).unref()
  })
