// Narsil's moods, ported from narsil-pet (hooks/words.ts, hooks/register.tsx): what Claude does sets what she acts
// out in the window. Pure functions: register.tsx follows the session's events and reports the mood.

export const MOODS = [
  'greeting',
  'idle',
  'thinking',
  'talking',
  'reading',
  'searching',
  'writing',
  'running',
  'asking',
  'scared',
  'celebrating',
  'failed',
] as const

export type Mood = (typeof MOODS)[number]

// Tools that stop and wait for the person.
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])

const MOOD_BY_TOOL: Record<string, Mood> = {
  Read: 'reading',
  NotebookRead: 'reading',
  Grep: 'searching',
  Glob: 'searching',
  WebSearch: 'searching',
  WebFetch: 'searching',
  ToolSearch: 'searching',
  Edit: 'writing',
  MultiEdit: 'writing',
  Write: 'writing',
  NotebookEdit: 'writing',
  Bash: 'running',
  PowerShell: 'running',
  Agent: 'thinking',
  Task: 'thinking',
}

// The main conversation's task list: keeping it is no work she acts out.
const QUIET_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'mcp__ccd_turn__update_plan', 'mcp__ccd_turn__wrap_up'])

export const isAskingTool = (tool: string): boolean => ASKING_TOOLS.has(tool)

export const isQuietTool = (tool: string): boolean => QUIET_TOOLS.has(tool)

export function toolMood(tool: string): Mood {
  return ASKING_TOOLS.has(tool) ? 'asking' : (MOOD_BY_TOOL[tool] ?? 'running')
}

// How a turn of the main conversation ended: `isAsked`, it left you a question (wrap_up's); `background`, the
// background tasks still running as it stopped.
export function endMood(reason: string, { isAsked, background }: { isAsked: boolean; background: number }): Mood {
  if (reason === 'answer') return isAsked ? 'asking' : background > 0 ? 'running' : 'celebrating'
  return reason === 'aborted' ? 'idle' : 'failed'
}
