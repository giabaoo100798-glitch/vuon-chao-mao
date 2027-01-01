import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify'
import { z } from 'zod'
import type { RecordKind } from '@cma/core'
import type { Db } from './db.ts'

const KINDS = ['card', 'lesson', 'quiz', 'event', 'mistake', 'settings'] as const satisfies RecordKind[]
const MAX_BYTES = 16 * 1024
const PAGE = 1000

const Rec = z.object({
  kind: z.enum(KINDS), id: z.string().min(1).max(120), updated: z.int().positive(),
  deleted: z.boolean().optional(),
  data: z.unknown().refine((d) => JSON.stringify(d ?? null).length <= MAX_BYTES, 'Bản ghi quá lớn'),
})
const Body = z.object({ since: z.int().min(0), records: z.array(Rec).max(500) })

interface Row { kind: RecordKind; id: string; updated: number; deleted: number; data: string; seq: number }

/** Ghi một bản ghi theo nguyên tắc "bản mới hơn thắng". Trả về true nếu có thay đổi. */
export function putRecord(db: Db, userId: string, r: { kind: RecordKind; id: string; updated: number; deleted?: boolean; data: unknown }): boolean {
  const old = db.get<{ updated: number }>('SELECT updated FROM records WHERE user_id = ? AND kind = ? AND id = ?', userId, r.kind, r.id)
  // Đồng hồ điện thoại chạy nhanh không được phép khoá bản ghi trong tương lai.
  const updated = Math.min(r.updated, Date.now() + 60_000)
  if (old && old.updated >= updated) return false
  const { value: seq } = db.get<{ value: number }>("UPDATE counters SET value = value + 1 WHERE name = 'seq' RETURNING value")!
  db.run(
    `INSERT INTO records (user_id, kind, id, updated, deleted, data, seq) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT DO UPDATE SET updated = excluded.updated, deleted = excluded.deleted, data = excluded.data, seq = excluded.seq`,
    userId, r.kind, r.id, updated, r.deleted ? 1 : 0, JSON.stringify(r.data ?? null), seq)
  return true
}

export const readRecords = <T>(db: Db, userId: string, kind: RecordKind): T[] =>
  db.all<{ data: string }>('SELECT data FROM records WHERE user_id = ? AND kind = ? AND deleted = 0', userId, kind).map((r) => JSON.parse(r.data) as T)

export function syncRoutes(app: FastifyInstance, db: Db, requireUser: preHandlerAsyncHookHandler) {
  app.post('/api/sync', { preHandler: requireUser, bodyLimit: 9 * 1024 * 1024 }, async (req) => {
    const body = Body.parse(req.body)
    const user = req.user.id
    return db.tx(() => {
      for (const r of body.records) putRecord(db, user, r)
      const rows = db.all<Row>('SELECT kind, id, updated, deleted, data, seq FROM records WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?', user, body.since, PAGE)
      return {
        records: rows.map((r) => ({ kind: r.kind, id: r.id, updated: r.updated, deleted: !!r.deleted, data: JSON.parse(r.data) as unknown })),
        cursor: rows.at(-1)?.seq ?? body.since,
        more: rows.length === PAGE,
      }
    })
  })
}
