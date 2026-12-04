// What a permission asks you to approve, whole, for the window to show and
// read out: a yes approves all of the input, so all of it is shown. A shell
// command alone is shown bare when nothing else in its input changes what it
// does. Undefined when it does not fit (the hub keeps 2000 characters): the
// native prompt then decides, never a voice that heard part of it.
// (The map's labels come from map/classify.ts.)
const MAX_SUMMARY = 2000
const SHELLS = new Set(['Bash', 'PowerShell'])
const HARMLESS_SHELL_KEYS = new Set(['command', 'description', 'timeout', 'run_in_background'])

export function permissionSummary(tool: string, input: unknown): string | undefined {
  const fields = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const isBareShell =
    SHELLS.has(tool) && typeof fields.command === 'string' && Object.keys(fields).every(key => HARMLESS_SHELL_KEYS.has(key))
  const summary = isBareShell ? String(fields.command) : `${tool} ${JSON.stringify(fields)}`
  return summary.length <= MAX_SUMMARY ? summary : undefined
}
