import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/** Máy chủ giả lập Messages API, để kiểm thử không cần khoá thật. */
export type Reply = { text: string } | { tool: string; input: unknown } | { status: number } | { stop: string }
export interface Fake { url: string; requests: Array<Record<string, any>>; next: Reply[]; close(): Promise<void> }
export async function fakeClaude(): Promise<Fake> {
  const f: Fake = { url: '', requests: [], next: [], close: () => new Promise((r) => server.close(() => r())) }
  const server: Server = createServer((req, res) => {
    let raw = ''
    req.on('data', (d) => (raw += d))
    req.on('end', () => {
      const body = JSON.parse(raw)
      f.requests.push(body)
      const r: Reply = f.next.shift() ?? { text: '你好！\nnǐ hǎo!\nXin chào!' }
      if ('status' in r) { res.writeHead(r.status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'x' } })); return }
      const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 0 }
      const stop = 'stop' in r ? r.stop : 'tool' in r ? 'tool_use' : 'end_turn'
      const block = 'tool' in r ? { type: 'tool_use', id: `toolu_${f.requests.length}`, name: r.tool, input: r.input } : { type: 'text', text: 'text' in r ? r.text : '' }
      const msg = { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [block], stop_reason: stop, stop_sequence: null, usage }
      if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(msg)); return }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const ev = (type: string, d: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`)
      ev('message_start', { message: { ...msg, content: [], stop_reason: null } })
      if (block.type === 'tool_use') {
        ev('content_block_start', { index: 0, content_block: { ...block, input: {} } })
        ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify((block as { input: unknown }).input) } })
      } else {
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
        for (const t of (block as { text: string }).text.match(/[\s\S]{1,6}/g) ?? []) ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: t } })
      }
      ev('content_block_stop', { index: 0 })
      ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage })
      ev('message_stop', {})
      res.end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return f
}
