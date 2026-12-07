// Narsil grows with the work she sees through, as in narsil-pet: experience for each finished turn, each test run
// that passes and each subagent that finishes, kept across sessions. Pure functions over plain values: register.tsx
// owns the store and the events.

export const XP_KEY = 'xp'

export const XP_GAIN = {
  turn: 10,
  tests: 5,
  agent: 3,
} as const

export type XpReason = keyof typeof XP_GAIN

// Level 1 needs 100 XP to reach level 2, level 2 needs 200 more, and so on.
const PER_LEVEL = 100

export type Level = { level: number; into: number; needed: number }

export function levelOf(xp: number): Level {
  let level = 1
  let left = Math.max(0, Math.floor(xp))
  while (left >= level * PER_LEVEL) {
    left -= level * PER_LEVEL
    level += 1
  }
  return { level, into: left, needed: level * PER_LEVEL }
}

// Narsil grows up in stages: the first level of each, from the hatchling (stage 1) to the grown serpent (stage 5).
export const STAGE_FROM = [1, 5, 10, 20, 35] as const

export function stageOf(level: number): number {
  return STAGE_FROM.filter(from => level >= from).length || 1
}

// A stored value from any version, or none: a whole number of XP.
export function xpOf(stored: unknown): number {
  return typeof stored === 'number' && Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0
}

export type Progress = Level & { total: number; stage: number }

// What the report carries for the window: the total, the level, how far into it, and the stage of her growth.
export function progressOf(xp: number): Progress {
  const total = xpOf(xp)
  const level = levelOf(total)
  return { total, ...level, stage: stageOf(level.level) }
}

// A command that runs a project's tests: narsil-pet's list, with Node's own runner.
const TEST_COMMAND =
  /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test|(?:go|cargo|dotnet|mvn|gradle|gradlew|deno|mix)\s+test|node\s+--test|claude\s+plugin\s+test|python3?\s+-m\s+(?:pytest|unittest)|vitest|jest|pytest|mocha|phpunit|rspec)\b/

export function isTestCommand(command: string): boolean {
  return TEST_COMMAND.test(command)
}
