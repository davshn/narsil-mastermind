// What the window reads aloud, and the speaker that reads it with Fish Audio's
// voice. No DOM: app.js gives it the way to ask for audio and to play it.

const STATUS_WORDS = {
  plan: 'propone un plan',
  working: 'sigue trabajando',
  'needs-decision': 'necesita una decisión',
  blocked: 'está bloqueada',
  done: 'terminó',
}
const NO_DECISION = /^(none|ninguna|no|-)\.?$/i
const ENDS_SENTENCE = /[.!?…:;]$/
// Longer than this, a path is not read.
const PATH_MAX = 25
// What one request asks Fish Audio to say, at most: about 20 s of speech, which its free model makes in about 10 s,
// so the next piece is ready before this one ends. Longer pieces took it over 30 s.
const PIECE_MAX = 300

// One line of Markdown as it is heard: no marks, links by their text, no addresses or long paths.
function speakLine(line) {
  return line
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d{1,3}[.)]\s+)/, '')
    .replace(/`([^`]+)`/g, (_, code) => (code.length > PATH_MAX && /[\\/]/.test(code) ? '' : code))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\S*[\\/]\S*/g, token => (token.length > PATH_MAX ? '' : token))
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?)])/g, '$1')
    .trim()
}

/** An answer as it is read: whole, without code blocks, tables, link addresses or long paths. */
export function spokenText(markdown) {
  const withoutCode = String(markdown ?? '').replace(/^\s*(```|~~~)[^\n]*\n[\s\S]*?(^\s*\1\s*$|$(?![\s\S]))/gm, '\n')
  const sentences = []
  for (const raw of withoutCode.split(/\r?\n/)) {
    if (/^\s*\|/.test(raw) || /^\s*(```|~~~)/.test(raw)) continue
    const line = speakLine(raw)
    if (line === '' || !/[\p{L}\p{N}]/u.test(line)) continue
    sentences.push(ENDS_SENTENCE.test(line) ? line : `${line}.`)
  }
  return sentences.join(' ')
}

// A report field's text: its line, and the lines after it up to the next field.
function field(lines, name) {
  const start = lines.findIndex(line => line.startsWith(`${name}:`))
  if (start === -1) return ''
  const taken = [lines[start].slice(name.length + 1)]
  for (const line of lines.slice(start + 1)) {
    if (/^[A-Z]{2,}:/.test(line)) break
    taken.push(line)
  }
  return taken.join(' ').trim()
}

/** A report read with the decision first: who and how it is, the decision, the summary. Undefined for other answers. */
export function reportSpeech(text, name) {
  const lines = String(text ?? '').split(/\r?\n/).map(line => line.trim())
  const status = lines.map(line => line.match(/^STATUS:\s*(plan|working|needs-decision|blocked|done)\b/)?.[1]).find(Boolean)
  if (!status) return undefined
  const decision = field(lines, 'DECISION')
  const parts = [`${name} ${STATUS_WORDS[status]}.`]
  if (decision && !NO_DECISION.test(decision)) parts.push(spokenText(decision))
  const summary = spokenText(field(lines, 'SUMMARY'))
  if (summary) parts.push(summary)
  return parts.join(' ')
}

/** A reading split into pieces of at most max characters, at sentence ends where it can. */
export function pieces(text, max = PIECE_MAX) {
  // A sentence ends at its marks followed by a space: a dot inside README.md or v1.2 does not end one.
  const sentences = String(text ?? '')
    .split(/(?<=[.!?…]["»)\]]*)\s+/)
    .map(s => s.trim())
    .filter(Boolean)
  const out = []
  let piece = ''
  const push = part => {
    if (piece === '') piece = part
    else if (piece.length + 1 + part.length <= max) piece = `${piece} ${part}`
    else {
      out.push(piece)
      piece = part
    }
  }
  for (const sentence of sentences) {
    if (sentence.length <= max) {
      push(sentence)
      continue
    }
    for (const word of sentence.split(/\s+/)) {
      for (let i = 0; i < word.length; i += max) push(word.slice(i, i + max))
    }
  }
  if (piece !== '') out.push(piece)
  return out
}

/**
 * Decides what is new to read: the shown session's answers that arrive while it is shown (reports with the decision
 * first), and warnings when they appear. What is there when the window opens, or switches session, is not read.
 */
export function createReader() {
  let shown
  let lastAt = -Infinity
  let seenWarnings

  return {
    chat(sessionId, name, chat) {
      const latest = chat.reduce((most, entry) => Math.max(most, entry.at ?? -Infinity), -Infinity)
      if (sessionId !== shown) {
        shown = sessionId
        lastAt = latest
        return []
      }
      const fresh = chat.filter(entry => (entry.at ?? -Infinity) > lastAt)
      lastAt = Math.max(lastAt, latest)
      return fresh
        .filter(entry => entry.from === 'claude')
        .map(entry => reportSpeech(entry.text, name) ?? spokenText(entry.text))
        .filter(text => text !== '')
    },
    /** What is read on switching to a session: its last answer, a report as a report; undefined when it has none. */
    last(name, chat) {
      const entry = chat.filter(item => item.from === 'claude' && typeof item.text === 'string').at(-1)
      if (!entry) return undefined
      return (reportSpeech(entry.text, name) ?? spokenText(entry.text)) || undefined
    },
    warnings(lines) {
      const before = seenWarnings
      seenWarnings = new Set(lines)
      return before === undefined ? [] : lines.filter(line => !before.has(line))
    },
  }
}

/**
 * Reads texts aloud in order: asks for each piece's audio (say), fetching the next while one plays, and plays it.
 * stop() silences it and drops what waits; muted, it reads nothing. A piece Fish Audio fails is skipped; without a key
 * the reading stops. onState gets 'speaking' and 'idle'; onError gets each failure.
 */
export function createSpeaker({ say, play, onState = () => {}, onError = () => {}, pieceMax = PIECE_MAX }) {
  // Each item is a piece: { text, audio?, group?, stopReason? }. A group is one first() reading.
  let items = []
  let current
  let currentItem
  let isRunning = false
  let isMuted = false
  // Held, only first() readings play; the rest waits (an ask waiting for «Confirmo» or its answer).
  let isHeld = false
  let state = 'idle'
  let isKeyReported = false

  const setState = next => {
    if (next === state) return
    state = next
    onState(next)
  }
  // A first() reading ends at its last piece, or at the first piece that does not play.
  const settle = (item, result) => {
    const group = item.group
    if (!group || group.isSettled) return
    if (result === 'done' && --group.left > 0) return
    group.isSettled = true
    group.resolve(result)
  }
  const fetch = item => {
    item.audio ??= Promise.resolve()
      .then(() => say(item.text))
      .catch(() => ({ error: 'connect' }))
  }

  async function run() {
    if (isRunning) return
    isRunning = true
    setState('speaking')
    while (items.length > 0 && !isMuted) {
      if (isHeld && !items[0].group) break
      const item = items[0]
      fetch(item)
      const result = await item.audio
      // Stopped while it was fetched.
      if (items[0] !== item) continue
      items.shift()
      if (!result || result.error) {
        settle(item, 'failed')
        if (result?.error === 'no-key') {
          for (const dropped of items) settle(dropped, 'failed')
          items = []
          if (!isKeyReported) onError(result)
          isKeyReported = true
          break
        }
        onError(result ?? { error: 'empty' })
        if (item.group) items = items.filter(other => other.group !== item.group)
        continue
      }
      isKeyReported = false
      if (items[0]) fetch(items[0])
      let isPlayed = true
      try {
        currentItem = item
        current = play(result.audio)
        await current.done
      } catch {
        // A piece that cannot play is skipped.
        isPlayed = false
      }
      current = undefined
      currentItem = undefined
      settle(item, item.stopReason ?? (isPlayed ? 'done' : 'failed'))
    }
    isRunning = false
    setState('idle')
  }

  function stop(reason = 'stopped') {
    const dropped = items
    items = []
    for (const item of dropped) settle(item, reason)
    if (currentItem) currentItem.stopReason = reason
    current?.stop()
  }

  return {
    add(text) {
      if (isMuted) return
      for (const piece of pieces(text, pieceMax)) items.push({ text: piece })
      void run()
    },
    /**
     * Reads text ahead of what waits, cutting a piece of the queue that is playing. Resolves how it ended:
     * 'done' once its last piece played, 'failed' when Fish Audio or the audio failed, 'stopped' (stop()) or
     * 'muted'.
     */
    first(text) {
      if (isMuted) return Promise.resolve('muted')
      const list = pieces(text, pieceMax)
      if (list.length === 0) return Promise.resolve('failed')
      return new Promise(resolve => {
        const group = { left: list.length, resolve, isSettled: false }
        // After the first() readings already waiting, so two keep their order.
        let at = 0
        while (at < items.length && items[at].group) at++
        items.splice(at, 0, ...list.map(piece => ({ text: piece, group })))
        if (currentItem && !currentItem.group) current?.stop()
        void run()
      })
    },
    /** Holds what waits (first() still reads), or lets it go on. */
    hold(value) {
      isHeld = value
      if (!value) void run()
    },
    stop: () => stop(),
    setMuted(value) {
      isMuted = value
      if (value) stop('muted')
    },
    isMuted: () => isMuted,
  }
}
