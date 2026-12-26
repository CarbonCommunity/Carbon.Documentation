import { execFileSync } from 'node:child_process'
import { totalmem } from 'node:os'
import { join } from 'node:path'

/** Where Windows keeps what it knows about graphics cards. */
const CARDS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'

/** What the best graphics card has (bytes), 0 when Windows doesn't say. The app runs on that one. */
function graphicsMemory() {
  try {
    const reg = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
    const text = execFileSync(reg, ['query', CARDS, '/s', '/v', 'HardwareInformation.qwMemorySize'], { encoding: 'utf8', timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    return Math.max(0, ...[...text.matchAll(/REG_QWORD\s+(0x[0-9a-f]+)/gi)].map((x) => Number(x[1])))
  } catch {
    return 0
  }
}

let argument = ''

/** Tells a window's preload script how much memory there is, as pages need it before they could ask. */
export const memoryArgument = () => (argument ||= `--memory=${totalmem()},${graphicsMemory()}`)
