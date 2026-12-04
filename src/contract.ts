export const RUNTIME_REPORT_TYPE = 'world-foundry.runtime'
export const MIN_PROMPT_LEN = 4
export const MAX_PROMPT_LEN = 400

export type Stage = 'plan' | 'build' | 'verify' | 'repair' | 'save'
export type ProjectStatus = 'running' | 'ready' | 'failed'

export interface GenerationBlock {
  message: string
  resetAt?: string
}

export interface Check {
  id: string
  label: string
  passed: boolean
  detail: string
}

export interface Event {
  stage: Stage
  label: string
  at: string
}

export interface WorldVersion {
  id: string
  number: number
  title: string
  summary: string
  spec: unknown
  html: string
  checks: Check[]
  createdAt: string
  model?: string
  preparedSampleId?: string
  repairReason?: string
}

export interface Project {
  id: string
  prompt: string
  activePrompt?: string
  status: ProjectStatus
  nextStage?: Stage | null
  activeVersionId: string | null
  versions: WorldVersion[]
  events: Event[]
  error?: string
}

export interface Exhibit {
  id: string
  title: string
  summary: string
  prompt: string
  accent: string
  html: string
  checks: Check[]
}
