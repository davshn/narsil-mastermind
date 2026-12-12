// Claude's actions for the chat: the tool calls among the map's events, each session's own, with how each ended.
// Between two messages they make one row. No DOM: app.js draws it.

const MAX_ACTIONS = 300
const MARKS = { run: '…', ok: '✓', err: '✗', block: '⊘' }
const ENDS = new Set(['ok', 'err', 'block'])

export function createActivity({ max = MAX_ACTIONS } = {}) {
  let lists = new Map()
  let since = 0

  const update = (sessionId, change) => lists.set(sessionId, (lists.get(sessionId) ?? []).map(change))
  const close = (status, pick) => a => (a.status === 'run' && pick(a) ? { ...a, status } : a)

  function apply(event) {
    const { sessionId } = event
    switch (event.kind) {
      case 'begin': {
        if (typeof event.tool !== 'string' || typeof event.id !== 'string' || typeof event.label !== 'string') return
        const status = ENDS.has(event.status) ? event.status : 'run'
        const action = { id: event.id, label: event.label, status, isAgent: event.from === 'agents', at: event.at }
        lists.set(sessionId, [...(lists.get(sessionId) ?? []), action].slice(-max))
        return
      }
      case 'finish':
        if (ENDS.has(event.status)) update(sessionId, a => (a.id === event.id ? { ...a, status: event.status } : a))
        return
      case 'background':
        update(sessionId, a => (a.id === event.id && a.status === 'run' ? { ...a, task: event.task } : a))
        return
      case 'settle':
        if (ENDS.has(event.status)) update(sessionId, close(event.status, a => a.task === event.task))
        return
      case 'turn-end':
        update(sessionId, close('ok', a => !a.isAgent && a.task === undefined))
        return
      case 'agent-done':
        update(sessionId, close('ok', a => a.isAgent))
        return
      case 'reset':
        lists.delete(sessionId)
    }
  }

  return {
    take(events) {
      for (const event of events) {
        if (!(event.seq > since) || typeof event.sessionId !== 'string') continue
        since = event.seq
        apply(event)
      }
    },
    of(sessionId) {
      return lists.get(sessionId) ?? []
    },
    restart() {
      lists = new Map()
      since = 0
    },
  }
}

/** The chat with its actions: `{ message }` for each entry and `{ actions }` for each run between two messages. */
export function withActivity(chat, actions) {
  const first = chat[0]?.at ?? -Infinity
  const shown = actions.filter(a => a.at >= first)
  const items = []
  let i = 0
  const run = until => {
    const held = []
    while (i < shown.length && shown[i].at < until) held.push(shown[i++])
    if (held.length > 0) items.push({ actions: held })
  }
  for (const message of chat) {
    run(message.at)
    items.push({ message })
  }
  run(Infinity)
  return items
}

/** A row's line: how many actions it holds and the last one, with how it ended. */
export function activityHead(actions) {
  const last = actions[actions.length - 1]
  const count = actions.length === 1 ? '1 acción' : `${actions.length} acciones`
  return `${count} · ${MARKS[last.status] ?? MARKS.run} ${last.label}`
}

export function activityMark(status) {
  return MARKS[status] ?? MARKS.run
}
