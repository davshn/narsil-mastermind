// Narsil at the map's core, as narsil-pet draws her (narsil/sprite.js): which mood she acts out and where her
// drawing stands. No DOM: app.js draws her.

const MOODS = ['greeting', 'idle', 'thinking', 'talking', 'reading', 'searching', 'writing', 'running', 'asking', 'scared', 'celebrating', 'failed']

/** The mood of the session shown, as its mod reports it; with none, she floats idle. */
export const moodOf = session => (MOODS.includes(session?.mood) ? session.mood : 'idle')

/** How long each celebration of her growth shows, as in narsil-pet. */
export const MILESTONE_MS = { level: 6000, grew: 9000 }

// The sprite's drawing (viewBox 0 -14 150 134): her middle, and how tall she stands in it.
const SPRITE = { top: -14, width: 150, height: 134, centerX: 44, centerY: 60, tall: 116 }
/** How tall she stands in the core, in the map's units: as tall as her picture stood there before. */
const TALL_IN_CORE = 96

/** Her sprite's box in the map's units: her middle on the core's center. */
export function spriteBox(core) {
  const scale = TALL_IN_CORE / SPRITE.tall
  return {
    x: core.x - SPRITE.centerX * scale,
    y: core.y - (SPRITE.centerY - SPRITE.top) * scale,
    width: SPRITE.width * scale,
    height: SPRITE.height * scale,
  }
}
