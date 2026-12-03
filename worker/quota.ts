import type { D1Database } from '@cloudflare/workers-types'
import type { Env } from './types'

export interface QuotaLimits {
  dailyGlobalModelCalls: number
  hourlyOwnerModelCalls: number
  hourlyIpModelCalls: number
  hourlyOwnerSteps: number
}

export interface QuotaCheckResult {
  allowed: boolean
  reason?: string
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function resolveQuotaLimits(env: Env): QuotaLimits {
  return {
    dailyGlobalModelCalls: parsePositiveInt(env.DAILY_MODEL_QUOTA, 8),
    hourlyOwnerModelCalls: parsePositiveInt(env.PER_USER_HOURLY_QUOTA, 24),
    hourlyIpModelCalls: parsePositiveInt(env.PER_IP_HOURLY_QUOTA, 36),
    hourlyOwnerSteps: parsePositiveInt(env.PER_USER_HOURLY_STEPS, 120),
  }
}

function utcDayKey(now: Date): string {
  return now.toISOString().slice(0, 10)
}

function utcHourKey(now: Date): string {
  return now.toISOString().slice(0, 13)
}

async function readBucketCounts(
  db: D1Database,
  bucketKey: string,
): Promise<{ modelCalls: number; stepCalls: number }> {
  const row = await db
    .prepare('SELECT model_calls, step_calls FROM usage_quota WHERE bucket_key = ?')
    .bind(bucketKey)
    .first<{ model_calls: number; step_calls: number }>()
  return {
    modelCalls: row ? Number(row.model_calls) : 0,
    stepCalls: row ? Number(row.step_calls) : 0,
  }
}

async function incrementBucket(
  db: D1Database,
  bucketKey: string,
  column: 'model_calls' | 'step_calls',
  limit: number,
  nowIso: string,
): Promise<boolean> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO usage_quota (bucket_key, model_calls, step_calls, updated_at)
       VALUES (?, 0, 0, ?)`,
    )
    .bind(bucketKey, nowIso)
    .run()

  const updated = await db
    .prepare(
      `UPDATE usage_quota
       SET ${column} = ${column} + 1, updated_at = ?
       WHERE bucket_key = ? AND ${column} < ?`,
    )
    .bind(nowIso, bucketKey, limit)
    .run()

  return (updated.meta?.changes ?? 0) > 0
}

export async function checkModelQuotaAvailable(
  db: D1Database,
  env: Env,
  ownerId: string,
  ipHash: string,
  now = new Date(),
): Promise<QuotaCheckResult> {
  const limits = resolveQuotaLimits(env)
  const day = utcDayKey(now)
  const hour = utcHourKey(now)

  const [globalDay, ownerHour, ipHour] = await Promise.all([
    readBucketCounts(db, `global:day:${day}`),
    readBucketCounts(db, `owner:${ownerId}:hour:${hour}`),
    readBucketCounts(db, `ip:${ipHash}:hour:${hour}`),
  ])

  if (globalDay.modelCalls >= limits.dailyGlobalModelCalls) {
    return { allowed: false, reason: '公共模型每日总额度已用尽，请明日再试或先体验内置展品。' }
  }
  if (ownerHour.modelCalls >= limits.hourlyOwnerModelCalls) {
    return { allowed: false, reason: '当前会话本小时生成额度已达上限，请稍后再试。' }
  }
  if (ipHour.modelCalls >= limits.hourlyIpModelCalls) {
    return { allowed: false, reason: '当前网络本小时模型调用次数已达上限，请稍后再试。' }
  }
  return { allowed: true }
}

export async function consumeCreationQuota(
  db: D1Database,
  ipHash: string,
  now = new Date(),
): Promise<QuotaCheckResult> {
  const at = now.toISOString()
  const ipOk = await incrementBucket(db, `create:ip:${ipHash}:${utcHourKey(now)}`, 'step_calls', 6, at)
  const globalOk = ipOk && await incrementBucket(db, `create:day:${utcDayKey(now)}`, 'step_calls', 40, at)
  return globalOk
    ? { allowed: true }
    : { allowed: false, reason: '新建作品次数已达上限，请稍后再试。' }
}

export async function consumeStepQuota(
  db: D1Database,
  env: Env,
  ownerId: string,
  now = new Date(),
): Promise<QuotaCheckResult> {
  const limits = resolveQuotaLimits(env)
  const hour = utcHourKey(now)
  const ok = await incrementBucket(
    db,
    `owner:${ownerId}:hour:${hour}`,
    'step_calls',
    limits.hourlyOwnerSteps,
    now.toISOString(),
  )
  if (!ok) {
    return { allowed: false, reason: '当前会话本小时推进步数已达上限，请稍后再试。' }
  }
  return { allowed: true }
}

export async function consumeModelQuota(
  db: D1Database,
  env: Env,
  ownerId: string,
  ipHash: string,
  now = new Date(),
): Promise<QuotaCheckResult> {
  const precheck = await checkModelQuotaAvailable(db, env, ownerId, ipHash, now)
  if (!precheck.allowed) return precheck

  const limits = resolveQuotaLimits(env)
  const day = utcDayKey(now)
  const hour = utcHourKey(now)
  const nowIso = now.toISOString()

  const ownerOk = await incrementBucket(
    db,
    `owner:${ownerId}:hour:${hour}`,
    'model_calls',
    limits.hourlyOwnerModelCalls,
    nowIso,
  )
  if (!ownerOk) {
    return { allowed: false, reason: '当前会话本小时生成额度已达上限，请稍后再试。' }
  }

  const ipOk = await incrementBucket(
    db,
    `ip:${ipHash}:hour:${hour}`,
    'model_calls',
    limits.hourlyIpModelCalls,
    nowIso,
  )
  if (!ipOk) {
    return { allowed: false, reason: '当前网络本小时模型调用次数已达上限，请稍后再试。' }
  }

  const globalOk = await incrementBucket(
    db,
    `global:day:${day}`,
    'model_calls',
    limits.dailyGlobalModelCalls,
    nowIso,
  )
  if (!globalOk) {
    return { allowed: false, reason: '公共模型每日总额度已用尽，请明日再试或先体验内置展品。' }
  }

  return { allowed: true }
}
