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

// What a permission asks you to approve, for the window to show and read out.
// Unlike the map's label it names the very thing: the command, the file, the URL.
const MAX_SUMMARY = 2000

export function permissionSummary(tool: string, input: unknown): string {
  const fields = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  for (const key of ['command', 'file_path', 'notebook_path', 'url', 'path', 'description'] as const) {
    const value = fields[key]
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, MAX_SUMMARY)
  }
  return (tool + ' ' + JSON.stringify(fields)).slice(0, MAX_SUMMARY)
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
