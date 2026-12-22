import { h, type FunctionalComponent, type VNodeChild } from 'vue'

const PARTS = /`([^`]+)`|\*\*([^*]+(?:\*(?!\*)[^*]+)*)\*\*|\[([^\]]+)\]\(((?:https:\/\/|\/)[^)\s]+)\)/g

function parse(text: string): VNodeChild[] {
  const parts: VNodeChild[] = []
  let end = 0
  for (const match of text.matchAll(PARTS)) {
    parts.push(text.slice(end, match.index))
    const [whole, code, strong, label, link] = match
    if (code) parts.push(h('code', code))
    else if (strong) parts.push(h('strong', parse(strong)))
    else parts.push(h('a', link.startsWith('/') ? { href: link } : { href: link, target: '_blank', rel: 'noopener' }, parse(label)))
    end = match.index + whole.length
  }
  parts.push(text.slice(end))
  return parts
}

/** Text from Carbon's data with `code`, **bold** and [links](https://…). Anything else, HTML included, stays text. */
const RichText: FunctionalComponent<{ text: string }> = ({ text }) => parse(text)
RichText.props = ['text']

export default RichText
