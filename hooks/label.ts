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
