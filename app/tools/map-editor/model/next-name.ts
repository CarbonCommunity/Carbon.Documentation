/** The name for the next version of a map: my-map, my-map-2, my-map-3. Players that already have a map under a name don't get another one under the same. Long numbers at the end are seeds or years, not versions. */
export function nextMapName(file: string) {
  const name = file.replace(/\.map$/i, '')
  const [, start, number] = /^(.+)-(\d{1,3})$/.exec(name) ?? [, name, '1']
  return `${start}-${Number(number) + 1}.map`
}
