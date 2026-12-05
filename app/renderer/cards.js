// The permission and question cards: one per ask a session is waiting on, from
// any session, oldest first. A card already shown is kept as it is between
// reads, so a choice half made is not lost; every text goes in as text.
import { ALLOW, DENY, answersFrom, questionsOf, secondsLeft } from './asks.js'

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function button(text, className, onClick) {
  const node = el('button', className, text)
  node.type = 'button'
  node.addEventListener('click', onClick)
  return node
}

/**
 * The cards in `container`. `reply(askId, reply)` sends an answer and resolves true when the hub took it;
 * `nameOf(sessionId)` names a session.
 */
export function createCards(container, { reply, nameOf }) {
  const shown = new Map()

  // The header, with the seconds left, and under it the line where the voice says what it is doing.
  function head(ask, kind) {
    const header = el('header', 'card-head')
    const left = el('span', 'left')
    header.append(el('span', 'tag', kind), el('span', 'who', nameOf(ask.sessionId)), left)
    const voice = el('p', 'card-voice', '')
    voice.setAttribute('aria-live', 'polite')
    return { header, left, voice }
  }

  /** Sends once: the buttons stay off unless the hub refuses, when the card says so. */
  function sender(ask, card) {
    const error = el('p', 'card-error')
    card.node.append(error)
    return async answer => {
      if (card.isSent) return
      card.isSent = true
      card.setEnabled(false)
      error.textContent = ''
      const isTaken = await reply(ask.id, answer).catch(() => null)
      if (isTaken) {
        card.node.classList.add('sent')
        return
      }
      card.isSent = false
      // A card that ran out of time while the reply was on its way stays off: the session asks natively now.
      if (!card.isExpired) card.setEnabled(true)
      error.textContent = 'No se pudo enviar: quizá ya se respondió o la sesión dejó de esperar.'
    }
  }

  function permissionCard(ask) {
    const node = el('section', 'card permission')
    const { header, left, voice } = head(ask, 'Permiso')
    node.setAttribute('aria-label', `Permiso para ${ask.tool}`)
    const summary = el('pre', 'summary', ask.summary || '(sin detalle)')
    const allow = button('Permitir', 'primary', () => send(ALLOW))
    const deny = button('Denegar', 'secondary', () => send(DENY))
    const actions = el('div', 'actions')
    actions.append(allow, deny)
    node.append(header, voice, el('p', 'tool', ask.tool), summary, actions)
    const card = { node, left, voice, setEnabled: on => [allow, deny].forEach(b => (b.disabled = !on)) }
    const send = sender(ask, card)
    return card
  }

  function questionCard(ask) {
    const node = el('section', 'card question')
    const { header, left, voice } = head(ask, 'Pregunta')
    node.append(header, voice)
    const questions = questionsOf(ask)
    // Keyed by question text, so no prototype a text like `__proto__` could reach.
    const picks = Object.create(null)
    const inputs = []
    const answer = button('Responder', 'primary', () => {
      const answers = answersFrom(questions, picks)
      if (answers !== undefined) void send({ answers })
    })
    const refresh = () => (answer.disabled = card.isSent || answersFrom(questions, picks) === undefined)

    questions.forEach((q, i) => {
      picks[q.question] = { chosen: [], other: '' }
      const set = el('fieldset', 'q')
      const legend = el('legend')
      if (q.header) legend.append(el('span', 'chip', q.header))
      legend.append(el('span', 'q-text', q.question))
      set.append(legend)
      for (const option of q.options) {
        const label = el('label', 'option')
        const input = el('input')
        input.type = q.multiSelect ? 'checkbox' : 'radio'
        input.name = `${ask.id}-${i}`
        input.value = option.label
        input.addEventListener('change', () => {
          const chosen = [...set.querySelectorAll('input:checked')].map(x => x.value)
          picks[q.question].chosen = chosen
          refresh()
        })
        inputs.push(input)
        const text = el('span', 'option-text')
        text.append(el('span', 'option-label', option.label))
        if (option.description) text.append(el('span', 'option-desc', option.description))
        label.append(input, text)
        set.append(label)
      }
      const other = el('input', 'other')
      other.type = 'text'
      other.placeholder = q.multiSelect ? 'Añadir otra respuesta' : 'Otra respuesta'
      other.maxLength = 2000
      other.setAttribute('aria-label', `Otra respuesta: ${q.question}`)
      other.addEventListener('input', () => {
        picks[q.question].other = other.value
        refresh()
      })
      inputs.push(other)
      set.append(other)
      node.append(set)
    })
    if (questions.length === 0) node.append(el('p', 'empty', 'No se puede mostrar esta pregunta aquí: respóndela en Claude.'))
    const actions = el('div', 'actions')
    actions.append(answer)
    node.append(actions)
    const card = {
      node,
      left,
      voice,
      setEnabled: on => {
        inputs.forEach(x => (x.disabled = !on))
        if (on) refresh()
        else answer.disabled = true
      },
    }
    const send = sender(ask, card)
    refresh()
    return card
  }

  /** Draws the asks now pending; `now` is the page's clock, which shares the hub's machine. */
  function show(asks, now = Date.now()) {
    const pending = [...asks].sort((a, b) => (a.openedAt ?? 0) - (b.openedAt ?? 0))
    const ids = new Set(pending.map(a => a.id))
    for (const [id, card] of shown) {
      if (!ids.has(id)) {
        card.node.remove()
        shown.delete(id)
      }
    }
    for (const ask of pending) {
      let card = shown.get(ask.id)
      if (card === undefined) {
        card = ask.kind === 'permission' ? permissionCard(ask) : questionCard(ask)
        shown.set(ask.id, card)
        // Placed once: moving a card already shown would take the focus from its field and could lose a
        // click. A new ask opened after the ones shown, so the end keeps them oldest first.
        container.append(card.node)
      }
      const seconds = secondsLeft(ask, now)
      card.left.textContent = seconds === Infinity ? 'sin límite' : seconds > 0 ? `${seconds} s` : 'Respóndelo en Claude'
      if (seconds === 0 && !card.isExpired) {
        card.isExpired = true
        card.setEnabled(false)
      }
    }
  }

  /** The voice's line on an ask's card: what it reads or waits for; undefined clears it. */
  function note(askId, text) {
    const card = shown.get(askId)
    if (card) card.voice.textContent = text ?? ''
  }

  return { show, note }
}
