import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import type { Check, Event, Exhibit, Project, Stage, WorldVersion } from '../src/contract'
import type { WorldPlan, WorldSpec } from '../src/engine/schema'
import type { ProjectEventRow, ProjectRow, WorldVersionRow } from './types'

const LOCK_TTL_MS = 60_000
const MAX_RECORDED_VERSIONS = 8
const MAX_EVENTS = 64

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export async function checkDatabaseHealth(db: D1Database | undefined): Promise<boolean> {
  if (!db) return false
  try {
    const row = await db.prepare(
      `SELECT 1 AS ok WHERE 4 = (SELECT COUNT(*) FROM sqlite_master
       WHERE type = 'table' AND name IN ('projects', 'world_versions', 'project_events', 'usage_quota'))`,
    ).first<{ ok: number }>()
    return Boolean(row && row.ok === 1)
  } catch {
    return false
  }
}

export function generateId(prefix: string): string {
  const bytes = new Uint8Array(9)
  crypto.getRandomValues(bytes)
  let hex = ''
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0')
  return `${prefix}_${hex}`
}

export async function getProjectRowForOwner(
  db: D1Database,
  projectId: string,
  ownerId: string,
): Promise<ProjectRow | null> {
  const row = await db
    .prepare('SELECT * FROM projects WHERE id = ? AND owner_id = ?')
    .bind(projectId, ownerId)
    .first<ProjectRow>()
  return row ?? null
}

export async function hydrateProject(db: D1Database, row: ProjectRow): Promise<Project> {
  const [versionsRes, eventsRes] = await Promise.all([
    db
      .prepare('SELECT * FROM world_versions WHERE project_id = ? ORDER BY number ASC')
      .bind(row.id)
      .all<WorldVersionRow>(),
    db
      .prepare('SELECT * FROM project_events WHERE project_id = ? ORDER BY id DESC LIMIT ?')
      .bind(row.id, MAX_EVENTS)
      .all<ProjectEventRow>(),
  ])

  const versions: WorldVersion[] = (versionsRes.results ?? []).map((v) => {
    const spec = safeParseJson<{ preparedSampleId?: unknown } | null>(v.spec_json, null)
    const preparedSampleId = v.passed && !v.model && typeof spec?.preparedSampleId === 'string'
      ? spec.preparedSampleId
      : undefined
    return {
      id: v.id,
      number: Number(v.number),
      title: v.title,
      summary: v.summary,
      spec,
      ...(preparedSampleId ? { preparedSampleId } : {}),
      html: v.html,
      checks: safeParseJson<Check[]>(v.checks_json, []),
      createdAt: v.created_at,
      ...(v.model ? { model: v.model } : {}),
      ...(v.repair_reason ? { repairReason: v.repair_reason } : {}),
    }
  })

  const events: Event[] = (eventsRes.results ?? []).reverse().map((e) => ({
    stage: e.stage,
    label: e.label,
    at: e.at,
  }))

  return {
    id: row.id,
    prompt: row.prompt,
    activePrompt: row.active_prompt,
    status: row.status,
    nextStage: row.next_stage,
    activeVersionId: row.active_version_id,
    versions,
    events,
    ...(row.error ? { error: row.error } : {}),
  }
}

export async function getProjectForOwner(
  db: D1Database,
  projectId: string,
  ownerId: string,
): Promise<Project | null> {
  const row = await getProjectRowForOwner(db, projectId, ownerId)
  if (!row) return null
  return hydrateProject(db, row)
}

export async function createProject(
  db: D1Database,
  ownerId: string,
  prompt: string,
): Promise<Project> {
  const id = generateId('proj')
  const now = new Date().toISOString()

  await db
    .prepare(
      `INSERT INTO projects (
        id, owner_id, prompt, active_prompt, status, next_stage,
        active_version_id, pending_version_id, plan_json, draft_spec_json,
        draft_model, pending_repair_reason, last_failed_checks_json,
        repair_attempts, error, stage_lock_token, stage_lock_until,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'running', 'plan', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, ?, ?)`,
    )
    .bind(id, ownerId, prompt, prompt, now, now)
    .run()

  const row = await getProjectRowForOwner(db, id, ownerId)
  if (!row) throw new Error('创建项目后未能读取持久化记录')
  return hydrateProject(db, row)
}

export async function createPreparedProject(
  db: D1Database,
  ownerId: string,
  exhibit: Exhibit,
  spec: WorldSpec,
): Promise<Project> {
  const projectId = generateId('proj')
  const versionId = generateId('ver')
  const now = new Date().toISOString()
  await db.batch([
    db.prepare(
      `INSERT INTO projects
       (id, owner_id, prompt, active_prompt, status, active_version_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'ready', ?, ?, ?)`,
    ).bind(projectId, ownerId, exhibit.prompt, exhibit.prompt, versionId, now, now),
    db.prepare(
      `INSERT INTO world_versions
       (id, project_id, number, title, summary, spec_json, html, checks_json, passed, created_at)
       VALUES (?, ?, 1, ?, ?, ?, ?, ?, 1, ?)`,
    ).bind(
      versionId, projectId, exhibit.title, exhibit.summary,
      JSON.stringify({ ...spec, preparedSampleId: exhibit.id }),
      exhibit.html, JSON.stringify(exhibit.checks), now,
    ),
    db.prepare(
      `INSERT INTO project_events (project_id, stage, label, at)
       VALUES (?, 'verify', ?, ?), (?, 'save', ?, ?)`,
    ).bind(projectId, '馆藏示例已通过引擎检验。', now, projectId, '已将馆藏示例保存为第 1 版。', now),
  ])

  const project = await getProjectForOwner(db, projectId, ownerId)
  if (!project) throw new Error('保存示例后无法读取作品。')
  return project
}

async function commitStage(
  db: D1Database,
  projectId: string,
  lockToken: string,
  stage: Stage,
  label: string,
  at: string,
  update: D1PreparedStatement,
  version?: D1PreparedStatement,
): Promise<boolean> {
  // Record evidence only while this invocation still owns the lease. Clearing the
  // lease, inserting the optional version and appending evidence commit as a unit.
  const event = db.prepare(
    `INSERT INTO project_events (project_id, stage, label, at)
     SELECT id, ?, ?, ? FROM projects WHERE id = ? AND stage_lock_token = ?`,
  ).bind(stage, label, at, projectId, lockToken)
  const writes = version ? [version, event, update] : [event, update]
  const result = await db.batch(writes)
  return (result.at(-1)?.meta.changes ?? 0) > 0
}

export async function acquireStageLock(
  db: D1Database,
  projectId: string,
  ownerId: string,
  expectedStage: Stage,
): Promise<string | null> {
  const token = generateId('lock')
  const nowMs = Date.now()
  const lockUntil = nowMs + LOCK_TTL_MS

  const res = await db
    .prepare(
      `UPDATE projects
       SET stage_lock_token = ?, stage_lock_until = ?
       WHERE id = ?
         AND owner_id = ?
         AND status = 'running'
         AND next_stage = ?
         AND (stage_lock_until IS NULL OR stage_lock_until < ?)`,
    )
    .bind(token, lockUntil, projectId, ownerId, expectedStage, nowMs)
    .run()

  return (res.meta?.changes ?? 0) > 0 ? token : null
}

export async function releaseStageLock(
  db: D1Database,
  projectId: string,
  lockToken: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE projects
       SET stage_lock_token = NULL, stage_lock_until = NULL
       WHERE id = ? AND stage_lock_token = ?`,
    )
    .bind(projectId, lockToken)
    .run()
}

export async function beginRevision(
  db: D1Database,
  projectId: string,
  ownerId: string,
  revisionPrompt: string,
): Promise<boolean> {
  const now = new Date().toISOString()
  const res = await db
    .prepare(
      `UPDATE projects
       SET active_prompt = ?,
           status = 'running',
           next_stage = 'plan',
           pending_version_id = NULL,
           plan_json = NULL,
           draft_spec_json = NULL,
           draft_model = NULL,
           pending_repair_reason = NULL,
           last_failed_checks_json = NULL,
           repair_attempts = 0,
           error = NULL,
           updated_at = ?
       WHERE id = ?
         AND owner_id = ?
         AND status IN ('ready', 'failed')
         AND (SELECT COUNT(*) FROM world_versions WHERE project_id = projects.id) <= ?
         AND (stage_lock_until IS NULL OR stage_lock_until < ?)`,
    )
    .bind(revisionPrompt, now, projectId, ownerId, MAX_RECORDED_VERSIONS - 2, Date.now())
    .run()
  return (res.meta?.changes ?? 0) > 0
}

export async function commitPlanStage(
  db: D1Database,
  projectId: string,
  lockToken: string,
  plan: WorldPlan,
  model: string,
): Promise<void> {
  const now = new Date().toISOString()
  const update = db.prepare(
      `UPDATE projects
       SET plan_json = ?,
           draft_model = ?,
           next_stage = 'build',
           updated_at = ?,
           stage_lock_token = NULL,
           stage_lock_until = NULL
       WHERE id = ? AND stage_lock_token = ?`,
    )
    .bind(JSON.stringify(plan), model, now, projectId, lockToken)
  const namedPlan = /[\p{L}\p{N}]/u.test(plan.title) ? `「${plan.title}」` : ''
  await commitStage(db, projectId, lockToken, 'plan', `完成世界规划${namedPlan}（${plan.controlsPlan.length} 项控制设计，${model}）`, now, update)
}

export async function commitBuildStage(
  db: D1Database,
  projectId: string,
  lockToken: string,
  specCandidate: unknown,
  model: string,
): Promise<void> {
  const now = new Date().toISOString()
  const update = db.prepare(
      `UPDATE projects
       SET draft_spec_json = ?,
           draft_model = ?,
           next_stage = 'verify',
           updated_at = ?,
           stage_lock_token = NULL,
           stage_lock_until = NULL
       WHERE id = ? AND stage_lock_token = ?`,
    )
    .bind(JSON.stringify(specCandidate), model, now, projectId, lockToken)
  await commitStage(db, projectId, lockToken, 'build', `生成声明式世界规范草稿（${model}）`, now, update)
}

export async function commitVerifyStage(
  db: D1Database,
  row: ProjectRow,
  lockToken: string,
  params: {
    title: string
    summary: string
    spec: unknown
    html: string
    checks: Check[]
    passed: boolean
    model: string | null
    repairReason: string | null
    summaryLine: string
  },
): Promise<void> {
  const now = new Date().toISOString()
  const countRow = await db
    .prepare('SELECT COALESCE(MAX(number), 0) AS max_num FROM world_versions WHERE project_id = ?')
    .bind(row.id)
    .first<{ max_num: number }>()
  const versionNumber = Number(countRow?.max_num ?? 0) + 1
  const versionId = generateId('ver')

  const version = db.prepare(
      `INSERT INTO world_versions (
        id, project_id, number, title, summary, spec_json, html,
        checks_json, passed, model, repair_reason, created_at
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        FROM projects WHERE id = ? AND stage_lock_token = ?`,
    )
    .bind(
      versionId,
      row.id,
      versionNumber,
      params.title,
      params.summary,
      JSON.stringify(params.spec),
      params.html,
      JSON.stringify(params.checks),
      params.passed ? 1 : 0,
      params.model,
      params.repairReason,
      now,
      row.id,
      lockToken,
    )

  const passedChecks = params.checks.filter((c) => c.passed).length
  const totalChecks = params.checks.length

  if (params.passed) {
    const update = db.prepare(
        `UPDATE projects
         SET pending_version_id = ?,
             next_stage = 'save',
             last_failed_checks_json = NULL,
             error = NULL,
             updated_at = ?,
             stage_lock_token = NULL,
             stage_lock_until = NULL
         WHERE id = ? AND stage_lock_token = ?`,
      )
      .bind(versionId, now, row.id, lockToken)
    await commitStage(db, row.id, lockToken, 'verify', `版本 v${versionNumber} 服务端校验通过（${passedChecks}/${totalChecks}，待保存激活）`, now, update, version)
  } else if (row.repair_attempts < 1) {
    // Preserve failed version as diagnostic evidence, NEVER activate it, route to single repair
    const update = db.prepare(
        `UPDATE projects
         SET pending_version_id = NULL,
             next_stage = 'repair',
             last_failed_checks_json = ?,
             updated_at = ?,
             stage_lock_token = NULL,
             stage_lock_until = NULL
         WHERE id = ? AND stage_lock_token = ?`,
      )
      .bind(JSON.stringify(params.checks), now, row.id, lockToken)
    await commitStage(db, row.id, lockToken, 'verify', `版本 v${versionNumber} 服务端校验未通过（${passedChecks}/${totalChecks}），保留为证据并进入自动修复`, now, update, version)
  } else {
    // Exhausted single repair attempt -> mark failed, preserve evidence, never activate failed version
    const update = db.prepare(
        `UPDATE projects
         SET status = 'failed',
             next_stage = NULL,
             pending_version_id = NULL,
             last_failed_checks_json = ?,
             error = ?,
             updated_at = ?,
             stage_lock_token = NULL,
             stage_lock_until = NULL
         WHERE id = ? AND stage_lock_token = ?`,
      )
      .bind(JSON.stringify(params.checks), params.summaryLine, now, row.id, lockToken)
    await commitStage(db, row.id, lockToken, 'verify', `版本 v${versionNumber} 修复后仍未通过服务端校验（${passedChecks}/${totalChecks}），保留为证据未激活`, now, update, version)
  }

}

export async function commitRepairStage(
  db: D1Database,
  projectId: string,
  lockToken: string,
  specCandidate: unknown,
  model: string,
  repairReason: string,
): Promise<void> {
  const now = new Date().toISOString()
  const update = db.prepare(
      `UPDATE projects
       SET draft_spec_json = ?,
           draft_model = ?,
           pending_repair_reason = ?,
           repair_attempts = repair_attempts + 1,
           next_stage = 'verify',
           updated_at = ?,
           stage_lock_token = NULL,
           stage_lock_until = NULL
       WHERE id = ? AND stage_lock_token = ?`,
    )
    .bind(JSON.stringify(specCandidate), model, repairReason, now, projectId, lockToken)
  await commitStage(db, projectId, lockToken, 'repair', `依据失败校验项完成自动修复草稿（${model}），待重新校验`, now, update)
}

export async function commitSaveStage(
  db: D1Database,
  row: ProjectRow,
  lockToken: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!row.pending_version_id) {
    return { ok: false, error: '没有待保存激活的已验证版本' }
  }

  const ver = await db
    .prepare('SELECT * FROM world_versions WHERE id = ? AND project_id = ?')
    .bind(row.pending_version_id, row.id)
    .first<WorldVersionRow>()

  if (!ver || ver.passed !== 1 || !ver.html) {
    return { ok: false, error: '禁止激活未通过服务端校验或无有效产物的版本' }
  }

  const now = new Date().toISOString()
  const update = db.prepare(
      `UPDATE projects
       SET active_version_id = ?,
           pending_version_id = NULL,
           status = 'ready',
           next_stage = NULL,
           draft_spec_json = NULL,
           pending_repair_reason = NULL,
           last_failed_checks_json = NULL,
           error = NULL,
           updated_at = ?,
           stage_lock_token = NULL,
           stage_lock_until = NULL
       WHERE id = ? AND stage_lock_token = ?`,
    )
    .bind(ver.id, now, row.id, lockToken)
  const committed = await commitStage(db, row.id, lockToken, 'save', `版本 v${ver.number}「${ver.title}」已保存并激活为当前运行版本`, now, update)
  return committed ? { ok: true } : { ok: false, error: '阶段执行权已变更。' }
}

export async function failProjectStage(
  db: D1Database,
  projectId: string,
  lockToken: string,
  stage: Stage,
  errorMessage: string,
): Promise<void> {
  const now = new Date().toISOString()
  const update = db.prepare(
      `UPDATE projects
       SET status = 'failed',
           next_stage = NULL,
           pending_version_id = NULL,
           error = ?,
           updated_at = ?,
           stage_lock_token = NULL,
           stage_lock_until = NULL
       WHERE id = ? AND stage_lock_token = ?`,
    )
    .bind(errorMessage, now, projectId, lockToken)
  await commitStage(db, projectId, lockToken, stage, `阶段执行失败：${errorMessage.slice(0, 120)}`, now, update)
}

export async function restoreProjectVersion(
  db: D1Database,
  row: ProjectRow,
  versionId: string,
): Promise<{ status: number; error?: string }> {
  if (row.status === 'running') {
    return { status: 409, error: '项目正在执行构建阶段，请等待当前流程结束后再恢复版本。' }
  }

  const ver = await db
    .prepare('SELECT * FROM world_versions WHERE id = ? AND project_id = ?')
    .bind(versionId, row.id)
    .first<WorldVersionRow>()

  if (!ver) {
    return { status: 404, error: '未找到要恢复的目标版本。' }
  }

  if (ver.passed !== 1 || !ver.html) {
    return {
      status: 409,
      error: '未通过服务端校验的版本仅作为诊断证据保留，禁止激活恢复。',
    }
  }

  const now = new Date().toISOString()
  const idleProject = "id = ? AND owner_id = ? AND status <> 'running'"
  const event = db.prepare(
    `INSERT INTO project_events (project_id, stage, label, at)
     SELECT id, 'save', ?, ? FROM projects WHERE ${idleProject}`,
  ).bind(`已回退并激活历史版本 v${ver.number}「${ver.title}」`, now, row.id, row.owner_id)
  const update = db.prepare(
    `UPDATE projects SET active_version_id = ?, status = 'ready',
     next_stage = NULL, error = NULL, updated_at = ? WHERE ${idleProject}`,
  ).bind(ver.id, now, row.id, row.owner_id)
  const [, result] = await db.batch([event, update])
  return (result.meta.changes ?? 0) > 0
    ? { status: 200 }
    : { status: 409, error: '项目已进入新一轮生成，请稍后再恢复。' }
}
