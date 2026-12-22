// The project record the facilitator keeps in docs/project/, ported from
// narsil-idea: its shape, its human copy and what closing hands to Anduril.
// Pure: no `$`, so every rule here is the same in the hooks and the tests.
import type { Idea, IdeaStatus, Project } from '../../types'

export const PLUGIN = 'narsil-mastermind'
export const DIR = 'docs/project'
export const DATA = `${DIR}/project.json`
export const DOC = `${DIR}/PROJECT.md`
export const IMAGE_FILE = /\.(png|jpe?g|webp)$/i
export const STATUS_MARK: Record<IdeaStatus, string> = { open: '○', chosen: '✓', discarded: '✗' }

export const now = () => new Date().toISOString()
export const newId = () => Math.random().toString(36).slice(2, 8)
export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
export const texts = (value: unknown) => (Array.isArray(value) ? value.map(text).filter(Boolean) : [])
export const extension = (path: string) => (path.match(IMAGE_FILE)?.[1] ?? 'png').toLowerCase().replace('jpeg', 'jpg')
export const toolName = (name: string) => `mcp__${PLUGIN}__${name}`

export function emptyProject(name: string): Project {
  const at = now()
  return { version: 1, name, createdAt: at, updatedAt: at, brief: null, plan: [], ideas: [], nextSteps: [], files: [], concept: null }
}

function list(items: readonly string[], empty: string, numbered = false): string {
  if (items.length === 0) return `_${empty}_`
  return items.map((item, index) => `${numbered ? `${index + 1}.` : '-'} ${item}`).join('\n')
}

function ideaLine(idea: Idea): string {
  const body = idea.status === 'discarded' ? `~~${idea.text}~~` : idea.text
  return `- ${STATUS_MARK[idea.status]} ${body} \`${idea.id}\``
}

export function projectMarkdown(project: Project, withImage: boolean): string {
  const lines = [`# ${project.name}`, '', `_Updated ${project.updatedAt.slice(0, 16).replace('T', ' ')} UTC_`, '', '## Brief']
  const brief = project.brief
  if (brief) {
    lines.push(`**Problem:** ${brief.problem}`, '', `**Goal:** ${brief.goal}`)
    if (brief.audience) lines.push('', `**Audience:** ${brief.audience}`)
    if (brief.constraints.length > 0) lines.push('', '**Constraints:**', list(brief.constraints, ''))
  } else {
    lines.push('_No brief yet._')
  }
  lines.push('', '## Ideas', project.ideas.length > 0 ? project.ideas.map(ideaLine).join('\n') : '_No ideas yet._')
  lines.push('', '## Plan', list(project.plan, 'No plan yet.', true))
  lines.push('', '## Next steps', list(project.nextSteps, 'No next steps yet.'))
  const files = project.files.map(file => `\`${file.path}\`${file.note ? ` — ${file.note}` : ''}`)
  lines.push('', '## Files', list(files, 'No files attached.'))
  if (withImage && project.concept) {
    lines.push('', '## Concept image', `![Concept](${project.concept.file.split('/').pop()})`, '', `Prompt: ${project.concept.prompt}`)
  }
  return lines.join('\n') + '\n'
}

export const missingToClose = (project: Project): string[] => [
  ...(project.plan.length === 0 ? ['a plan'] : []),
  ...(project.nextSteps.length === 0 ? ['next steps'] : []),
]

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

export function listing(parts: string[]): string {
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('')
}

export type TaskKind = 'next step' | 'plan step' | 'idea'
export type OutgoingTask = { key: string; kind: TaskKind; name: string; description: string }

// Anduril takes no longer name: the whole text then goes in the description.
const TASK_NAME_MAX = 200

function named(whole: string, source: string): Pick<OutgoingTask, 'name' | 'description'> {
  if (whole.length <= TASK_NAME_MAX) return { name: whole, description: source }
  const space = whole.lastIndexOf(' ', TASK_NAME_MAX - 1)
  const end = space >= TASK_NAME_MAX / 2 ? space : TASK_NAME_MAX - 1
  return { name: `${whole.slice(0, end)}…`, description: `${whole}\n\n${source}` }
}

// What closing hands to Anduril, most actionable first: the next steps, the plan
// in order, then the open and chosen ideas. Each has a key in sentToAnduril
// (an idea by its id, a step by its text), so closing again sends only what is new.
const IDEA_STATUS = { open: 'abierta', chosen: 'elegida', discarded: 'descartada' } as const

export function tasksFor(project: Project): OutgoingTask[] {
  const of = `del proyecto "${project.name}" (Narsil Mastermind).`
  return [
    ...project.nextSteps.map(step => ({ key: `next:${step}`, kind: 'next step' as const, ...named(step, `Siguiente paso ${of}`) })),
    ...project.plan.map((step, index) => ({
      key: `plan:${step}`,
      kind: 'plan step' as const,
      ...named(step, `Paso ${index + 1} de ${project.plan.length} del plan ${of}`),
    })),
    ...project.ideas
      .filter(entry => entry.status !== 'discarded')
      .map(entry => ({
        key: entry.id,
        kind: 'idea' as const,
        ...named(entry.text, `Idea (${IDEA_STATUS[entry.status]}) ${of}`),
      })),
  ]
}

/** The facilitator's section of the system prompt while the mode is on. */
export function facilitator(project: Project): string {
  const missing = missingToClose(project)
  return [
    'NARSIL MASTERMIND: PROJECT FACILITATOR MODE',
    `The person is shaping the project "${project.name}" with you. Reply in the person's language. Write the record in Spanish: its plan, next steps and ideas become Anduril tasks.`,
    '- Be proactive: propose concrete ideas, alternatives and tradeoffs without waiting to be asked.',
    '- Ask exactly one question at a time, then stop and wait for the answer.',
    '- Before saving, say in one or two lines what you will save; save once the person agrees.',
    '- Work in stages and say when you move on: 1) the brief, 2) ideas, proposed and collected, then chosen or discarded with set_idea_status, 3) a plan of ordered steps built from the chosen ideas, 4) next steps: the few concrete actions that come right after this conversation.',
    '- The project is not finished until a plan and next steps are saved. When the person wants to stop before that, draft both from what is already agreed and ask to save them.',
    '- After each saved decision, check that the next steps still say what comes next, and update them with set_next_steps when they do not.',
    `- To leave the mode call project_mode with action "close". It refuses while the plan or next steps are missing; pass force: true only when the person insists on leaving without them. Closing sends the next steps, the plan steps and the open and chosen ideas to Anduril as tasks of the project "${project.name}", each once; pass sendToAnduril: false only when the person asks not to send them.`,
    missing.length > 0 ? `- Still missing before the project can close: ${missing.join(' and ')}.` : '- The plan and next steps are saved: the project can close.',
    '- Keep the record current only through the Narsil Mastermind project tools (save_brief, save_plan, add_idea, set_idea_status, set_next_steps, attach_file, save_concept_image, get_project). Never edit docs/project/ by hand. The Narsil Mastermind window shows the record live.',
    '- Do not write product code in this mode unless the person explicitly asks for it.',
    '- When the brief is clear and there is no concept image, offer it once as a question that names both steps, for example "¿Genero y descargo la imagen conceptual?". A yes to that question is the person\'s request to generate and download it.',
    'Concept image recipe, only when the person asked for it (in their own words, a yes to your offer, or /idea imagen):',
    '1. Write a concise visual prompt from the brief: subject, materials, style, setting, no text in the image.',
    '2. With Claude in Chrome, open https://gemini.google.com/app in a new tab, type the prompt, send it and wait for the image.',
    '3. Press the image\'s "Download full size" button and find the newest image file in the Downloads folder.',
    '4. Call save_concept_image with that path and the prompt you used.',
    '',
    'Current project record:',
    projectMarkdown(project, false),
  ].join('\n')
}
