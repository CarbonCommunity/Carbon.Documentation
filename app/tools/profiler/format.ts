const short = (value: number) => value.toLocaleString('en', Math.abs(value) >= 100 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 3 })

/** 0.3 µs, 840 µs, 4.2 ms, 1.5 s */
export function formatTime(microseconds: number) {
  const size = Math.abs(microseconds)
  if (size === 0) return '0'
  if (size < 999.5) return `${short(microseconds)} µs`
  if (size < 999_500) return `${short(microseconds / 1000)} ms`
  return `${short(microseconds / 1_000_000)} s`
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number) {
  if (bytes === 0) return '0'
  let value = bytes
  let unit = 0
  while (Math.abs(value) >= 1000 && unit < UNITS.length - 1) {
    value /= 1024
    unit++
  }
  return `${short(value)} ${UNITS[unit]}`
}

export const formatCount = (value: number) => short(value)

export const formatPercent = (share: number) => (share > 0 && share < 0.001 ? 'under 0.1%' : `${(share * 100).toLocaleString('en', { maximumFractionDigits: share < 0.1 ? 1 : 0 })}%`)

export function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds.toLocaleString('en', { maximumFractionDigits: seconds < 10 ? 1 : 0 })} seconds`
  const minutes = Math.floor(seconds / 60)
  const rest = Math.round(seconds % 60)
  return `${minutes} min${rest ? ` ${rest} s` : ''}`
}

/** With a sign, for changes. */
export const signed = (value: number, format: (value: number) => string) => (value > 0 ? `+${format(value)}` : format(value).replace('-', '−'))

/** "Carbon.Plugins.Kits:Give (BasePlayer)" reads better as "Kits.Give" with the arguments apart. */
export function splitMethod(name: string) {
  const colon = name.lastIndexOf(':', name.indexOf(' (', name.indexOf(':')) >>> 0)
  if (colon < 0) return { title: name, args: '' }
  const type = name.slice(0, colon)
  const rest = name.slice(colon + 1)
  const open = rest.indexOf(' (')
  const generic = type.search(/[<`]/)
  const dot = type.lastIndexOf('.', generic < 0 ? undefined : generic)
  const method = open < 0 ? rest : rest.slice(0, open)
  return {
    title: `${type.slice(dot + 1)}.${method.replace(/^\./, '')}`,
    args: open < 0 ? '' : rest.slice(open + 1),
  }
}
