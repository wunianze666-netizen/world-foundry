import { MAX_PROMPT_LEN, MIN_PROMPT_LEN, type Check } from '../src/contract'
import type { WorldPlan } from '../src/engine/schema'
import { verifyWorld } from '../src/engine/verify'
import {
  isGenerationAvailable,
  ModelCallError,
  ModelTemporarilyUnavailableError,
  ModelUnavailableError,
  runBuildCall,
  runPlanCall,
  runRepairCall,
} from './ai'
import {
  buildOwnerSetCookieHeader,
  ensureOwnerSession,
  hashClientIp,
  isSessionSecretMissing,
  readOwnerCookie,
} from './cookie'
import {
  acquireStageLock,
  beginRevision,
  checkDatabaseHealth,
  commitBuildStage,
  commitPlanStage,
  commitRepairStage,
  commitSaveStage,
  createProject,
  createPreparedProject,
  failProjectStage,
  getProjectForOwner,
  getProjectRowForOwner,
  hydrateProject,
  releaseStageLock,
  restoreProjectVersion,
  commitVerifyStage,
} from './db'
import {
  checkModelQuotaAvailable,
  consumeCreationQuota,
  consumeModelQuota,
  consumeStepQuota,
  NEW_RUN_MODEL_CALLS,
  type QuotaCheckResult,
} from './quota'
import type { Env } from './types'

const MAX_BODY_BYTES = 16_384
const PROJECT_ID_RE = /^proj_[a-f0-9]{8,32}$/
const VERSION_ID_RE = /^ver_[a-f0-9]{8,32}$/

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  return new Response(JSON.stringify(body), { status, headers })
}

function errorResponse(
  message: string,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse({ error: message }, status, extraHeaders)
}

function quotaResponse(quota: QuotaCheckResult, cookie?: string): Response {
  const headers: Record<string, string> = {}
  if (cookie) headers['Set-Cookie'] = cookie
  if (quota.resetAt) {
    headers['Retry-After'] = String(Math.max(1, Math.ceil((Date.parse(quota.resetAt) - Date.now()) / 1000)))
  }
  return jsonResponse({ error: quota.reason ?? '暂时无法继续生成。', resetAt: quota.resetAt }, 429, headers)
}

async function readJsonBody(
  request: Request,
  allowEmpty = false,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const contentLength = request.headers.get('Content-Length')
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: '请求体过大，超过 16KB 限制。' }
  }
  if (request.body && !/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
    return { ok: false, status: 415, error: '请使用 application/json 发送请求。' }
  }
  const reader = request.body?.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  let received = 0
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        received += value.byteLength
        if (received > MAX_BODY_BYTES) {
          void reader.cancel().catch(() => {})
          return { ok: false, status: 413, error: '请求体过大，超过 16KB 限制。' }
        }
        raw += decoder.decode(value, { stream: true })
      }
      raw += decoder.decode()
    } finally {
      reader.releaseLock()
    }
  }
  if (raw.trim().length === 0) {
    return allowEmpty
      ? { ok: true, data: {} }
      : { ok: false, status: 400, error: '请求体不能为空。' }
  }
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: '请求体必须是 JSON 对象。' }
    }
    return { ok: true, data: parsed as Record<string, unknown> }
  } catch {
    return { ok: false, status: 400, error: '请求体不是合法 JSON。' }
  }
}

function validatePromptText(raw: unknown): { ok: true; prompt: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'prompt 必须是字符串。' }
  }
  const trimmed = raw.trim()
  if (trimmed.length < MIN_PROMPT_LEN) {
    return { ok: false, error: `世界描述过短，请至少输入 ${MIN_PROMPT_LEN} 个字符。` }
  }
  if (trimmed.length > MAX_PROMPT_LEN) {
    return { ok: false, error: `世界描述过长，最多支持 ${MAX_PROMPT_LEN} 个字符。` }
  }
  return { ok: true, prompt: trimmed }
}

function parseOptionalJson<T>(raw: string | null): T | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

async function handleHealth(request: Request, env: Env): Promise<Response> {
  const dbOk = await checkDatabaseHealth(env.DB)
  const sessionReady = !isSessionSecretMissing(env.REQUIRE_SIGNED_SESSION, env.SESSION_SECRET)
  const generation = dbOk && sessionReady && isGenerationAvailable(env)
  if (!dbOk) {
    return jsonResponse(
      { ok: false, generation: false, error: 'D1 数据库不可用或尚未完成迁移。' },
      503,
    )
  }
  if (!generation) return jsonResponse({ ok: true, generation }, 200)
  const [ownerId, ipHash] = await Promise.all([
    readOwnerCookie(request, env.SESSION_SECRET),
    hashClientIp(request),
  ])
  const quota = await checkModelQuotaAvailable(env.DB, env, ownerId, ipHash, new Date(), NEW_RUN_MODEL_CALLS)
  return jsonResponse({
    ok: true,
    generation,
    ...(quota.allowed ? {} : { newRunBlocked: { message: quota.reason ?? '当前生成额度不足。', resetAt: quota.resetAt } }),
  })
}

async function handlePreparedSample(request: Request, env: Env, sampleId: unknown): Promise<Response> {
  if (sampleId !== 'tide-clock' && sampleId !== 'firefly-post') {
    return errorResponse('请选择一个馆藏示例。', 400)
  }
  const session = await ensureOwnerSession(request, env.SESSION_SECRET)
  const ipHash = await hashClientIp(request)
  const creation = await consumeCreationQuota(env.DB, ipHash)
  const headers = session.setCookie ? { 'Set-Cookie': session.setCookie } : undefined
  if (!creation.allowed) {
    return errorResponse(creation.reason ?? '新建作品次数已达上限。', 429, headers)
  }

  const { exhibits, exhibitSpecs } = await import('../src/engine/exhibits')
  const exhibit = exhibits.find(item => item.id === sampleId)
  const spec = exhibitSpecs.find(item => item.id === sampleId)
  if (!exhibit || !spec) return errorResponse('馆藏示例暂时无法保存。', 503)
  const project = await createPreparedProject(env.DB, session.ownerId, exhibit, spec)
  return jsonResponse({ project }, 201, headers)
}

async function handleCreateProject(request: Request, env: Env): Promise<Response> {
  if (isSessionSecretMissing(env.REQUIRE_SIGNED_SESSION, env.SESSION_SECRET)) {
    return errorResponse('服务端要求签名会话但尚未配置 SESSION_SECRET。', 503)
  }
  const parsed = await readJsonBody(request, false)
  if (!parsed.ok) return errorResponse(parsed.error, parsed.status)
  if ('sampleId' in parsed.data) return handlePreparedSample(request, env, parsed.data.sampleId)
  if (!isGenerationAvailable(env)) {
    return errorResponse('实时生成暂时不可用，可以保存并试玩馆藏示例。', 503)
  }

  const promptCheck = validatePromptText(parsed.data.prompt)
  if (!promptCheck.ok) return errorResponse(promptCheck.error, 400)

  const session = await ensureOwnerSession(request, env.SESSION_SECRET)
  const ipHash = await hashClientIp(request)
  const quota = await checkModelQuotaAvailable(env.DB, env, session.ownerId, ipHash, new Date(), NEW_RUN_MODEL_CALLS)
  if (!quota.allowed) return quotaResponse(quota, session.setCookie)

  const creation = await consumeCreationQuota(env.DB, ipHash)
  if (!creation.allowed) {
    return errorResponse(creation.reason ?? '新建作品次数已达上限。', 429,
      session.setCookie ? { 'Set-Cookie': session.setCookie } : undefined)
  }
  const project = await createProject(env.DB, session.ownerId, promptCheck.prompt)
  return jsonResponse(
    { project },
    201,
    session.setCookie ? { 'Set-Cookie': session.setCookie } : undefined,
  )
}

async function handleGetProject(request: Request, env: Env, projectId: string): Promise<Response> {
  if (isSessionSecretMissing(env.REQUIRE_SIGNED_SESSION, env.SESSION_SECRET)) {
    return errorResponse('服务端要求签名会话但尚未配置 SESSION_SECRET。', 503)
  }
  if (!PROJECT_ID_RE.test(projectId)) {
    return errorResponse('项目 ID 格式无效。', 400)
  }
  const ownerId = await readOwnerCookie(request, env.SESSION_SECRET)
  if (!ownerId) {
    return errorResponse('缺少有效匿名会话凭证，无法读取私有项目。', 401)
  }
  const project = await getProjectForOwner(env.DB, projectId, ownerId)
  if (!project) {
    return errorResponse('未找到该项目或无权访问。', 404)
  }
  const ownerCookie = await buildOwnerSetCookieHeader(ownerId, request, env.SESSION_SECRET)
  return jsonResponse({ project }, 200, { 'Set-Cookie': ownerCookie })
}

async function handleStepProject(request: Request, env: Env, projectId: string): Promise<Response> {
  if (isSessionSecretMissing(env.REQUIRE_SIGNED_SESSION, env.SESSION_SECRET)) {
    return errorResponse('服务端要求签名会话但尚未配置 SESSION_SECRET。', 503)
  }
  if (!PROJECT_ID_RE.test(projectId)) {
    return errorResponse('项目 ID 格式无效。', 400)
  }
  const ownerId = await readOwnerCookie(request, env.SESSION_SECRET)
  if (!ownerId) {
    return errorResponse('缺少有效匿名会话凭证，无法推进项目阶段。', 401)
  }

  const bodyResult = await readJsonBody(request, true)
  if (!bodyResult.ok) return errorResponse(bodyResult.error, bodyResult.status)

  let row = await getProjectRowForOwner(env.DB, projectId, ownerId)
  if (!row) {
    return errorResponse('未找到该项目或无权访问。', 404)
  }

  if (row.status === 'running' && bodyResult.data.prompt !== undefined) {
    return errorResponse('作品正在生成，请等待本轮完成再提交修改。', 409)
  }

  const stepQuota = await consumeStepQuota(env.DB, env, ownerId)
  if (!stepQuota.allowed) {
    return errorResponse(stepQuota.reason ?? '推进次数超出本小时上限。', 429)
  }

  // Optional iteration: allow starting a new version revision when idle if a prompt is explicitly provided
  if (row.status !== 'running' || !row.next_stage) {
    if (bodyResult.data.prompt !== undefined) {
      if (!isGenerationAvailable(env)) {
        return errorResponse(
          '实时生成模型尚未配置（缺少 Cloudflare Workers AI 绑定），无法启动新一轮生成。',
          503,
        )
      }
      const promptCheck = validatePromptText(bodyResult.data.prompt)
      if (!promptCheck.ok) return errorResponse(promptCheck.error, 400)
      const ipHash = await hashClientIp(request)
      const quota = await checkModelQuotaAvailable(env.DB, env, ownerId, ipHash, new Date(), NEW_RUN_MODEL_CALLS)
      if (!quota.allowed) return quotaResponse(quota)
      const started = await beginRevision(env.DB, row.id, ownerId, promptCheck.prompt)
      if (!started) {
        return errorResponse('当前项目正在运行或已达到版本上限，请稍后重试或新建作品。', 409)
      }
      row = await getProjectRowForOwner(env.DB, projectId, ownerId)
      if (!row || !row.next_stage) {
        return errorResponse('启动新版本迭代失败。', 500)
      }
    } else {
      return errorResponse('当前项目没有待推进的阶段。', 409)
    }
  }

  const stage = row.next_stage
  const needsModel = stage === 'plan' || stage === 'build' || stage === 'repair'
  if (needsModel && !isGenerationAvailable(env)) {
    return errorResponse(
      '实时生成模型尚未配置（缺少 Cloudflare Workers AI 绑定），无法执行模型阶段。',
      503,
    )
  }

  const lockToken = await acquireStageLock(env.DB, row.id, ownerId, stage)
  if (!lockToken) {
    return errorResponse('当前阶段正在执行中或状态已推进，请勿并发重复提交。', 409)
  }

  try {
    if (needsModel) {
      const ipHash = await hashClientIp(request)
      const requiredCalls = stage === 'plan' ? NEW_RUN_MODEL_CALLS : 1
      const quota = await consumeModelQuota(env.DB, env, ownerId, ipHash, new Date(), requiredCalls)
      if (!quota.allowed) {
        await releaseStageLock(env.DB, row.id, lockToken)
        return quotaResponse(quota)
      }
    }

    if (stage === 'plan') {
      let previousSummary: string | undefined
      if (row.active_version_id) {
        const existing = await hydrateProject(env.DB, row)
        const active = existing.versions.find((v) => v.id === row!.active_version_id)
        if (active) previousSummary = `${active.title}：${active.summary}`
      }
      const { plan, model } = await runPlanCall(env, row.active_prompt, previousSummary)
      await commitPlanStage(env.DB, row.id, lockToken, plan, model)
    } else if (stage === 'build') {
      const plan = parseOptionalJson<WorldPlan>(row.plan_json)
      if (!plan) {
        await failProjectStage(env.DB, row.id, lockToken, 'build', '缺少前置规划结果，无法进入构建阶段。')
      } else {
        const { specCandidate, model } = await runBuildCall(env, row.active_prompt, plan)
        await commitBuildStage(env.DB, row.id, lockToken, specCandidate, model)
      }
    } else if (stage === 'verify') {
      const plan = parseOptionalJson<WorldPlan>(row.plan_json)
      const draft = parseOptionalJson<unknown>(row.draft_spec_json)
      const result = verifyWorld(draft)
      const payload = draft as Record<string, unknown> | null
      const adaptationError = [payload?._recipeError, payload?._parseError]
        .find((detail): detail is string => typeof detail === 'string' && detail.length > 0)
      const feedback = !result.ok && adaptationError ? adaptationError.slice(0, 520) : null
      const checks = feedback
        ? result.checks.map(check => check.id === 'schema-allowlist'
            ? { ...check, label: '模型输出格式校验（服务端）', detail: feedback }
            : check)
        : result.checks
      const title =
        result.spec?.title ??
        (typeof (draft as Record<string, unknown> | null)?.title === 'string'
          ? String((draft as Record<string, unknown>).title).slice(0, 48)
          : plan?.title ?? '未通过校验草稿')
      const summary =
        result.spec?.summary ??
        plan?.summary ??
        '规范未通过服务端白名单或轨迹校验，已作为诊断证据保留。'

      await commitVerifyStage(env.DB, row, lockToken, {
        title,
        summary,
        spec: result.spec ?? draft ?? {},
        html: result.ok ? result.html : '',
        checks,
        passed: result.ok,
        model: row.draft_model,
        repairReason: row.pending_repair_reason,
        summaryLine: feedback ? `模型输出未通过校验：${feedback}` : result.summary,
      })
    } else if (stage === 'repair') {
      if (row.repair_attempts >= 1) {
        await failProjectStage(env.DB, row.id, lockToken, 'repair', '已达到单次自动修复上限。')
      } else {
        const plan = parseOptionalJson<WorldPlan>(row.plan_json)
        const previousSpec = parseOptionalJson<unknown>(row.draft_spec_json)
        const failedChecks = parseOptionalJson<Check[]>(row.last_failed_checks_json) ?? []
        const repaired = await runRepairCall(
          env,
          row.active_prompt,
          plan,
          previousSpec,
          failedChecks,
        )
        await commitRepairStage(
          env.DB,
          row.id,
          lockToken,
          repaired.specCandidate,
          repaired.model,
          repaired.repairReason,
        )
      }
    } else if (stage === 'save') {
      const saved = await commitSaveStage(env.DB, row, lockToken)
      if (!saved.ok) {
        await failProjectStage(
          env.DB,
          row.id,
          lockToken,
          'save',
          saved.error ?? '保存阶段校验失败。',
        )
      }
    }

    const updated = await getProjectForOwner(env.DB, row.id, ownerId)
    if (!updated) {
      return errorResponse('阶段推进后无法读取项目状态。', 500)
    }
    return jsonResponse({ project: updated }, 200)
  } catch (err) {
    if (err instanceof ModelTemporarilyUnavailableError) {
      await releaseStageLock(env.DB, row.id, lockToken)
      return errorResponse(err.message, 503)
    }
    if (err instanceof ModelUnavailableError) {
      await releaseStageLock(env.DB, row.id, lockToken)
      return errorResponse(err.message, 503)
    }
    const message =
      err instanceof ModelCallError
        ? err.message
        : `阶段 ${stage} 未能完成，请稍后重试。`
    await failProjectStage(env.DB, row.id, lockToken, stage, message)
    const status = err instanceof ModelCallError ? 502 : 500
    return errorResponse(message, status)
  }
}

async function handleRestoreProject(
  request: Request,
  env: Env,
  projectId: string,
): Promise<Response> {
  if (isSessionSecretMissing(env.REQUIRE_SIGNED_SESSION, env.SESSION_SECRET)) {
    return errorResponse('服务端要求签名会话但尚未配置 SESSION_SECRET。', 503)
  }
  if (!PROJECT_ID_RE.test(projectId)) {
    return errorResponse('项目 ID 格式无效。', 400)
  }
  const ownerId = await readOwnerCookie(request, env.SESSION_SECRET)
  if (!ownerId) {
    return errorResponse('缺少有效匿名会话凭证，无法恢复版本。', 401)
  }

  const parsed = await readJsonBody(request, false)
  if (!parsed.ok) return errorResponse(parsed.error, parsed.status)

  const versionId = parsed.data.versionId
  if (typeof versionId !== 'string' || !VERSION_ID_RE.test(versionId)) {
    return errorResponse('versionId 格式无效。', 400)
  }

  const row = await getProjectRowForOwner(env.DB, projectId, ownerId)
  if (!row) {
    return errorResponse('未找到该项目或无权访问。', 404)
  }

  const outcome = await restoreProjectVersion(env.DB, row, versionId)
  if (outcome.status !== 200) {
    return errorResponse(outcome.error ?? '无法恢复指定版本。', outcome.status)
  }

  const project = await getProjectForOwner(env.DB, projectId, ownerId)
  if (!project) return errorResponse('恢复后无法读取项目。', 500)
  return jsonResponse({ project }, 200)
}

export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const pathname = url.pathname
  const method = request.method.toUpperCase()
  const origin = request.headers.get('Origin')
  if (method === 'POST' && ((origin !== null && origin !== url.origin) ||
    request.headers.get('Sec-Fetch-Site') === 'cross-site')) {
    return errorResponse('禁止跨站修改作品。', 403)
  }

  if (pathname === '/api/health') {
    if (method !== 'GET') return errorResponse('Method Not Allowed', 405)
    return handleHealth(request, env)
  }

  if (pathname === '/api/projects') {
    if (method !== 'POST') return errorResponse('Method Not Allowed', 405)
    return handleCreateProject(request, env)
  }

  const stepMatch = /^\/api\/projects\/([^/]+)\/step$/.exec(pathname)
  if (stepMatch) {
    if (method !== 'POST') return errorResponse('Method Not Allowed', 405)
    return handleStepProject(request, env, stepMatch[1])
  }

  const restoreMatch = /^\/api\/projects\/([^/]+)\/restore$/.exec(pathname)
  if (restoreMatch) {
    if (method !== 'POST') return errorResponse('Method Not Allowed', 405)
    return handleRestoreProject(request, env, restoreMatch[1])
  }

  const projectMatch = /^\/api\/projects\/([^/]+)$/.exec(pathname)
  if (projectMatch) {
    if (method !== 'GET') return errorResponse('Method Not Allowed', 405)
    return handleGetProject(request, env, projectMatch[1])
  }

  return errorResponse('未知 API 路径。', 404)
}
