/** How well what somebody types fits a name. 0 is not at all. */

const isStart = (text: string, at: number) => at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])

/** The letters of a word in the right order, with others in between: "hirchy" finds Hierarchy. */
function loose(text: string, word: string) {
  let at = text.indexOf(word[0])
  if (at < 0 || !isStart(text, at)) return 0
  const from = at
  for (let i = 1; i < word.length; i++) {
    at = text.indexOf(word[i], at + 1)
    if (at < 0) return 0
  }
  // Letters all over the place aren't what was meant.
  return at - from < word.length * 2 + 1 ? 14 : 0
}

/** One letter wrong, missing, too many or two swapped: "wlak" finds Walk. */
function almost(text: string, word: string) {
  for (const own of text.split(/[^\p{L}\p{N}]+/u)) {
    if (own.length < word.length - 1 || own[0] !== word[0]) continue
    let at = 1
    while (at < word.length && own[at] === word[at]) at++
    const ends = [[1, 0], [0, 1], [1, 1]].some(([a, b]) => own.slice(at + a) === word.slice(at + b))
    if (ends || (own[at] === word[at + 1] && own[at + 1] === word[at] && own.startsWith(word.slice(at + 2), at + 2))) return 30
  }
  return 0
}

function fitOf(text: string, word: string) {
  let best = 0
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    const isWhole = !/[\p{L}\p{N}]/u.test(text[at + word.length] ?? ' ')
    best = Math.max(best, isStart(text, at) ? (at === 0 ? 100 : 80) + (isWhole ? 20 : 0) : 42)
  }
  return best || (word.length > 3 && almost(text, word)) || (word.length > 2 ? loose(text, word) : 0)
}

/** Every word has to be somewhere. What is in the name counts for more than what is in `more`. Both in small letters. */
export function fit(words: string[], name: string, more = '') {
  let sum = 0
  for (const word of words) {
    const best = Math.max(fitOf(name, word), fitOf(more, word) * 0.45)
    if (!best) return 0
    sum += best
  }
  return sum / words.length - Math.min(12, name.length * 0.2)
}

export const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)
