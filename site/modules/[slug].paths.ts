import { allDetails } from '../../app/reference/modules/read'
import type { MadePage } from '../../build/content'

/** Each module has a page of its own, made from [slug].md with this in it. */
export default {
  paths: (): MadePage[] =>
    allDetails().map((module) => ({
      slug: module.slug,
      title: `${module.title} module`,
      description: module.summary?.split('\n')[0] ?? `What the ${module.title} module does, how to turn it on, and its settings, permissions and commands.`,
      params: module,
    })),
}
