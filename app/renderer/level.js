// Narsil's level, as narsil-pet counts it: each session keeps her experience in the mod's store and sends it with
// its report. No DOM: app.js draws it.

/** The highest experience any session reports: the store is shared, so the latest gain is the highest. */
export function narsilLevel(sessions) {
  let best
  for (const session of sessions) {
    if (session.xp && (!best || session.xp.total > best.total)) best = session.xp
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
