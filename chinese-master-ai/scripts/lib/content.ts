import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '')
export const isHan = (c: string) => /\p{Script=Han}/u.test(c)
export const lines = (file: string) => readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'))
const dir = (d: string) => readdirSync(`${ROOT}/content/${d}`).filter((f) => f.endsWith('.txt')).sort().map((f) => `${ROOT}/content/${d}/${f}`)
export const wordFiles = () => dir('words')
export const lessonFiles = () => dir('lessons')
