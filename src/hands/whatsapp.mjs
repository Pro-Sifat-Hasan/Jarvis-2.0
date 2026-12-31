// The owner's WhatsApp, through a local bridge that speaks MCP (config.whatsapp). Claude gets the
// reading tools only. Sending is an action the owner confirms with a button (actions.mjs).
import { execFile } from 'node:child_process'
import { connect } from 'node:net'
import { promisify } from 'node:util'
import { config } from '../config.mjs'

const W = config.whatsapp
export const READ = ['list_chats', 'list_messages', 'search_contacts', 'get_chat', 'get_contact_chats', 'get_direct_chat_by_contact', 'get_last_interaction', 'get_message_context', 'list_recent_activity', 'get_activity_report', 'get_group_info']
export const whatsappReady = () => Boolean(W?.command)

const isUp = () => new Promise(ok => {
  if (!W.port) return ok(true)
  const s = connect({ host: '127.0.0.1', port: W.port, timeout: 1500 }), end = r => { s.destroy(); ok(r) }
  s.on('connect', () => end(true)); s.on('error', () => end(false)); s.on('timeout', () => end(false))
})
/** Is the bridge running? Starts its Windows task when one is named. */
async function wake() {
  if (await isUp()) return true
  if (W.task && process.platform === 'win32') {
    await promisify(execFile)('schtasks.exe', ['/run', '/tn', W.task], { windowsHide: true, timeout: 15_000 }).catch(() => {})
    for (let i = 0; i < 50; i++) { await new Promise(r => setTimeout(r, 500)); if (await isUp()) return true }
  }
  return false
}
async function call(name, args) {
  const [{ Client }, { StdioClientTransport }] = await Promise.all([import('@modelcontextprotocol/sdk/client/index.js'), import('@modelcontextprotocol/sdk/client/stdio.js')])
  const c = new Client({ name: 'jarvis', version: '1.0.0' })
  try {
    await c.connect(new StdioClientTransport({ command: W.command, args: W.args || [], stderr: 'ignore' }))
    const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 60_000 }), text = (r.content || []).map(x => x.text || '').join('\n')
    if (r.isError) throw new Error(text.slice(0, 300) || 'WhatsApp refused it')
    return text
  } finally { await c.close().catch(() => {}) }
}
export async function read(tool, args) {
  if (!READ.includes(tool)) return `Only these can be used: ${READ.join(', ')}.`
  const up = await wake(), text = await call(tool, args || {})
  return `${up ? '' : '[The WhatsApp bridge is off: this can be out of date. Say so.]\n'}${text.slice(0, 16_000)}`
}
export async function send(recipient, message) {
  if (!await wake()) throw new Error('the WhatsApp bridge is not running')
  await call('send_message', { recipient, message })
}
