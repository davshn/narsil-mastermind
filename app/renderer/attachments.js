// The files attached to the next message, as the window sends them: each by the path of its copy in
// Mastermind's attachments folder, listed after what you wrote, for Claude to open with Read. No DOM: app.js
// draws the chips.

// At most this many files go with one message.
export const ATTACHED_MAX = 10

const REASONS = {
  'too-big': 'pesa más de 30 MB',
  'not-a-file': 'no es un archivo',
  'not-an-image': 'no es una imagen que se pueda pegar',
  unreadable: 'no se pudo leer',
  'over-limit': `ya van ${ATTACHED_MAX} archivos en este mensaje`,
}

/** The message as sent: your text, then the attached files' paths. */
export function withAttachments(text, attached) {
  if (attached.length === 0) return text
  const head = attached.length === 1 ? 'Adjunto (ábrelo con Read):' : 'Adjuntos (ábrelos con Read):'
  const list = [head, ...attached.map(file => `- ${file.path}`)].join('\n')
  return text ? `${text}\n\n${list}` : list
}

/** Why a file was not attached. */
export function attachError(name, error) {
  return `No se adjuntó «${name}»: ${REASONS[error] ?? 'no se pudo copiar'}.`
}

/** 900 B, 2 KB, 3.3 MB. */
export function sizeLabel(bytes) {
  if (bytes >= 1024 * 1024) return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}
