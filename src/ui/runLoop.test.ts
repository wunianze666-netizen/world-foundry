import { describe, expect, it, vi } from 'vitest'
import type { Project } from '../contract'
import { driveProject, type StepApi } from './runLoop'

function project(status: Project['status'], events = 0): Project {
  return {
    id: 'p1',
    prompt: '测试',
    status,
    activeVersionId: null,
    versions: [],
    events: Array.from({ length: events }, (_, i) => ({ stage: 'build' as const, label: `e${i}`, at: '2026-12-04T00:00:00Z' })),
  }
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}

const noSleep = () => Promise.resolve()

describe('driveProject', () => {
  it('steps sequentially until the project is no longer running', async () => {
    const replies = [project('running', 1), project('running', 2), project('ready', 3)]
    const api: StepApi = { step: vi.fn(async () => replies.shift()!), load: vi.fn() }
    const seen: Project[] = []
    const outcome = await driveProject(api, project('running'), {
      signal: new AbortController().signal,
      onProject: (p) => seen.push(p),
    })
    expect(outcome.kind).toBe('settled')
    expect(outcome.steps).toBe(3)
    expect(seen.map((p) => p.events.length)).toEqual([1, 2, 3])
  })

  it('does not step a project that is not running', async () => {
    const api: StepApi = { step: vi.fn(), load: vi.fn() }
    const outcome = await driveProject(api, project('ready'), { signal: new AbortController().signal, onProject: () => {} })
    expect(outcome.kind).toBe('settled')
    expect(api.step).not.toHaveBeenCalled()
  })

  it('pauses at the step cap instead of looping forever', async () => {
    const api: StepApi = { step: vi.fn(async () => project('running')), load: vi.fn() }
    const outcome = await driveProject(api, project('running'), {
      signal: new AbortController().signal,
      onProject: () => {},
      maxSteps: 8,
    })
    expect(outcome.kind).toBe('paused')
    expect(api.step).toHaveBeenCalledTimes(8)
  })

  it('reloads with backoff on 409 and resumes', async () => {
    const step = vi
      .fn<StepApi['step']>()
      .mockRejectedValueOnce(new HttpError(409))
      .mockResolvedValueOnce(project('ready', 2))
    const load = vi.fn<StepApi['load']>(async () => project('running', 1))
    const sleep = vi.fn(noSleep)
    const outcome = await driveProject({ step, load }, project('running'), {
      signal: new AbortController().signal,
      onProject: () => {},
      sleep,
    })
    expect(outcome.kind).toBe('settled')
    expect(load).toHaveBeenCalledTimes(1)
    expect(sleep).toHaveBeenCalledWith(600, expect.anything())
  })

  it('stops after bounded 409 retries', async () => {
    const step = vi.fn<StepApi['step']>(async () => {
      throw new HttpError(409)
    })
    const load = vi.fn<StepApi['load']>(async () => project('running'))
    await expect(
      driveProject({ step, load }, project('running'), {
        signal: new AbortController().signal,
        onProject: () => {},
        sleep: noSleep,
        maxConflicts: 3,
      }),
    ).rejects.toMatchObject({ status: 409 })
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('a 409 reload that shows the run finished ends the loop', async () => {
    const step = vi.fn<StepApi['step']>().mockRejectedValueOnce(new HttpError(409))
    const load = vi.fn<StepApi['load']>(async () => project('ready', 4))
    const outcome = await driveProject({ step, load }, project('running'), {
      signal: new AbortController().signal,
      onProject: () => {},
      sleep: noSleep,
    })
    expect(outcome).toMatchObject({ kind: 'settled', steps: 0 })
  })

  it('propagates non-conflict errors without retrying', async () => {
    const step = vi.fn<StepApi['step']>(async () => {
      throw new HttpError(500)
    })
    const load = vi.fn<StepApi['load']>()
    await expect(
      driveProject({ step, load }, project('running'), { signal: new AbortController().signal, onProject: () => {} }),
    ).rejects.toMatchObject({ status: 500 })
    expect(load).not.toHaveBeenCalled()
  })

  it('aborts between steps', async () => {
    const controller = new AbortController()
    const step = vi.fn<StepApi['step']>(async () => {
      controller.abort()
      return project('running')
    })
    await expect(
      driveProject({ step, load: vi.fn() }, project('running'), { signal: controller.signal, onProject: () => {} }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(step).toHaveBeenCalledTimes(1)
  })
})
