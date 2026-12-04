// The short label a tool call shows on the work map. It comes only from
// fields that say where or why, never what: a path's last name, the model's
// own description, a URL's host. Commands, contents, patterns and queries
// never leave the session.
const MAX_LABEL = 80

const PATH_KEYS = ['file_path', 'notebook_path', 'path'] as const

function lastName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? ''
}

function host(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

export function toolLabel(input: Readonly<Record<string, unknown>>): string {
  const label = pick(input)
  return label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL)
}

// What a permission asks you to approve, whole, for the window to show and
// read out: a yes approves all of the input, so all of it is shown. A shell
// command alone is shown bare when nothing else in its input changes what it
// does. Undefined when it does not fit (the hub keeps 2000 characters): the
// native prompt then decides, never a voice that heard part of it.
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

function pick(input: Readonly<Record<string, unknown>>): string {
  const tool = String(input.tool ?? '')
  if (tool.startsWith('mcp__')) return ''
  if (typeof input.description === 'string' && (tool === 'Bash' || tool === 'Agent' || tool === 'Task')) return input.description
  if (typeof input.url === 'string') return host(input.url)
  for (const key of PATH_KEYS) {
    const value = input[key]
    if (typeof value === 'string' && value) return lastName(value)
  }
  return ''
}
