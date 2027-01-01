import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** Mỗi phần tử là một bước nâng cấp lược đồ; chỉ thêm vào cuối, không sửa bước cũ. */
const MIGRATIONS = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
     pass TEXT NOT NULL, created INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created INTEGER NOT NULL, seen INTEGER NOT NULL, device TEXT NOT NULL DEFAULT ''
   ) STRICT;
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE TABLE resets (
     user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     code_hash TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0
   ) STRICT;
   CREATE TABLE records (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind TEXT NOT NULL, id TEXT NOT NULL, updated INTEGER NOT NULL,
     deleted INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL, seq INTEGER NOT NULL,
     PRIMARY KEY (user_id, kind, id)
   ) STRICT, WITHOUT ROWID;
   CREATE INDEX records_seq ON records(user_id, seq);
   CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
   INSERT INTO counters VALUES ('seq', 0);
   CREATE TABLE chats (
     id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     mode TEXT NOT NULL, title TEXT NOT NULL, messages TEXT NOT NULL,
     created INTEGER NOT NULL, updated INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX chats_user ON chats(user_id, updated);
   CREATE TABLE ai_usage (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL,
     requests INTEGER NOT NULL DEFAULT 0, input INTEGER NOT NULL DEFAULT 0,
     cached INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, day)
   ) STRICT, WITHOUT ROWID;`,
]

export class Db {
  readonly sql: DatabaseSync
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.sql = new DatabaseSync(path)
    this.sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;')
    const v = (this.sql.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    for (let i = v; i < MIGRATIONS.length; i++) this.tx(() => this.sql.exec(`${MIGRATIONS[i]}; PRAGMA user_version = ${i + 1};`))
  }

  private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>()
  private stmt(q: string) {
    let s = this.cache.get(q)
    if (!s) this.cache.set(q, (s = this.sql.prepare(q)))
    return s
  }
  get<T>(q: string, ...p: Array<string | number | null>): T | undefined { return this.stmt(q).get(...p) as T | undefined }
  all<T>(q: string, ...p: Array<string | number | null>): T[] { return this.stmt(q).all(...p) as T[] }
  run(q: string, ...p: Array<string | number | null>) { return this.stmt(q).run(...p) }

  tx<T>(fn: () => T): T {
    this.sql.exec('BEGIN IMMEDIATE')
    try {
      const r = fn()
      this.sql.exec('COMMIT')
      return r
    } catch (e) {
      this.sql.exec('ROLLBACK')
      throw e
    }
  }
  close() { this.sql.close() }
}
