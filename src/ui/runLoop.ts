import type { Project } from '../contract'

/** Minimal slice of the root `api` used by the step loop (kept narrow so it is testable). */
export interface StepApi {
  step(id: string, signal?: AbortSignal): Promise<Project>
  load(id: string, signal?: AbortSignal): Promise<Project>
}

export interface DriveOptions {
  signal: AbortSignal
  /** Called with every project snapshot the server returns (steps and conflict reloads). */
  onProject(project: Project): void
  /** Hard cap on successful step calls in one drive. */
  maxSteps?: number
  /** Bounded retries for HTTP 409 (another step in flight, e.g. a second tab). */
  maxConflicts?: number
  backoffMs?(attempt: number): number
  sleep?(ms: number, signal: AbortSignal): Promise<void>
}

export type DriveOutcome =
  | { kind: 'settled'; project: Project; steps: number }
  | { kind: 'paused'; project: Project; steps: number }

export const DEFAULT_MAX_STEPS = 8
export const DEFAULT_MAX_CONFLICTS = 4

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

export function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) return undefined
  const status = (error as { status?: unknown }).status
  return typeof status === 'number' ? status : undefined
}

export function isConflict(error: unknown): boolean {
  return statusOf(error) === 409
}

function abortError(): Error {
  const error = new Error('已取消')
  error.name = 'AbortError'
  return error
}

export function defaultBackoff(attempt: number): number {
  return Math.min(4000, 600 * 2 ** Math.max(0, attempt - 1))
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Advances a project one server stage at a time, strictly sequentially, only while
 * `status === 'running'`. Never fabricates progress: every snapshot comes from the server.
 * Throws the underlying error (including AbortError) so the caller decides how to surface it.
 */
export async function driveProject(api: StepApi, initial: Project, options: DriveOptions): Promise<DriveOutcome> {
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS
  const maxConflicts = options.maxConflicts ?? DEFAULT_MAX_CONFLICTS
  const backoff = options.backoffMs ?? defaultBackoff
  const sleep = options.sleep ?? abortableSleep
  const { signal } = options

  let project = initial
  let steps = 0
  let conflicts = 0

  while (project.status === 'running') {
    if (signal.aborted) throw abortError()
    if (steps >= maxSteps) return { kind: 'paused', project, steps }

    try {
      project = await api.step(project.id, signal)
      steps += 1
      conflicts = 0
      options.onProject(project)
    } catch (error) {
      if (signal.aborted || isAbortError(error)) throw error
      if (!isConflict(error) || conflicts >= maxConflicts) throw error
      conflicts += 1
      await sleep(backoff(conflicts), signal)
      project = await api.load(project.id, signal)
      options.onProject(project)
    }
  }

  return { kind: 'settled', project, steps }
}
