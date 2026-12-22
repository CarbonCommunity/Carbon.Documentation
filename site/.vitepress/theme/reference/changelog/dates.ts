const DAY = 86_400_000

function utc(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null
}

/**
 * Release dates were typed by hand: 2026-12-03, but also 14.01.2024 and 03.28.2024.
 * Old versions such as 1.2024.1087.0520 carry the day of the year (087), which settles which number is the month.
 * Newer ones write the day first.
 */
export function releaseDate(text: string | undefined, version: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text ?? '')
  if (iso) return utc(+iso[1], +iso[2], +iso[3]) && iso[0]

  const dotted = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(text ?? '')
  if (!dotted) return null
  const [first, second, year] = dotted.slice(1).map(Number)
  const choices = [utc(year, second, first), utc(year, first, second)].filter((date) => date !== null)

  const dayOfYear = /^\d\.(20\d{2})\.\d(\d{3})\./.exec(version)
  if (dayOfYear) {
    const built = Date.UTC(+dayOfYear[1], 0, 1) + (+dayOfYear[2] - 1) * DAY
    choices.sort((a, b) => Math.abs(a.getTime() - built) - Math.abs(b.getTime() - built))
  }
  return choices[0]?.toISOString().slice(0, 10) ?? null
}
