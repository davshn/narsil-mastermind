// How the page shows the window's voice: the microphone button and the note
// under the chat. No DOM: app.js applies it.

const UNAVAILABLE = {
  platform: 'La voz necesita Windows',
  'no-language': 'Windows no tiene reconocimiento de voz instalado',
  language: 'El idioma de MASTERMIND_VOICE_LANG no está instalado en Windows',
  recognizer: 'El reconocedor de Windows o el micrófono no responden',
}

const ERRORS = {
  'no-key': 'Falta la clave de Gemini: ponla en GEMINI_API_KEY o en gemini-key.txt, junto al hub.',
  'no-ear': 'El oído no está escuchando.',
  'no-speech': 'No oí nada: dictado cancelado.',
  'no-reply': 'No respondiste: cerré el micrófono.',
  empty: 'Gemini no entendió nada.',
  connect: 'No se pudo conectar con Gemini.',
  timeout: 'Gemini no respondió.',
}

/** The microphone button for a voice state: usable while the ear listens, pressed while dictating. */
export function micFor(state) {
  if (state.ear === 'off') return { disabled: true, pressed: false, title: 'Voz apagada' }
  if (state.ear === 'muted') return { disabled: true, pressed: false, title: 'Micrófono silenciado' }
  if (state.ear === 'starting' && state.dictation === 'idle') return { disabled: true, pressed: false, title: 'Arrancando el oído…' }
  if (state.ear === 'unavailable' && state.dictation === 'idle') return { disabled: true, pressed: false, title: UNAVAILABLE[state.reason] ?? 'La voz no está disponible' }
  if (state.dictation === 'connecting' || state.dictation === 'listening') return { disabled: false, pressed: true, title: 'Terminar el dictado' }
  if (state.dictation === 'finishing') return { disabled: true, pressed: true, title: 'Transcribiendo…' }
  return { disabled: false, pressed: false, title: 'Dictar (o di «Narsil»)' }
}

/** The microphone's mute button: pressed while muted; of no use while there is no ear to mute. */
export function muteFor(state) {
  if (state.ear === 'muted') return { disabled: false, pressed: true, title: 'Activar el micrófono' }
  if (state.ear === 'off' || state.ear === 'unavailable') return { disabled: true, pressed: false, title: micFor(state).title }
  return { disabled: false, pressed: false, title: 'Silenciar el micrófono' }
}

/** The note for a voice event, or undefined when it leaves the note as it is. */
export function voiceNote(event) {
  switch (event.type) {
    case 'state':
      if (event.dictation === 'connecting') return 'Conectando con Gemini…'
      if (event.dictation === 'listening') return 'Te escucho…'
      return undefined
    case 'text':
      return `«${event.text}»`
    case 'confirm':
      return 'Oí «Confirmo».'
    case 'error':
      if (event.reason === 'closed') return event.message ? `Gemini cerró la conexión: ${event.message}` : 'Gemini cerró la conexión.'
      return ERRORS[event.reason] ?? 'La voz falló.'
    default:
      return undefined
  }
}

/**
 * The chime for a voice event, or undefined: 'open' as the microphone opens, 'close' as it closes for Gemini to
 * transcribe, 'fail' when a dictation fails. was is the dictation's phase before the event.
 */
export function chimeFor(was, event) {
  const isOpen = was === 'connecting' || was === 'listening'
  if (event.type === 'state') {
    if (was === 'idle' && event.dictation === 'connecting') return 'open'
    if (isOpen && event.dictation === 'finishing') return 'close'
    return undefined
  }
  // A reply nobody gave is no failure: the microphone just closes.
  if (event.type === 'error') return event.reason === 'no-reply' ? 'close' : 'fail'
  return undefined
}

/** The speaker button: pressed while the window's voice is muted, glowing while it reads. */
export function speakerFor({ isMuted, isSpeaking }) {
  if (isMuted) return { pressed: true, speaking: false, title: 'Activar la voz de la ventana' }
  return { pressed: false, speaking: isSpeaking, title: isSpeaking ? 'Callar y silenciar la voz de la ventana' : 'Silenciar la voz de la ventana' }
}

/** The note for a reading that failed. */
export function speechNote(failure) {
  if (failure.error === 'no-key') return 'Falta la clave de Fish Audio: ponla en FISH_API_KEY o en fish-key.txt, junto al hub.'
  return failure.message ? `Fish Audio no pudo leerlo en voz alta: ${failure.message}` : 'Fish Audio no pudo leerlo en voz alta.'
}

/**
 * The note when the model that reads changes, or undefined: was is 'free' or 'paid', the model of the last piece;
 * result is voice.say's answer. A failure without a tier says nothing about which model reads.
 */
export function tierNote(was, result) {
  const tier = result?.tier === 'paid' ? 'paid' : result?.audio ? 'free' : undefined
  if (tier === 'paid' && was !== 'paid') return 'El modelo gratis de Fish Audio no respondió: leo con el de pago.'
  if (tier === 'free' && was === 'paid') return 'Fish Audio vuelve a leer con el modelo gratis.'
  return undefined
}
