import { createTransport } from 'nodemailer'
import type { Config } from './config.ts'

export interface Mailer { enabled: boolean; send(to: string, subject: string, text: string): Promise<void> }

export function makeMailer(c: Config): Mailer {
  if (!c.smtpUrl) return { enabled: false, send: async () => { throw new Error('SMTP chưa cấu hình') } }
  const t = createTransport(c.smtpUrl)
  return { enabled: true, send: async (to, subject, text) => { await t.sendMail({ from: c.mailFrom, to, subject, text }) } }
}
