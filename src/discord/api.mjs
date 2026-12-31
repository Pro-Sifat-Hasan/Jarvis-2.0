// Discord's REST API, and the log.
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { config, ROOT } from '../config.mjs'

const API = 'https://discord.com/api/v10'
export const token = () => readFileSync(config.tokenFile || join(ROOT, 'token.txt'), 'utf8').replace(/^\uFEFF/, '').trim()
export const log = (...a) => { const l = `${new Date().toISOString()} ${a.join(' ')}`; console.log(l); try { appendFileSync(join(ROOT, 'bot.log'), l + '\n') } catch {} }
export const sleep = ms => new Promise(r => setTimeout(r, ms))

const withFiles = (body, files) => {
  const f = new FormData()
  f.set('payload_json', JSON.stringify(body))
  files.forEach((p, i) => p.data ? f.set(`files[${i}]`, new Blob([p.data], { type: p.type }), p.name) : f.set(`files[${i}]`, new Blob([readFileSync(p)], { type: 'image/png' }), `screenshot-${i + 1}.png`))
  return f
}
export async function api(method, path, body, files = []) {
  for (let i = 0; ; i++) {
    let r, d
    try {
      r = await fetch(API + path, {
        method, signal: AbortSignal.timeout(files.length ? 60_000 : 20_000), body: files.length ? withFiles(body, files) : body ? JSON.stringify(body) : undefined,
        headers: { Authorization: `Bot ${token()}`, 'User-Agent': 'DiscordBot (https://discord.com, 1.0)', ...(body && !files.length && { 'Content-Type': 'application/json' }) },
      })
      d = await r.json().catch(() => null)
    } catch (e) {
      // Discord was slow. Safe to repeat: reads, and messages that carry a nonce.
      if (i < 3 && (method !== 'POST' || body?.nonce || !body)) { await sleep(1500 * (i + 1)); continue }
      throw e
    }
    if (r.status === 429 && i < 3) { await sleep((d?.retry_after || 1) * 1000 + 100); continue }
    if (r.status >= 500 && i < 3 && (method === 'GET' || body?.nonce)) { await sleep(1500 * (i + 1)); continue }
    if (!r.ok) throw new Error(`Discord ${r.status} ${d?.message ?? ''}`)
    return d
  }
}
// With enforce_nonce Discord keeps one message per nonce, so a repeat never posts twice.
let posts = 0
export const post = (channel, body, files) => api('POST', `/channels/${channel}/messages`, { ...body, nonce: `${Date.now()}${posts++ % 1000}`, enforce_nonce: true }, files)
