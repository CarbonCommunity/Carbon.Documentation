import { api, detailsOf, repository } from '../../app/reference/api/read'
import type { MadePage } from '../../build/content'

/** Each type has a page of its own, made from [slug].md with this in it. */
export default {
  paths: (): MadePage[] =>
    api.map((type) => ({
      slug: type.slug,
      title: type.name.replace(/<\w+>/g, ''),
      description: type.summary?.split('\n')[0] ?? `Members of ${type.name}, a ${type.kind} in ${type.namespace || 'the global namespace'} of Carbon.`,
      source: `${repository}${type.file}#L${type.line}`,
      params: detailsOf(type),
    })),
}
