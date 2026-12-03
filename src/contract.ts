export type Stage = 'plan' | 'build' | 'verify' | 'repair' | 'save'
export type ProjectStatus = 'running' | 'ready' | 'failed'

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
  repairReason?: string
}

export interface Project {
  id: string
  prompt: string
  status: ProjectStatus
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
