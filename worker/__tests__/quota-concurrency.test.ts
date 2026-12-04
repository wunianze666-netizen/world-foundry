import { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { expect, it } from 'vitest'
import { consumeModelQuota } from '../quota'

it('charges only the winner of a concurrent last-slot request', async () => {
  const sqlite = new DatabaseSync(':memory:')
  try {
    sqlite.exec(`
      CREATE TABLE usage_quota (
        bucket_key TEXT PRIMARY KEY, model_calls INTEGER NOT NULL,
        step_calls INTEGER NOT NULL, updated_at TEXT NOT NULL
      );
    `)
    const db = {
      prepare(sql: string) {
        return {
          bind(...parameters: (string | number)[]) {
            return {
              run: async () => ({
                meta: { changes: Number(sqlite.prepare(sql).run(...parameters).changes) },
              }),
              first: async () => sqlite.prepare(sql).get(...parameters) ?? null,
            }
          },
        }
      },
    } as unknown as D1Database
    const env = { DB: db, DAILY_MODEL_QUOTA: '1' }
    const now = new Date('2026-12-03T17:05:00Z')
    const outcomes = await Promise.all([
      consumeModelQuota(db, env, 'owner-one', 'ip-one', now),
      consumeModelQuota(db, env, 'owner-two', 'ip-two', now),
    ])
    expect(outcomes.map(result => result.allowed)).toEqual([true, false])
    expect(outcomes[1].resetAt).toBe('2026-12-04T00:00:00.000Z')
    expect(
      sqlite.prepare('SELECT bucket_key, model_calls FROM usage_quota ORDER BY bucket_key').all(),
    ).toEqual([
      { bucket_key: 'global:day:2026-12-03', model_calls: 1 },
      { bucket_key: 'ip:ip-one:hour:2026-12-03T17', model_calls: 1 },
      { bucket_key: 'owner:owner-one:hour:2026-12-03T17', model_calls: 1 },
    ])
    const nextDay = new Date('2026-12-04T00:00:00.000Z')
    expect((await consumeModelQuota(db, env, 'owner-two', 'ip-two', nextDay)).allowed).toBe(true)

  } finally {
    sqlite.close()
  }
})
