import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Ai, D1Database } from '@cloudflare/workers-types'
import { describe, expect, it } from 'vitest'
import type { Project } from '../../src/contract'
import { fireflyPostSpec, tideClockSpec } from '../../src/engine/exhibits'
import type { WorldPlan } from '../../src/engine/schema'
import { DEFAULT_AI_MODEL, runPlanCall } from '../ai'
import { handleApiRequest } from '../app'
import { commitVerifyStage, getProjectRowForOwner } from '../db'
import workerEntry from '../index'
import type { Env, WorkerExecutionContext } from '../types'

const MIGRATION_SQL = readFileSync(
  resolve(process.cwd(), 'migrations/0001_init.sql'),
  'utf8',
)

/**
 * Real SQLite-backed D1Database adapter using Node 24's built-in node:sqlite,
 * executing the exact migrations/0001_init.sql schema.
 */
function createTestD1(): { db: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON;')
  sqlite.exec(MIGRATION_SQL)

  const makeStatement = (sql: string, boundParams: unknown[] = []) => {
    const stmt = {
      bind(...values: unknown[]) {
        return makeStatement(sql, values)
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const prepared = sqlite.prepare(sql)
        const row = prepared.get(...(boundParams as never[])) as Record<string, unknown> | undefined
        if (!row) return null
        if (colName) return (row[colName] as T) ?? null
        return row as T
      },
      async all<T = Record<string, unknown>>() {
        const prepared = sqlite.prepare(sql)
        const rows = prepared.all(...(boundParams as never[])) as T[]
        return {
          results: rows,
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: rows.length,
            rows_written: 0,
            last_row_id: 0,
            changed_db: false,
            changes: 0,
          },
        }
      },
      run() {
        const prepared = sqlite.prepare(sql)
        const info = prepared.run(...(boundParams as never[]))
        return {
          results: [],
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: 0,
            rows_written: Number(info.changes ?? 0),
            last_row_id: Number(info.lastInsertRowid ?? 0),
            changed_db: Number(info.changes ?? 0) > 0,
            changes: Number(info.changes ?? 0),
          },
        }
      },
      async raw() {
        return []
      },
    }
    return stmt
  }

  const db = {
    prepare(sql: string) {
      return makeStatement(sql, [])
    },
    async batch(statements: { run: () => unknown }[]) {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.run())
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
    async exec(sql: string) {
      sqlite.exec(sql)
      return { count: 1, duration: 0 }
    },
    withSession() {
      return db
    },
    async dump() {
      return new ArrayBuffer(0)
    },
  } as unknown as D1Database

  return { db, sqlite }
}

interface RecordedAiCall {
  model: string
  input: Record<string, unknown>
}

function createScriptedAi(outputs: unknown[]): { ai: Ai; calls: RecordedAiCall[] } {
  const calls: RecordedAiCall[] = []
  let idx = 0
  const ai = {
    async run(model: string, input: Record<string, unknown>) {
      calls.push({ model, input })
      const next = outputs[idx++]
      if (next instanceof Error) throw next
      return { response: typeof next === 'string' ? next : JSON.stringify(next) }
    },
  } as unknown as Ai
  return { ai, calls }
}

const samplePlan: WorldPlan = {
  title: '萤火邮局测试版',
  summary: '三次投递点亮三扇窗灯，第四次收灯归零。',
  atmosphere: 'nocturne',
  palette: fireflyPostSpec.palette,
  primaryMechanic: '主按钮累加投递次数至3并在第4次重置归零',
  controlsPlan: ['放飞萤火信使按钮', '灯晕亮度滑块'],
  visualLayers: ['夜空与松林', '三扇可点亮窗灯', '沿路径飞行的萤火信使'],
  verificationGoals: ['三次投递分别亮起三扇窗', '第四次归零'],
}

const sampleTidePlan: WorldPlan = {
  title: '潮汐钟修订版',
  summary: '滑动潮位露出四层潮间带。',
  atmosphere: 'coastal',
  palette: tideClockSpec.palette,
  primaryMechanic: '潮汐滑块驱动水面与四层潮间带阈值显露',
  controlsPlan: ['潮汐滑块', '天文大潮开关'],
  visualLayers: ['海湾天色与潮汐钟盘', '四层潮间带礁石与生物', '移动的三层半透明海水'],
  verificationGoals: ['高潮淹没潮间带', '低潮显露全部四层细节'],
}

function extractCookiePair(setCookie: string | null): string {
  if (!setCookie) throw new Error('Expected Set-Cookie header')
  return setCookie.split(';')[0]
}

async function apiJson<T = Record<string, unknown>>(
  env: Env,
  path: string,
  options: {
    method?: string
    body?: unknown
    cookie?: string
    https?: boolean
    ip?: string
  } = {},
): Promise<{ status: number; data: T; headers: Headers }> {
  const origin = options.https ? 'https://world-foundry.example' : 'http://127.0.0.1:8787'
  const headers = new Headers()
  if (options.cookie) headers.set('Cookie', options.cookie)
  if (options.ip) headers.set('CF-Connecting-IP', options.ip)
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  const req = new Request(`${origin}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  })
  const res = await handleApiRequest(req, env)
  const data = (await res.json()) as T
  return { status: res.status, data, headers: res.headers }
}

describe('World Foundry Worker API', () => {
  it('accepts the Gemma chat completion envelope and a concise visual planning note', async () => {
    const { db } = createTestD1()
    const model = '@cf/google/gemma-4-26b-a4b-it'
    const calls: Record<string, unknown>[] = []
    const ai = {
      async run(_model: string, input: Record<string, unknown>) {
        calls.push(input)
        return {
          choices: [{ message: { content: JSON.stringify({
            ...samplePlan, visualLayers: ['窗灯逐一点亮的海边邮局'],
          }) } }],
        }
      },
    } as unknown as Ai
    const response = await runPlanCall({ DB: db, AI: ai, AI_PLAN_MODEL: model }, '制作一间夜里亮灯的邮局')
    expect(response.model).toBe(model)
    expect(response.plan.visualLayers).toEqual(['窗灯逐一点亮的海边邮局'])
    expect(calls[0]).toMatchObject({
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_schema', json_schema: { name: 'world_foundry', schema: { type: 'object' } } },
    })
  })

  it('bounds streamed request bodies and rejects cross-site or non-JSON writes', async () => {
    const { db } = createTestD1()
    const { ai } = createScriptedAi([])
    const env: Env = { DB: db, AI: ai }
    const target = 'https://world-foundry.example/api/projects'
    const crossSite = await handleApiRequest(new Request(target, {
      method: 'POST',
      headers: { Origin: 'https://untrusted.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '制作一个沙丘观测站' }),
    }), env)
    expect(crossSite.status).toBe(403)
    const plain = await handleApiRequest(new Request(target, {
      method: 'POST',
      body: JSON.stringify({ prompt: '制作一个沙丘观测站' }),
    }), env)
    expect(plain.status).toBe(415)
    const oversized = await handleApiRequest(new Request(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '雨'.repeat(6000) }),
    }), env)
    expect(oversized.status).toBe(413)
  })

  it('keeps version, evidence and project stage atomic if an evidence write fails', async () => {
    const { db, sqlite } = createTestD1()
    const { ai } = createScriptedAi([])
    const created = await apiJson<{ project: Project }>({ DB: db, AI: ai }, '/api/projects', {
      method: 'POST', body: { prompt: '做一座可以操作的灯塔' },
    })
    expect(created.status).toBe(201)
    const owner = extractCookiePair(created.headers.get('Set-Cookie')).split('=')[1]
    const projectId = created.data.project.id
    sqlite.prepare("UPDATE projects SET next_stage = 'verify', stage_lock_token = 'current' WHERE id = ?")
      .run(projectId)
    const project = await getProjectRowForOwner(db, projectId, owner)
    expect(project).not.toBeNull()
    const artifact = {
      title: '灯塔', summary: '校验结果', spec: {}, html: '',
      checks: [{ id: 'scene', label: '场景检验', passed: false, detail: '缺少交互' }],
      passed: false, model: null, repairReason: null, summaryLine: '校验失败',
    }
    await commitVerifyStage(db, project!, 'stale', artifact)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM world_versions').get()?.n).toBe(0)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM project_events').get()?.n).toBe(0)

    sqlite.exec("CREATE TRIGGER fail_event BEFORE INSERT ON project_events BEGIN SELECT RAISE(ABORT, 'evidence failure'); END;")
    await expect(commitVerifyStage(db, project!, 'current', artifact)).rejects.toThrow('evidence failure')
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM world_versions').get()?.n).toBe(0)
    expect(sqlite.prepare('SELECT next_stage FROM projects WHERE id = ?').get(projectId)?.next_stage).toBe('verify')

    sqlite.exec('DROP TRIGGER fail_event')
    await commitVerifyStage(db, project!, 'current', artifact)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM world_versions').get()?.n).toBe(1)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM project_events').get()?.n).toBe(1)
    expect(sqlite.prepare('SELECT next_stage FROM projects WHERE id = ?').get(projectId)?.next_stage).toBe('repair')
  })

  it('reports generation: false when AI is unconfigured and returns explicit 503 with no fake live success', async () => {
    const { db } = createTestD1()
    const env: Env = { DB: db }

    const health = await apiJson<{ ok: boolean; generation: boolean }>(env, '/api/health')
    expect(health.status).toBe(200)
    expect(health.data).toEqual({ ok: true, generation: false })

    const created = await apiJson<{ error: string }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '做一座会退潮的海边潮汐钟' },
    })
    expect(created.status).toBe(503)
    expect(created.data.error).toContain('馆藏示例')
  })

  it('runs separate Llama 3.3 plan and build calls, persists in D1, enforces anonymous cookie ownership, and supports reload', async () => {
    const { db } = createTestD1()
    const { ai, calls } = createScriptedAi([samplePlan, fireflyPostSpec])
    const env: Env = { DB: db, AI: ai, SESSION_SECRET: 'test-hmac-secret' }

    const health = await apiJson<{ ok: boolean; generation: boolean }>(env, '/api/health')
    expect(health.status).toBe(200)
    expect(health.data).toEqual({ ok: true, generation: true })

    // Create project over HTTPS -> verify HttpOnly, SameSite=Lax, Secure cookie
    const createRes = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '深夜森林里的萤火邮局，三次投递亮三灯，第四次归零' },
      https: true,
    })
    expect(createRes.status).toBe(201)
    const setCookie = createRes.headers.get('Set-Cookie')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Secure')
    const cookie = extractCookiePair(setCookie)

    const projectId = createRes.data.project.id
    expect(createRes.data.project.status).toBe('running')
    expect(createRes.data.project.events).toHaveLength(0)

    // Owner isolation checks
    const noCookieRead = await apiJson<{ error: string }>(env, `/api/projects/${projectId}`)
    expect(noCookieRead.status).toBe(401)
    const wrongOwnerRead = await apiJson<{ error: string }>(env, `/api/projects/${projectId}`, {
      cookie: 'wf_anon=0123456789abcdef0123456789abcdef0123456789abcdef.bad',
    })
    expect(wrongOwnerRead.status).toBe(401)

    // Step 1: plan
    const stepPlan = await apiJson<{ project: Project }>(env, `/api/projects/${projectId}/step`, {
      method: 'POST',
      cookie,
    })
    expect(stepPlan.status).toBe(200)
    expect(stepPlan.data.project.status).toBe('running')
    expect(stepPlan.data.project.events.map((e) => e.stage)).toEqual(['plan'])
    expect(calls).toHaveLength(1)
    expect(calls[0].model).toBe(DEFAULT_AI_MODEL)
    expect(calls[0].input.response_format).toMatchObject({
      type: 'json_schema',
      json_schema: { required: expect.arrayContaining(['summary', 'palette', 'primaryMechanic']) },
    })

    // Step 2: build (separate AI call!)
    const stepBuild = await apiJson<{ project: Project }>(env, `/api/projects/${projectId}/step`, {
      method: 'POST',
      cookie,
    })
    expect(stepBuild.status).toBe(200)
    expect(stepBuild.data.project.events.map((e) => e.stage)).toEqual(['plan', 'build'])
    expect(calls).toHaveLength(2)

    // Step 3: verify (server-side checks, no AI call)
    const stepVerify = await apiJson<{ project: Project }>(env, `/api/projects/${projectId}/step`, {
      method: 'POST',
      cookie,
    })
    expect(stepVerify.status).toBe(200)
    expect(calls).toHaveLength(2)
    expect(stepVerify.data.project.versions).toHaveLength(1)
    expect(stepVerify.data.project.versions[0].checks.every((c) => c.passed)).toBe(true)
    // Not activated yet until save stage completes
    expect(stepVerify.data.project.activeVersionId).toBeNull()

    // Step 4: save -> activates v1
    const stepSave = await apiJson<{ project: Project }>(env, `/api/projects/${projectId}/step`, {
      method: 'POST',
      cookie,
    })
    expect(stepSave.status).toBe(200)
    expect(stepSave.data.project.status).toBe('ready')
    expect(stepSave.data.project.activeVersionId).toBe(stepSave.data.project.versions[0].id)
    expect(stepSave.data.project.events.map((e) => e.stage)).toEqual([
      'plan',
      'build',
      'verify',
      'save',
    ])

    // Guarded transition: extra step without prompt returns 409
    const extraStep = await apiJson<{ error: string }>(env, `/api/projects/${projectId}/step`, {
      method: 'POST',
      cookie,
    })
    expect(extraStep.status).toBe(409)

    // Reload from D1
    const reloaded = await apiJson<{ project: Project }>(env, `/api/projects/${projectId}`, {
      cookie,
    })
    expect(reloaded.status).toBe(200)
    expect(reloaded.data.project.activeVersionId).toBe(stepSave.data.project.activeVersionId)
    expect(reloaded.data.project.versions[0].html).toContain('Content-Security-Policy')
  })

  it('preserves failed version as evidence, performs one automatic repair using failed checks, and refuses restoring failed versions', async () => {
    const { db } = createTestD1()

    // Broken spec: removes visual bindings so visual-reactivity check fails!
    const brokenSpec = structuredClone(fireflyPostSpec)
    const stripBind = (nodes: typeof brokenSpec.nodes) => {
      for (const n of nodes) {
        delete n.bind
        if (n.kind === 'group') stripBind(n.children)
      }
    }
    stripBind(brokenSpec.nodes)

    // Plan -> Broken Build -> Repaired Valid Build
    const { ai, calls } = createScriptedAi([samplePlan, brokenSpec, fireflyPostSpec])
    const env: Env = { DB: db, AI: ai }

    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '萤火邮局自动修复测试' },
    })
    const cookie = extractCookiePair(created.headers.get('Set-Cookie'))
    const pid = created.data.project.id

    // plan -> build -> verify (fails!)
    await apiJson(env, `/api/projects/${pid}/step`, { method: 'POST', cookie })
    await apiJson(env, `/api/projects/${pid}/step`, { method: 'POST', cookie })
    const failedVerify = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(failedVerify.status).toBe(200)
    expect(failedVerify.data.project.status).toBe('running')
    expect(failedVerify.data.project.activeVersionId).toBeNull()
    expect(failedVerify.data.project.versions).toHaveLength(1)
    const failedV1 = failedVerify.data.project.versions[0]
    expect(failedV1.checks.some((c) => !c.passed)).toBe(true)

    // repair stage feeds failed check details into Llama 3.3
    const repairStep = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(repairStep.status).toBe(200)
    expect(calls).toHaveLength(3)
    const repairMessages = calls[2].input.messages as { content: string }[]
    expect(repairMessages[1].content).toContain('visual-reactivity')

    // verify repaired v2 -> passes
    const secondVerify = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(secondVerify.status).toBe(200)
    expect(secondVerify.data.project.versions).toHaveLength(2)
    expect(secondVerify.data.project.versions[1].repairReason).toBeTruthy()
    expect(secondVerify.data.project.versions[1].checks.every((c) => c.passed)).toBe(true)

    // save activates v2
    const saved = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(saved.status).toBe(200)
    expect(saved.data.project.status).toBe('ready')
    expect(saved.data.project.activeVersionId).toBe(saved.data.project.versions[1].id)
    expect(saved.data.project.events.map((e) => e.stage)).toEqual([
      'plan',
      'build',
      'verify',
      'repair',
      'verify',
      'save',
    ])

    // Attempting to restore failed v1 MUST fail with 409 and never activate v1
    const restoreFailed = await apiJson<{ error: string }>(
      env,
      `/api/projects/${pid}/restore`,
      {
        method: 'POST',
        cookie,
        body: { versionId: failedV1.id },
      },
    )
    expect(restoreFailed.status).toBe(409)
    const afterRestoreAttempt = await apiJson<{ project: Project }>(env, `/api/projects/${pid}`, {
      cookie,
    })
    expect(afterRestoreAttempt.data.project.activeVersionId).toBe(saved.data.project.versions[1].id)
  })

  it('stops after single failed repair attempt and never activates any failed version', async () => {
    const { db } = createTestD1()
    const invalidPayload = { version: 1, title: 'bad' }
    const { ai, calls } = createScriptedAi([samplePlan, invalidPayload, invalidPayload])
    const env: Env = { DB: db, AI: ai }

    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '测试单次修复上限后失败留证' },
    })
    const cookie = extractCookiePair(created.headers.get('Set-Cookie'))
    const pid = created.data.project.id

    // plan -> build -> verify(fail v1) -> repair -> verify(fail v2 -> project failed)
    for (let i = 0; i < 4; i++) {
      const r = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
        method: 'POST',
        cookie,
      })
      expect(r.status).toBe(200)
    }
    const finalVerify = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(finalVerify.status).toBe(200)
    expect(finalVerify.data.project.status).toBe('failed')
    expect(finalVerify.data.project.activeVersionId).toBeNull()
    expect(finalVerify.data.project.versions).toHaveLength(2)
    expect(finalVerify.data.project.error).toBeTruthy()
    expect(calls).toHaveLength(3) // 1 plan + 1 build + 1 repair max!

    // Further step without prompt is rejected
    const blocked = await apiJson<{ error: string }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(blocked.status).toBe(409)
  })

  it('supports multi-version revision and restoring an earlier passing version', async () => {
    const { db } = createTestD1()
    const { ai } = createScriptedAi([
      samplePlan,
      fireflyPostSpec,
      sampleTidePlan,
      tideClockSpec,
    ])
    const env: Env = { DB: db, AI: ai }

    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '先造一座萤火邮局' },
    })
    const cookie = extractCookiePair(created.headers.get('Set-Cookie'))
    const pid = created.data.project.id

    // Complete v1 (plan, build, verify, save)
    let v1Proj!: Project
    for (let i = 0; i < 4; i++) {
      const r = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
        method: 'POST',
        cookie,
      })
      v1Proj = r.data.project
    }
    expect(v1Proj.status).toBe('ready')
    const v1Id = v1Proj.versions[0].id
    expect(v1Proj.activeVersionId).toBe(v1Id)

    // Start v2 revision via step({ prompt }) -> executes plan, then build, verify, save
    const revStart = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
      body: { prompt: '改造成一座退潮显露细节的海岸潮汐钟' },
    })
    expect(revStart.status).toBe(200)
    expect(revStart.data.project.status).toBe('running')

    let v2Proj!: Project
    for (let i = 0; i < 3; i++) {
      const r = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
        method: 'POST',
        cookie,
      })
      v2Proj = r.data.project
    }
    expect(v2Proj.status).toBe('ready')
    expect(v2Proj.versions).toHaveLength(2)
    const v2Id = v2Proj.versions[1].id
    expect(v2Proj.activeVersionId).toBe(v2Id)

    // Restore back to v1!
    const restored = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/restore`, {
      method: 'POST',
      cookie,
      body: { versionId: v1Id },
    })
    expect(restored.status).toBe(200)
    expect(restored.data.project.activeVersionId).toBe(v1Id)
    expect(restored.data.project.events[restored.data.project.events.length - 1].label).toContain(
      '回退并激活历史版本 v1',
    )

    // Confirm reload persists restored version
    const reloaded = await apiJson<{ project: Project }>(env, `/api/projects/${pid}`, { cookie })
    expect(reloaded.data.project.activeVersionId).toBe(v1Id)
    expect(extractCookiePair(reloaded.headers.get('Set-Cookie'))).toBe(cookie)
    expect(reloaded.headers.get('Set-Cookie')).toContain('Max-Age=2592000')
  })

  it('saves a playable prepared version without a model, with explicit origin and private persistence', async () => {
    const { db } = createTestD1()
    const env: Env = { DB: db, SESSION_SECRET: 'offline-test-only', REQUIRE_SIGNED_SESSION: '1' }
    const sample = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST', body: { sampleId: 'firefly-post' },
    })
    expect(sample.status).toBe(201)
    const { project } = sample.data
    expect(project.status).toBe('ready')
    expect(project.nextStage).toBeNull()
    expect(project.events.map(event => event.stage)).toEqual(['verify', 'save'])
    expect(project.versions).toHaveLength(1)
    const artifact = project.versions[0]
    expect(artifact.preparedSampleId).toBe('firefly-post')
    expect(artifact.model).toBeUndefined()
    expect(artifact.checks.every(check => check.passed)).toBe(true)
    expect(artifact.html).toContain('放飞萤火信使投递')
    const path = '/api/projects/' + project.id
    expect((await apiJson(env, path)).status).toBe(401)
    const cookie = extractCookiePair(sample.headers.get('Set-Cookie'))
    const reloaded = await apiJson<{ project: Project }>(env, path, { cookie })
    expect(reloaded.data.project.activeVersionId).toBe(artifact.id)
    expect(reloaded.data.project.versions[0].html).toBe(artifact.html)
  })

  it('uses the same prepared path under a closed model quota, without calling AI', async () => {
    const { db } = createTestD1()
    const { ai, calls } = createScriptedAi([])
    const env: Env = { DB: db, AI: ai, DAILY_MODEL_QUOTA: '1' }
    const tooLow = await apiJson(env, '/api/projects', {
      method: 'POST', body: { prompt: '生成一个可以互动的瞭望台' },
    })
    expect(tooLow.status).toBe(429)
    const prepared = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST', body: { sampleId: 'tide-clock' },
    })
    expect(prepared.status).toBe(201)
    expect(prepared.data.project.versions[0].preparedSampleId).toBe('tide-clock')
    expect(calls).toHaveLength(0)
  })

  it('shows the reset and keeps the last model call from starting a two-stage run', async () => {
    const { db, sqlite } = createTestD1()
    const { ai, calls } = createScriptedAi([samplePlan])
    const env: Env = { DB: db, AI: ai, DAILY_MODEL_QUOTA: '1' }

    const health = await apiJson<{ generation: boolean; newRunBlocked?: { resetAt: string } }>(env, '/api/health')
    expect(health.data.generation).toBe(true)
    expect(health.data.newRunBlocked?.resetAt).toMatch(/T00:00:00\.000Z$/)
    const blocked = await apiJson<{ resetAt: string }>(env, '/api/projects', {
      method: 'POST', body: { prompt: '生成一个可交互的观星台' },
    })
    expect(blocked.status).toBe(429)
    expect(blocked.headers.has('retry-after')).toBe(true)
    expect(blocked.data.resetAt).toBe(health.data.newRunBlocked?.resetAt)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM projects').get()?.n).toBe(0)

    env.DAILY_MODEL_QUOTA = '2'
    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST', body: { prompt: '生成一个可交互的观星台' },
    })
    expect(created.status).toBe(201)
    const cookie = extractCookiePair(created.headers.get('Set-Cookie'))
    const path = '/api/projects/' + created.data.project.id
    env.DAILY_MODEL_QUOTA = '1'
    const blockedStep = await apiJson(env, path + '/step', { method: 'POST', cookie })
    expect(blockedStep.status).toBe(429)
    expect(calls).toHaveLength(0)
    const reloaded = await apiJson<{ project: Project }>(env, path, { cookie })
    expect(reloaded.data.project.nextStage).toBe('plan')
    expect(reloaded.data.project.status).toBe('running')
  })

  it('resumes a temporarily unavailable builder without replanning or failing the project', async () => {
    const { db } = createTestD1()
    const { ai, calls } = createScriptedAi([samplePlan, new Error('upstream unavailable'), fireflyPostSpec])
    const env: Env = { DB: db, AI: ai }
    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST', body: { prompt: '制作一间夜晚亮灯的邮局' },
    })
    const cookie = extractCookiePair(created.headers.get('Set-Cookie'))
    const path = '/api/projects/' + created.data.project.id
    const step = () => apiJson<{ project: Project }>(env, path + '/step', { method: 'POST', cookie })
    const planned = await step()
    expect(planned.data.project.nextStage).toBe('build')
    expect((await step()).status).toBe(503)
    const paused = await apiJson<{ project: Project }>(env, path, { cookie })
    expect(paused.data.project.status).toBe('running')
    expect(paused.data.project.nextStage).toBe('build')
    expect(paused.data.project.events.map(event => event.stage)).toEqual(['plan'])

    expect((await step()).data.project.nextStage).toBe('verify')
    await step()
    const completed = await step()
    expect(completed.data.project.status).toBe('ready')
    expect(completed.data.project.events.map(event => event.stage)).toEqual(['plan', 'build', 'verify', 'save'])
    expect(calls).toHaveLength(3)
  })

  it('enforces bounded public model quota and returns 429 when exceeded', async () => {
    const { db } = createTestD1()
    const { ai } = createScriptedAi([samplePlan, fireflyPostSpec, samplePlan])
    const env: Env = {
      DB: db,
      AI: ai,
      PER_USER_HOURLY_QUOTA: '2',
      DAILY_MODEL_QUOTA: '10',
    }

    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '配额限制测试项目' },
      ip: '203.0.113.10',
    })
    const cookie = extractCookiePair(created.headers.get('Set-Cookie'))
    const pid = created.data.project.id

    // 2 model calls: plan (1) + build (2) succeed
    expect(
      (await apiJson(env, `/api/projects/${pid}/step`, { method: 'POST', cookie, ip: '203.0.113.10' }))
        .status,
    ).toBe(200)
    expect(
      (await apiJson(env, `/api/projects/${pid}/step`, { method: 'POST', cookie, ip: '203.0.113.10' }))
        .status,
    ).toBe(200)

    // Attempting to create a second project after hitting hourly model quota returns 429!
    const blockedCreate = await apiJson<{ error: string }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '超出配额的第二个项目' },
      cookie,
      ip: '203.0.113.10',
    })
    expect(blockedCreate.status).toBe(429)
    expect(blockedCreate.data.error).toContain('上限')

    const path = `/api/projects/${pid}`
    const action = { method: 'POST', cookie, ip: '203.0.113.10' }
    await apiJson(env, path + '/step', action)
    const saved = await apiJson<{ project: Project }>(env, path + '/step', action)
    expect(saved.data.project.status).toBe('ready')
    const blockedRevision = await apiJson(env, path + '/step', {
      ...action, body: { prompt: '增加一扇可以点亮的窗户' },
    })
    expect(blockedRevision.status).toBe(429)
    const retained = await apiJson<{ project: Project }>(env, path, { cookie })
    expect(retained.data.project.status).toBe('ready')
    expect(retained.data.project.activeVersionId).toBe(saved.data.project.activeVersionId)
  })

  it('guards concurrent stage transitions with optimistic lock (409) and recovers from malformed build JSON via repair', async () => {
    const { db, sqlite } = createTestD1()
    // Build returns non-JSON text -> verify records failed v1 -> repair returns valid spec -> passes!
    const { ai } = createScriptedAi([samplePlan, 'not valid json {{{', fireflyPostSpec])
    const env: Env = { DB: db, AI: ai }

    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '测试并发锁与畸形 JSON 自动修复' },
    })
    const cookie = extractCookiePair(created.headers.get('Set-Cookie'))
    const pid = created.data.project.id

    // Simulate in-flight lock held by another worker invocation
    sqlite
      .prepare('UPDATE projects SET stage_lock_token = ?, stage_lock_until = ? WHERE id = ?')
      .run('lock_busy', Date.now() + 30_000, pid)

    const busyStep = await apiJson<{ error: string }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(busyStep.status).toBe(409)

    // Release simulated lock and run full repair recovery cycle
    sqlite
      .prepare('UPDATE projects SET stage_lock_token = NULL, stage_lock_until = NULL WHERE id = ?')
      .run(pid)

    let latest!: Project
    for (let i = 0; i < 6; i++) {
      const r = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
        method: 'POST',
        cookie,
      })
      expect(r.status).toBe(200)
      latest = r.data.project
    }
    expect(latest.status).toBe('ready')
    expect(latest.versions).toHaveLength(2)
    expect(latest.versions[0].checks[0].passed).toBe(false)
    expect(latest.versions[1].checks.every((c) => c.passed)).toBe(true)
    expect(latest.activeVersionId).toBe(latest.versions[1].id)
  })

  it('worker default export routes /api/* to API handler and falls back non-API requests to ASSETS', async () => {
    const { db } = createTestD1()
    const env: Env = {
      DB: db,
      ASSETS: {
        async fetch() {
          return new Response('<html>SPA</html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          })
        },
      },
    }
    const ctx = {} as WorkerExecutionContext

    const apiRes = await workerEntry.fetch(new Request('http://127.0.0.1:8787/api/health'), env, ctx)
    expect(apiRes.status).toBe(200)
    expect(await apiRes.json()).toEqual({ ok: true, generation: false })

    const spaRes = await workerEntry.fetch(new Request('http://127.0.0.1:8787/'), env, ctx)
    expect(spaRes.status).toBe(200)
    expect(await spaRes.text()).toBe('<html>SPA</html>')
  })

  it('fails closed when REQUIRE_SIGNED_SESSION=1 without SESSION_SECRET', async () => {
    const { db } = createTestD1()
    const { ai } = createScriptedAi([samplePlan])
    const env: Env = { DB: db, AI: ai, REQUIRE_SIGNED_SESSION: '1' }

    const health = await apiJson<{ ok: boolean; generation: boolean }>(env, '/api/health')
    expect(health.status).toBe(200)
    expect(health.data).toEqual({ ok: true, generation: false })

    const created = await apiJson<{ error: string }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '测试缺少签名密钥时拒绝签发' },
    })
    expect(created.status).toBe(503)
    expect(created.data.error).toContain('SESSION_SECRET')
  })
})
