// Short notices about the sessions not shown: one that finished («pet terminó.») or failed («pet tiene un
// error.») while you look at another, so you know to switch. One waiting on you, on a decision or blocked is
// already said by Warnings. No DOM: app.js reads them aloud.
import { sessionName } from './view.js'

const SAID = { done: name => `${name} terminó.`, error: name => `${name} tiene un error.` }
// A report that Warnings reads: saying «terminó» too would say it twice.
const WARNED = new Set(['needs-decision', 'blocked'])

export function createNotices() {
  // Each session's status at the last poll; undefined before the first, whose statuses are not news.
  let before

  return {
    /** The hub's sessions now and the one shown: the notices for what changed since the last poll. */
    sessions(sessions, shownId) {
      const was = before
      before = new Map(sessions.map(session => [session.sessionId, session.status]))
      if (was === undefined) return []
      return sessions
        // A change into it: a turn shorter than a poll may never show as working. A session new to the window is not news.
        .filter(session => session.sessionId !== shownId && was.has(session.sessionId) && was.get(session.sessionId) !== session.status)
        .filter(session => SAID[session.status] && !(session.status === 'done' && WARNED.has(session.report)))
        .map(session => SAID[session.status](sessionName(session)))
    },
  }
}
