import { defineNuxtPlugin } from '#app'

/** The copy button and the tabs of code blocks. They are plain HTML from Markdown, so one listener covers all of them. */
export default defineNuxtPlugin(() => {
  const copied = new WeakMap<Element, number>()

  addEventListener('click', async ({ target }) => {
    if (!(target instanceof HTMLElement)) return

    if (target.matches('div[class*="language-"] > button.copy')) {
      const block = target.parentElement!
      const code = block.querySelector('pre')?.cloneNode(true) as HTMLElement | undefined
      if (!code) return
      for (const line of code.querySelectorAll('.diff.remove')) line.remove()
      let text = code.textContent ?? ''
      if (/language-(shellscript|shell|bash|sh|zsh)/.test(block.className)) text = text.replace(/^ *(\$|>) /gm, '').trim()

      await navigator.clipboard.writeText(text)
      target.classList.add('copied')
      clearTimeout(copied.get(target))
      copied.set(
        target,
        window.setTimeout(() => {
          target.classList.remove('copied')
          target.blur()
        }, 2000)
      )
    }

    if (target.matches('.vp-code-group input')) {
      const group = target.closest('.vp-code-group')!
      const index = [...group.querySelectorAll('input')].indexOf(target as HTMLInputElement)
      const blocks = group.querySelector('.blocks')!.children
      for (const [at, block] of [...blocks].entries()) block.classList.toggle('active', at === index)
      group.querySelector(`label[for="${target.id}"]`)?.scrollIntoView({ block: 'nearest' })
    }
  })
})
