import type { GenerationBlock, Project } from './contract'

interface Health {
  ok: boolean
  generation: boolean
  newRunBlocked?: GenerationBlock
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly resetAt?: string) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, signal?: AbortSignal, body?: object): Promise<T> {
  // A model stage may consume up to 45 seconds on the Worker. Other routes
  // should release the interface sooner if the connection stops responding.
  const deadline = AbortSignal.timeout(path.endsWith('/step') ? 60_000 : 12_000)
  const response = await fetch('/api' + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new ApiError('服务暂时不可用，请稍后重试。', response.status)
  }
  if (!response.ok) {
    const payload: { error?: unknown; resetAt?: unknown } = await response.json()
    const message = typeof payload.error === 'string' ? payload.error : '请求失败，请稍后重试。'
    const resetAt = typeof payload.resetAt === 'string' ? payload.resetAt : undefined
    throw new ApiError(message, response.status, resetAt)
  }

  return response.json() as Promise<T>
}

function projectPath(id: string): string {
  return '/projects/' + encodeURIComponent(id)
}

export const api = {
  health(signal?: AbortSignal): Promise<Health> {
    return request('/health', signal)
  },

  async create(prompt: string, signal?: AbortSignal): Promise<Project> {
    const result = await request<{ project: Project }>('/projects', signal, { prompt })
    return result.project
  },

  async saveSample(sampleId: string, signal?: AbortSignal): Promise<Project> {
    const result = await request<{ project: Project }>('/projects', signal, { sampleId })
    return result.project
  },

  async load(id: string, signal?: AbortSignal): Promise<Project> {
    const result = await request<{ project: Project }>(projectPath(id), signal)
    return result.project
  },

  async step(id: string, signal?: AbortSignal): Promise<Project> {
    const result = await request<{ project: Project }>(projectPath(id) + '/step', signal, {})
    return result.project
  },

  async revise(id: string, prompt: string, signal?: AbortSignal): Promise<Project> {
    const result = await request<{ project: Project }>(projectPath(id) + '/step', signal, { prompt })
    return result.project
  },

  async restore(id: string, versionId: string, signal?: AbortSignal): Promise<Project> {
    const result = await request<{ project: Project }>(projectPath(id) + '/restore', signal, { versionId })
    return result.project
  },
}
