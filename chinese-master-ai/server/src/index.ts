import { join } from 'node:path'
import { buildApp } from './app.ts'
import { config } from './config.ts'
import { Db } from './db.ts'

const db = new Db(join(config.dataDir, 'cma.sqlite'))
const app = await buildApp({ db, config })
const clean = setInterval(() => {
  db.run('DELETE FROM sessions WHERE seen < ?', Date.now() - 180 * 86400_000)
  db.run('DELETE FROM resets WHERE expires < ?', Date.now())
}, 6 * 3600_000)
clean.unref()
await app.listen({ port: config.port, host: config.host })
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { void app.close().then(() => { db.close(); process.exit(0) }) })
