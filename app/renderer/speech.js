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
const SENTENCE_END = /(?<=[.!?…]["»)\]]*)\s+/
// A path (a slash or backslash between letters) or a file name (a name and a usual file extension), as one token.
const PATH = /[\p{L}\p{N}_.~:-][\\/][\p{L}\p{N}_.~-]/u
const FILE_NAME =
  /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.(c?js|mjs|jsx|tsx?|json|md|txt|ya?ml|toml|html?|css|py|go|rs|kts?|java|cs|swift|rb|php|sh|ps1|sql|xml|lock|log|env)$/iu
// Without a summary, an answer is read by this many sentences.
const BRIEF_SENTENCES = 2
/** How long an answer being summarized waits for its summary before it is read briefly. */
export const SPOKEN_WAIT_MS = 20_000
// What one request asks Fish Audio to say, at most: about 20 s of speech, which its free model makes in about 10 s,
// so the next piece is ready before this one ends. Longer pieces took it over 30 s.
const PIECE_MAX = 300

// A word as it is heard: none for a path or a file name, with the marks around it kept.
function speakWord(token) {
  const [, before, core, after] = /^([("'«“¿¡]*)(.*?)([)"'»”.,;:!?]*)$/su.exec(token)
  return core && (PATH.test(core) || FILE_NAME.test(core)) ? `${before}${after}` : token
}

// One line of Markdown as it is heard: no marks, links by their text, no addresses, paths or file names.
function speakLine(line) {
  return line
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d{1,3}[.)]\s+)/, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\S+/g, speakWord)
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?)])/g, '$1')
    .trim()
}

/** An answer as it is read: whole, without code blocks, tables, link addresses, paths or file names. */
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

/** An answer without its summary, as it is read: its first sentences, without titles. */
export function briefText(markdown) {
  const body = String(markdown ?? '')
    .split(/\r?\n/)
    .filter(line => !/^\s{0,3}#{1,6}\s/.test(line))
    .join('\n')
  return spokenText(body).split(SENTENCE_END).slice(0, BRIEF_SENTENCES).join(' ')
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

// "Narsil" in a sentence, however it is written: Narcil, «Nar sil», with an accent. The ear hears the window say it.
const saysWake = sentence =>
  /\bnar ?[sc]il/.test(
    sentence
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase(),
  )

/**
 * A reading split into pieces of at most max characters, at sentence ends where it can. A sentence that says "Narsil"
 * is a piece of its own: while it plays the word opens no dictation, so it is kept to that sentence.
 */
export function pieces(text, max = PIECE_MAX) {
  // A sentence ends at its marks followed by a space: a dot inside README.md or v1.2 does not end one.
  const sentences = String(text ?? '')
    .split(SENTENCE_END)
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
    if (sentence.length <= max && saysWake(sentence)) {
      if (piece !== '') out.push(piece)
      out.push(sentence)
      piece = ''
      continue
    }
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

// An answer as it is read: a report by its own lines, else by its spoken summary, else briefly.
function answerSpeech(entry, name) {
  return reportSpeech(entry.text, name) ?? (typeof entry.spoken === 'string' && entry.spoken.trim() ? spokenText(entry.spoken) : briefText(entry.text))
}

/**
 * Decides what is new to read: the shown session's answers that arrive while it is shown (reports with the decision
 * first), and warnings when they appear. What is there when the window opens, or switches session, is not read, nor
 * what a session rebuilt (seeded), which is already old. An answer being summarized waits for its summary, up to
 * SPOKEN_WAIT_MS, and the ones after it wait with it, so they are read in order. Each session's answers read are
 * marked, so switching back to it does not read them again.
 */
export function createReader() {
  let shown
  let lastAt = -Infinity
  // The answers taken and not read yet, oldest first: { at, takenAt }.
  let waiting = []
  let seenWarnings
  // By session, the time of the newest answer read aloud.
  const readUpTo = new Map()
  const markRead = (sessionId, at) => {
    if (typeof at === 'number' && at > (readUpTo.get(sessionId) ?? -Infinity)) readUpTo.set(sessionId, at)
  }

  return {
    chat(sessionId, name, chat, now = Date.now()) {
      const latest = chat.reduce((most, entry) => Math.max(most, entry.at ?? -Infinity), -Infinity)
      if (sessionId !== shown) {
        shown = sessionId
        lastAt = latest
        waiting = []
        return []
      }
      for (const entry of chat) {
        if ((entry.at ?? -Infinity) > lastAt && entry.from === 'claude' && entry.seeded !== true) waiting.push({ at: entry.at, takenAt: now })
      }
      lastAt = Math.max(lastAt, latest)
      const read = []
      while (waiting.length > 0) {
        const entry = chat.find(item => item.at === waiting[0].at && item.from === 'claude')
        if (entry?.summarizing === true && now - waiting[0].takenAt < SPOKEN_WAIT_MS) break
        waiting.shift()
        // Gone from the chat (a session rebuilt it): not read.
        if (entry) {
          read.push(answerSpeech(entry, name))
          markRead(sessionId, entry.at)
        }
      }
      return read.filter(text => text !== '')
    },
    /**
     * What is read on switching to a session: its last answer, as answers are read; null when that answer was read
     * already; undefined when it has none.
     */
    last(sessionId, name, chat) {
      const entry = chat.filter(item => item.from === 'claude' && typeof item.text === 'string').at(-1)
      if (!entry) return undefined
      if (typeof entry.at === 'number' && entry.at <= (readUpTo.get(sessionId) ?? -Infinity)) return null
      markRead(sessionId, entry.at)
      return answerSpeech(entry, name) || undefined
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
 * the reading stops. onState gets 'speaking' and 'idle'; onError gets each failure; onPiece gets each piece's text as
 * it starts playing.
 */
export function createSpeaker({ say, play, onState = () => {}, onError = () => {}, onPiece = () => {}, pieceMax = PIECE_MAX }) {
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
        onPiece(item.text)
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
