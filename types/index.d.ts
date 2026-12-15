// The project record the facilitator keeps in docs/project/project.json (ported
// from narsil-idea), and the mode the mod keeps in $.state across reloads.
export type IdeaStatus = 'open' | 'chosen' | 'discarded'

export type Idea = { id: string; text: string; status: IdeaStatus }

export type Brief = {
  problem: string
  goal: string
  audience: string
  constraints: string[]
}

export type AttachedFile = { path: string; note: string }

export type ConceptImage = { file: string; prompt: string }

export type Project = {
  version: 1
  name: string
  createdAt: string
  updatedAt: string
  brief: Brief | null
  plan: string[]
  ideas: Idea[]
  nextSteps: string[]
  files: AttachedFile[]
  concept: ConceptImage | null
  /** What closing already sent to Anduril (an idea by its id, a step as next:<text> or plan:<text>), so it never sends it twice. */
  sentToAnduril?: string[]
  /** When the project was last closed; the window shows no closed project, and opening it again clears this. */
  closedAt?: string
}

export type IdeaSession = {
  isActive: boolean
  project: Project | null
}

/** The orchestrator's mode, and whether this session was started with a brief. */
export type BossSession = {
  isOrchestrator: boolean
  isProjectSession: boolean
}

/** A step of the conversation's task list, as update_plan set it, and who runs it. */
export type StepStatus = 'pending' | 'in_progress' | 'completed'
export type StepRunner = 'main' | 'session' | 'subagent'
export type WorkStep = { text: string; status: StepStatus; runner: StepRunner; by?: string }

/** What the window's Plan and Warnings show for this session: its task list and Claude's own warnings. */
export type WorkSession = {
  steps: WorkStep[]
  notes: string[]
}

/**
 * An idea Claude proposed, waiting for the owner in the window's Ideas: project names another repository's folder than
 * the conversation's, and error says why Anduril refused an approval.
 */
export type Proposal = { id: string; name: string; description: string; project?: string; error?: string }

/** The ideas waiting for the owner. */
export type ProposalsSession = {
  proposals: Proposal[]
}

/** A file the session wrote (Write, Edit, MultiEdit, NotebookEdit) or sent you (SendUserFile), and when. */
export type SessionFile = { path: string; at: number; via: 'written' | 'sent' }

/** The files the window's Archivos lists for this session, the newest first. */
export type FilesSession = {
  files: SessionFile[]
}

declare module 'claude-code' {
  interface PluginState {
    'narsil-mastermind': { idea: Shaped<IdeaSession>; boss: Shaped<BossSession>; work: Shaped<WorkSession>; proposals: Shaped<ProposalsSession>; files: Shaped<FilesSession> }
  }
}
