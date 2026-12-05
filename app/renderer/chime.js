// The microphone's chimes, so you hear when it opens and closes: two short
// notes, rising to open, falling to close, low when a dictation fails. Made
// with Web Audio, no sound files.

/** Each chime's notes: pitch in Hz, start and length in ms. */
export const CHIMES = {
  open: [
    { hz: 660, at: 0, ms: 90 },
    { hz: 990, at: 90, ms: 120 },
  ],
  close: [
    { hz: 990, at: 0, ms: 90 },
    { hz: 660, at: 90, ms: 120 },
  ],
  fail: [
    { hz: 392, at: 0, ms: 140 },
    { hz: 262, at: 150, ms: 220 },
  ],
}

// Quiet enough to sit under the window's voice.
const VOLUME = 0.15

/** Plays a chime on the AudioContext: each note fades in and out, so it does not click. */
export function playChime(context, kind) {
  const notes = CHIMES[kind]
  if (!notes) return
  const start = context.currentTime
  for (const note of notes) {
    const begin = start + note.at / 1000
    const end = begin + note.ms / 1000
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = note.hz
    gain.gain.setValueAtTime(0, begin)
    gain.gain.linearRampToValueAtTime(VOLUME, begin + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(begin)
    oscillator.stop(end)
  }
}
