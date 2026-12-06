// The question a session's last wrap_up left you, and its reply buttons: a dictation that says one of them, or its
// place («la primera», «opción dos»), sends that reply as written. No DOM: app.js draws the card.

const plain = text =>
  String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const PLACES = [
  ['1', 'uno', 'una', 'primera', 'primero'],
  ['2', 'dos', 'segunda', 'segundo'],
]
const PLACE_SAID = /^(?:(?:la|el)\s+)?(?:opcion\s+)?(\S+)$/

/** The reply a dictation says, written as its button; undefined when it says something else. */
export function replyFor(text, replies) {
  const said = plain(text)
  const exact = replies.find(reply => plain(reply) === said)
  if (exact) return exact
  const word = PLACE_SAID.exec(said)?.[1]
  const place = PLACES.findIndex(words => words.includes(word))
  return place >= 0 ? replies[place] : undefined
}
