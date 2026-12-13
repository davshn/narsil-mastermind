// Narsil's level, as narsil-pet counts it: each session keeps her experience in the mod's store and sends it with
// its report. No DOM: app.js draws it.

const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max

// The experience as the hub shapes it (hub/registry.mjs), checked again here: its numbers go into Narsil's drawing.
function experienceOf(xp) {
  if (!xp || typeof xp !== 'object') return undefined
  const { total, level, into, needed, stage } = xp
  const isShaped = whole(total, 0, 1e12) && whole(level, 1, 1e6) && whole(into, 0, 1e9) && whole(needed, 100, 1e9) && whole(stage, 1, 5)
  return isShaped ? { total, level, into, needed, stage } : undefined
}

/** The highest experience any session reports: the store is shared, so the latest gain is the highest. */
export function narsilLevel(sessions) {
  let best
  for (const session of sessions) {
    const xp = experienceOf(session.xp)
    if (xp && (!best || xp.total > best.total)) best = xp
  }
  return best
}

/** "⭐ Nivel 3 · 120/300 XP". */
export const levelText = xp => `⭐ Nivel ${xp.level} · ${xp.into}/${xp.needed} XP`

/**
 * What to celebrate between two readings, as narsil-pet's sprite draws it (kind, level, stage) and with what a reader
 * hears: a new stage of her growth, or a new level; nothing on the first reading.
 */
export function celebrationOf(before, after) {
  if (!before || !after || after.level <= before.level) return undefined
  const { level, stage } = after
  return stage > before.stage
    ? { kind: 'grew', level, stage, text: `¡Narsil ha crecido! Nivel ${level}, etapa ${stage} de 5 🌊` }
    : { kind: 'level', level, stage, text: `¡Narsil ha subido al nivel ${level}! ⭐` }
}
