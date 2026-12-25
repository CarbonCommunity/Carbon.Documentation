/** What the server's dates say, and when Rust wipes every server. */

const DAY = 86_400_000

/** The numbers of a date in the order the server's language has them. */
const partsOf = (text: string) => /(\d{1,4})[./-]\s?(\d{1,2})[./-]\s?(\d{1,4})/.exec(text)

function utc(year: number, month: number, day: number) {
  const at = Date.UTC(year, month - 1, day)
  const date = new Date(at)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? at : null
}

/** Whether months come first, when a date gives it away. */
function isMonthFirst(text: string) {
  const parts = partsOf(text)
  if (!parts || parts[1].length > 2) return null
  if (/\d\.\s?\d/.test(parts[0])) return false
  if (Number(parts[1]) > 12) return false
  if (Number(parts[2]) > 12) return true
  return /[AP]M/i.test(text) ? true : null
}

/**
 * The day in a date the server wrote in its own language, in milliseconds. `other` is another date in the same
 * language, which can tell what 04/05 means. Null when that stays open.
 */
export function dayIn(text: string, other: string, now: number) {
  const parts = partsOf(text)
  if (!parts) return null
  const [a, b, c] = parts.slice(1).map(Number)
  if (parts[1].length === 4) return utc(a, b, c)
  if (parts[3].length !== 4) return null
  const order = isMonthFirst(text) ?? isMonthFirst(other)
  if (order !== null) return order ? utc(c, a, b) : utc(c, b, a)
  // It can't be in the future.
  const possible = [...new Set([utc(c, a, b), utc(c, b, a)])].filter((x) => x !== null && x <= now + DAY)
  return possible.length === 1 ? possible[0] : null
}

/** "today", "yesterday", "6 days ago". */
export function daysAgo(day: number, now: number) {
  const days = Math.max(0, Math.floor((now - day) / DAY))
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

const londonHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' })

/** The first Thursday of a month, 19:00 in London. */
function wipeIn(year: number, month: number) {
  const first = new Date(Date.UTC(year, month, 1, 19))
  first.setUTCDate(1 + ((4 - first.getUTCDay() + 7) % 7))
  return first.getTime() - (Number(londonHour.format(first)) - 19) * 3_600_000
}

/** When the monthly update of Rust wipes every server next, in milliseconds. */
export function nextForcedWipe(now: number) {
  const date = new Date(now)
  const [year, month] = [date.getUTCFullYear(), date.getUTCMonth()]
  const at = wipeIn(year, month)
  return at > now ? at : wipeIn(year, month + 1)
}
