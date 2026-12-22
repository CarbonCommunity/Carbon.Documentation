/** "2025-10-01" to "1 October 2025", the same on the server and in every browser. */
export function longDate(date: string) {
  return new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
