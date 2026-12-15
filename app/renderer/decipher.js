// Text that deciphers: its letters show as signs at random that turn into the real ones from left to right, in
// DECIPHER_MS. Spaces and punctuation stay put, and the text always ends exactly as it was. Used where a short text
// appears: the titles as the window starts, the hub's status and new warnings.

export const DECIPHER_MS = 600
export const MAX_LENGTH = 120
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>/'
const IS_SIGNED = /[\p{L}\p{N}]/u

/** `text` at `progress` (0 to 1): the letters before it shown, the rest replaced by `sign()`. */
export function scrambled(text, progress, sign) {
  const letters = [...text]
  const shown = Math.floor(letters.length * Math.min(Math.max(progress, 0), 1))
  return letters.map((letter, index) => (index < shown || !IS_SIGNED.test(letter) ? letter : sign())).join('')
}

/**
 * `decipher(element, nodes)` deciphers the text nodes (`{ data }`) of an element, marked busy meanwhile so a screen
 * reader waits for the real text. Deciphering an element again stops its earlier run and puts its text back. With
 * less motion asked, or more than MAX_LENGTH letters, nothing changes.
 */
export function createDecipher({ frame, cancel, now, random = Math.random, isReduced = () => false, duration = DECIPHER_MS }) {
  const runs = new Map()
  const sign = () => SIGNS[Math.floor(random() * SIGNS.length)]

  function stop(element) {
    const run = runs.get(element)
    if (!run) return
    runs.delete(element)
    cancel(run.id)
    run.nodes.forEach((node, index) => (node.data = run.texts[index]))
    element.removeAttribute('aria-busy')
  }

  return function decipher(element, nodes) {
    stop(element)
    const texts = nodes.map(node => node.data)
    const length = texts.reduce((sum, text) => sum + [...text].length, 0)
    if (isReduced() || length === 0 || length > MAX_LENGTH) return
    const start = now()
    const run = { nodes, texts, id: 0 }
    const draw = () => {
      const progress = (now() - start) / duration
      if (progress >= 1) return stop(element)
      nodes.forEach((node, index) => (node.data = scrambled(texts[index], progress, sign)))
      run.id = frame(draw)
    }
    runs.set(element, run)
    element.setAttribute('aria-busy', 'true')
    draw()
  }
}

/** The text nodes of an element that hold more than spaces: its own only, or all beneath it with `isDeep`. */
export function textNodesOf(element, { isDeep = false } = {}) {
  if (!isDeep) return [...element.childNodes].filter(node => node.nodeType === 3 && node.data.trim())
  const nodes = []
  const walker = element.ownerDocument.createTreeWalker(element, 4)
  while (walker.nextNode()) if (walker.currentNode.data.trim()) nodes.push(walker.currentNode)
  return nodes
}
