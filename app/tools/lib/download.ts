export function downloadText(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Spreadsheets run cells that start with these as formulas, and names in a recording can be anything. */
const FORMULA = /^[=+\-@\t\r]/

export function toCsv(header: string[], rows: (string | number)[][]) {
  const cell = (value: string | number) => {
    if (typeof value === 'number') return String(value)
    const text = FORMULA.test(value) ? `'${value}` : value
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
