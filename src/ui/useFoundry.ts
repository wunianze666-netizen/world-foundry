import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../client'
import type { GenerationBlock, Project } from '../contract'
import { quotaMessage } from './format'
import { driveProject, isAbortError, isConflict, statusOf } from './runLoop'

const STORAGE_KEY = 'world-foundry:last-project-id'
const RETURN_KEY = 'world-foundry:project-before-sample'

export type Activity = 'load' | 'create' | 'sample' | 'revise' | 'drive' | 'restore'

type Action =
  | { kind: 'load'; id: string; hold?: boolean }
  | { kind: 'sample'; sampleId: string }
  | { kind: 'create'; prompt: string }
  | { kind: 'revise'; prompt: string }
  | { kind: 'drive' }
  | { kind: 'restore'; versionId: string }

export interface FoundryError {
  message: string
  retry: Action | null
}

/** `null` = unknown (health unreachable); generation attempts are still allowed and will report errors. */
export type Generation = boolean | null

function remember(id: string, key = STORAGE_KEY): void {
  try {
    window.localStorage.setItem(key, id)
  } catch {
    /* storage unavailable: resume simply won't work */
  }
}

function recall(key = STORAGE_KEY): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function forget(key = STORAGE_KEY): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

function messageOf(error: unknown): string {
  if (error instanceof ApiError && error.resetAt) return quotaMessage(error.message, error.resetAt)
  if (error instanceof Error && error.name === 'TimeoutError') {
    return '请求超时。已保留当前展品，可以重试。'
  }
  if (error instanceof TypeError) return '网络连接中断，请检查网络后重试。'
  if (error instanceof Error && error.message) return error.message
  return '发生未知错误，请重试。'
}

export interface Foundry {
  project: Project | null
  busy: boolean
  booting: boolean
  activity: Activity | null
  error: FoundryError | null
  notice: string | null
  generation: Generation
  healthChecked: boolean
  newRunBlocked: GenerationBlock | null
  /** Project is still `running` server-side but no loop is active (step cap reached or error). */
  stalled: boolean
  create(prompt: string): void
  saveSample(sampleId: string): void
  previousProjectId: string | null
  returnToPrevious(): void
  revise(prompt: string): void
  resume(): void
  restore(versionId: string): void
  retry(): void
  dismissError(): void
  dismissNotice(): void
}

export function useFoundry(): Foundry {
  const [project, setProject] = useState<Project | null>(null)
  const [previousProjectId, setPreviousProjectId] = useState(() => recall(RETURN_KEY))
  const [activity, setActivity] = useState<Activity | null>(null)
  const [booting, setBooting] = useState(true)
  const [error, setError] = useState<FoundryError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [generation, setGeneration] = useState<Generation>(null)
  const [healthChecked, setHealthChecked] = useState(false)
  const [newRunBlocked, setNewRunBlocked] = useState<GenerationBlock | null>(null)

  const controllerRef = useRef<AbortController | null>(null)
  const projectRef = useRef<Project | null>(null)

  const accept = useCallback((next: Project) => {
    projectRef.current = next
    setProject(next)
    remember(next.id)
  }, [])

  const perform = useCallback(
    async (action: Action) => {
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      const { signal } = controller

      setError(null)
      setNotice(null)
      setActivity(action.kind)
      if (action.kind !== 'load') setBooting(false)

      // Once the server has accepted a create/revise, retrying must never resubmit it.
      let accepted = false

      try {
        let next: Project
        const currentId = projectRef.current?.id

        switch (action.kind) {
          case 'load': {
            try {
              next = await api.load(action.id, signal)
            } catch (loadError) {
              const status = statusOf(loadError)
              if (status === 401 || status === 403 || status === 404) {
                if (action.hold) {
                  forget(RETURN_KEY)
                  setPreviousProjectId(null)
                  setNotice('上一件作品在当前会话中已不可访问。')
                } else {
                  forget()
                }
                return
              }
              throw loadError
            }
            break
          }
          case 'create':
            next = await api.create(action.prompt, signal)
            break
          case 'sample':
            next = await api.saveSample(action.sampleId, signal)
            if (currentId && (!projectRef.current?.versions[0]?.preparedSampleId
              || projectRef.current.versions.some(version => Boolean(version.model)))) {
              remember(currentId, RETURN_KEY)
              setPreviousProjectId(currentId)
            }
            break
          case 'revise': {
            if (!currentId) throw new Error('还没有可修改的作品，请先铸造一个新世界。')
            try {
              next = await api.revise(currentId, action.prompt, signal)
            } catch (reviseError) {
              if (!isConflict(reviseError)) throw reviseError
              next = await api.load(currentId, signal)
              if (next.status !== 'running') throw reviseError
              setNotice('上一轮铸造仍在进行，已接续它；完成后可再提交修改。')
            }
            break
          }
          case 'drive': {
            if (!currentId) return
            next = await api.load(currentId, signal)
            break
          }
          case 'restore': {
            if (!currentId) return
            next = await api.restore(currentId, action.versionId, signal)
            break
          }
        }

        accepted = true
        accept(next)

        if (next.status === 'running' && !(action.kind === 'load' && action.hold)) {
          setActivity('drive')
          const outcome = await driveProject(api, next, { signal, onProject: accept })
          if (outcome.kind === 'paused') {
            setNotice(`已连续推进 ${outcome.steps} 个阶段仍未完成，可点击“继续铸造”接着推进。`)
          } else if (outcome.project.status === 'failed') {
            setError({
              message: outcome.project.error ?? '本轮作品未通过检验。',
              retry: { kind: 'revise', prompt: outcome.project.activePrompt ?? outcome.project.prompt },
            })
          }
        }
      } catch (caught) {
        if (signal.aborted || isAbortError(caught)) return
        let retry: Action | null = accepted || action.kind === 'drive' ? { kind: 'drive' } : action
        const current = projectRef.current
        const uncertain = caught instanceof TypeError
          || (caught instanceof Error && caught.name === 'TimeoutError')
          || (statusOf(caught) ?? 0) >= 500
        if (retry.kind === 'drive' && current && uncertain) {
          const refreshed = await api.load(current.id, signal).catch(() => null)
          if (signal.aborted) return
          if (refreshed) {
            accept(refreshed)
            if (refreshed.status === 'ready') return
            if (refreshed.status === 'failed') {
              retry = { kind: 'revise', prompt: refreshed.activePrompt ?? refreshed.prompt }
            }
          }
        }
        setError({ message: messageOf(caught), retry })
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null
          setActivity(null)
          if (action.kind === 'load') setBooting(false)
        }
      }
    },
    [accept],
  )

  // Recheck after a run and at the advertised reset. GET health never calls a model.
  useEffect(() => {
    if (activity !== null) return
    const controller = new AbortController()
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    async function probe() {
      try {
        const health = await api.health(controller.signal)
        if (controller.signal.aborted) return
        setGeneration(health.generation)
        setNewRunBlocked(health.newRunBlocked ?? null)
        const nextReset = Date.parse(health.newRunBlocked?.resetAt ?? '')
        if (Number.isFinite(nextReset)) {
          resetTimer = setTimeout(probe, Math.max(30_000, nextReset - Date.now() + 800))
        }
      } catch (error) {
        if (controller.signal.aborted) return
        setGeneration(statusOf(error) === 503 ? false : null)
        setNewRunBlocked(null)
        resetTimer = setTimeout(probe, 60_000)
      } finally {
        if (!controller.signal.aborted) setHealthChecked(true)
      }
    }

    void probe()
    return () => {
      controller.abort()
      if (resetTimer !== undefined) clearTimeout(resetTimer)
    }
  }, [activity])

  // Resume the latest project (ownership enforced by the server's signed cookie).
  useEffect(() => {
    const id = recall()
    if (id) void perform({ kind: 'load', id })
    else setBooting(false)
    return () => {
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [perform])

  const busy = activity !== null

  return {
    project,
    busy,
    booting,
    activity,
    error,
    notice,
    generation,
    healthChecked,
    newRunBlocked,
    stalled: !busy && project?.status === 'running',
    create: (prompt) => void perform({ kind: 'create', prompt }),
    saveSample: sampleId => void perform({ kind: 'sample', sampleId }),
    previousProjectId,
    returnToPrevious: () => {
      if (previousProjectId) void perform({ kind: 'load', id: previousProjectId, hold: true })
    },
    revise: (prompt) => void perform({ kind: 'revise', prompt }),
    resume: () => void perform({ kind: 'drive' }),
    restore: (versionId) => void perform({ kind: 'restore', versionId }),
    retry: () => {
      if (error?.retry) void perform(error.retry)
    },
    dismissError: () => setError(null),
    dismissNotice: () => setNotice(null),
  }
}
