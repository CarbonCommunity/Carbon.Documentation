interface PublishedHook {
  FullName: string
  MethodSource: string | null
}

let request: Promise<Map<string, string>> | undefined

/** The decompiled method around each hook, by the hook's full name. */
export function gameCode() {
  request ??= load().catch((error: unknown) => {
    request = undefined
    throw error
  })
  return request
}

async function load() {
  const response = await fetch('https://api.carbonmod.gg/meta/carbon/hooks.json')
  if (!response.ok) throw new Error(`hooks.json answered ${response.status}`)
  const categories: Record<string, PublishedHook[]> = await response.json()
  return new Map(
    Object.values(categories)
      .flat()
      .flatMap((hook) => (hook.MethodSource ? [[hook.FullName, hook.MethodSource.replaceAll('\r', '').replaceAll('\t', '    ')] as const] : []))
  )
}
