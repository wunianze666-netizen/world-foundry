import type { Ai, D1Database, ExecutionContext } from '@cloudflare/workers-types'
import type { ProjectStatus, Stage } from '../src/contract'

export interface AssetsFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>
}

export interface Env {
  DB: D1Database
  AI?: Ai
  ASSETS?: AssetsFetcher
  AI_MODEL?: string
  AI_PLAN_MODEL?: string
  DAILY_MODEL_QUOTA?: string
  PER_USER_HOURLY_QUOTA?: string
  PER_IP_HOURLY_QUOTA?: string
  PER_USER_HOURLY_STEPS?: string
  SESSION_SECRET?: string
  REQUIRE_SIGNED_SESSION?: string
}

export type WorkerExecutionContext = ExecutionContext

export interface ProjectRow {
  id: string
  owner_id: string
  prompt: string
  active_prompt: string
  status: ProjectStatus
  next_stage: Stage | null
  active_version_id: string | null
  pending_version_id: string | null
  plan_json: string | null
  draft_spec_json: string | null
  draft_model: string | null
  pending_repair_reason: string | null
  last_failed_checks_json: string | null
  repair_attempts: number
  error: string | null
  stage_lock_token: string | null
  stage_lock_until: number | null
  created_at: string
  updated_at: string
}

export interface WorldVersionRow {
  id: string
  project_id: string
  number: number
  title: string
  summary: string
  spec_json: string
  html: string
  checks_json: string
  passed: number
  model: string | null
  repair_reason: string | null
  created_at: string
}

export interface ProjectEventRow {
  id: number
  project_id: string
  stage: Stage
  label: string
  at: string
}
