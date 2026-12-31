// Runs Claude Code for one question. It gets only the tools named here: no shell, and no settings,
// plugins or MCP servers of this PC. "hands" are the bot's own tools (src/hands/server.mjs).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { config, DATA } from './config.mjs'
import { createUsage } from './usage.mjs'

export const MODEL = config.model || 'claude-sonnet-5-6'
/** Above this many tokens a long run is summarised by itself and goes on (Claude Code's auto-compact; 100,000 is the least it takes). */
export const COMPACT = String(Math.max(100_000, config.contextTokens || 400_000))
/** The helpers it may use: Claude Code's own read-only ones. */
export const HELPERS = ['Agent(Explore)', 'Agent(Plan)'], NO_HELPERS = ['Agent(general-purpose)', 'Agent(claude)', 'Agent(web-fetch)', 'Agent(claude-code-guide)']
export const usage = createUsage({ dir: DATA, dailyUsd: config.budget?.dailyUsd })
const BLANK = join(DATA, 'empty') // empty folder: no project files in reach
mkdirSync(BLANK, { recursive: true })

let exe
export function claudeExe() {
  if (exe) return exe
  if (process.platform !== 'win32') return (exe = ['claude', []])
  const root = join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code')
  for (const p of [join(root, 'bin', 'claude.exe'), join(root, 'claude.exe')]) if (existsSync(p)) return (exe = [p, []])
  const js = join(root, 'cli.js')
  if (existsSync(js)) return (exe = [process.execPath, [js]])
  throw new Error('Claude Code not found')
}

let asked = 0
/**
 * dir: a folder it may read. web: may search the web and open pages. servers: MCP servers { name: { command, args, env } }
 * helpers: it may send out helpers of its own (read-only searches side by side). contextTokens: more room than usual. step(name, input): every tool it uses, as it goes.
 * with allow: the names of the tools it may use. purpose: for the meter.
 */
export function think(prompt, images = [], dir = null, { system, model = MODEL, effort = config.effort || 'medium', signal, web = false, servers = null, allow = [], purpose = 'other', timeout = 400_000, helpers = false, contextTokens = 0, step = null } = {}) {
  return new Promise((ok, fail) => {
    if (signal?.aborted) return fail(new Error('stopped'))
    const [cmd, pre] = claudeExe(), n = `${process.pid}-${asked++}`
    // In files: a command line on Windows holds only 32,000 characters.
    const rules = join(DATA, `rules-${n}.txt`), mcp = join(DATA, `tools-${n}.json`)
    writeFileSync(rules, system)
    if (servers) writeFileSync(mcp, JSON.stringify({ mcpServers: servers }))
    const tools = [...(dir ? ['Read', 'Grep', 'Glob'] : []), ...(web ? ['WebSearch', 'WebFetch'] : []), ...(helpers ? ['Agent'] : [])], may = [...(helpers ? HELPERS : []), ...(web ? ['WebSearch', 'WebFetch'] : []), ...allow]
    const p = spawn(cmd, [...pre, '-p', '--model', model, '--effort', effort, '--autocompact', contextTokens ? String(Math.max(contextTokens, Number(COMPACT))) : COMPACT, '--tools', tools.join(','), '--permission-mode', 'dontAsk', '--strict-mcp-config',
      ...(servers ? ['--mcp-config', mcp] : ['--safe-mode']), ...(may.length ? ['--allowedTools', may.join(',')] : []), ...(helpers ? ['--disallowedTools', NO_HELPERS.join(',')] : []),
      '--restricted', '--disable-slash-commands', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--system-prompt-file', rules], { cwd: dir || BLANK, windowsHide: true, env: { ...process.env, MCP_TOOL_TIMEOUT: String(timeout) } })
    let out = '', err = ''
    const t = setTimeout(() => { p.kill(); fail(new Error('timed out')) }, timeout)
    signal?.addEventListener('abort', () => { clearTimeout(t); p.kill(); fail(new Error('stopped')) }, { once: true })
    let seen = 0
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', d => {
      out += d
      for (let e; step && (e = out.indexOf('\n', seen)) >= 0; seen = e + 1) try { const j = JSON.parse(out.slice(seen, e)); if (j.type === 'assistant') for (const c of j.message.content) if (c.type === 'tool_use') step(c.name, c.input) } catch {}
    }); p.stderr.on('data', d => { err += d })
    p.on('error', e => { clearTimeout(t); fail(e) })
    p.stdin.on('error', () => {})
    p.on('close', code => {
      clearTimeout(t); rmSync(rules, { force: true }); rmSync(mcp, { force: true })
      let res = null
      for (const l of out.split('\n')) { try { const j = JSON.parse(l); if (j.type === 'result') res = j } catch {} }
      if (res) usage.add(purpose, model, res)
      if (!res || res.is_error || !res.result?.trim()) return fail(new Error(`claude exit ${code}: ${(res?.result || err || 'no reply').slice(0, 200)}`))
      ok(res.result.trim())
    })
    p.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }, ...images] } }) + '\n')
  })
}
