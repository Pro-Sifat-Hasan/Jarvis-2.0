// A Discord assistant powered by Claude Code. It answers when someone mentions it,
// its role, or replies to it.
//   node bot.mjs                                 run until stopped
//   node bot.mjs --ask <text>                    test an answer here; needs no Discord
//   node bot.mjs --dry <channel> <message>       print what it would answer, post nothing
//   node bot.mjs --try <channel> <user> <text>   print the answer if that person wrote this now
//   node bot.mjs --dm < note.txt                 send the owner a private note
//
// While answering, Claude may only READ (Read, Grep, Glob) a copy of the git-tracked
// project files: no .env, no shell, no changes. A build request from a person in
// builders.json goes to dev.mjs, which opens a pull request for the owner to review.
// Voice messages become text on this PC. All settings are in config.json.
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:net'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'
import { build, ciResult, devReady, enqueueBuild, interrupted } from './dev.mjs'
import { config, DATA } from './config.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const API = 'https://discord.com/api/v10'
const OWNER = config.ownerId, BOSS = config.ownerName
const MODEL = config.model || 'opus'
const PER_USER = 10, PER_USER_MS = 5 * 60_000, PER_DAY = 200, MAX_WAITING = 6
const SETTLE_MS = 2500        // people split one thought over several messages
const BURST_MS = 3 * 60_000   // how far apart those messages can be
const TALK_MS = 3 * 60_000    // after a reply, the same person needs no tag
const VOICE = join(DATA, 'voice')
const MAX_VOICE = 12 * 1024 * 1024, MAX_VOICE_S = 600, MAX_TEXT = 100 * 1024
const MAX_IMAGES = 6, MAX_IMAGE = 4 * 1024 * 1024
const BLANK = join(DATA, 'empty') // empty folder: no project files in reach
mkdirSync(BLANK, { recursive: true })
const REPO = config.project?.repo
const LIVE = config.project?.liveBranch || 'origin/main'   // what is live
const NEXT = config.project?.nextBranch                    // built, not live yet (optional)
const VIEWS = join(DATA, 'system-view')
const SHOWN = [...(config.project?.show || ['.']), ':(exclude,glob)**/.env*', ...(config.project?.hide || []).map(p => `:(exclude)${p}`)]
const token = () => readFileSync(join(HERE, 'token.txt'), 'utf8').replace(/^\uFEFF/, '').trim()
const log = (...a) => { const l = `${new Date().toISOString()} ${a.join(' ')}`; console.log(l); try { appendFileSync(join(HERE, 'bot.log'), l + '\n') } catch {} }
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function api(method, path, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(API + path, {
      method, signal: AbortSignal.timeout(20000), body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: `Bot ${token()}`, 'User-Agent': 'DiscordBot (https://discord.com, 1.0)', ...(body && { 'Content-Type': 'application/json' }) },
    })
    const d = await r.json().catch(() => null)
    if (r.status === 429 && i < 3) { await sleep((d?.retry_after || 1) * 1000 + 100); continue }
    if (!r.ok) throw new Error(`Discord ${r.status} ${d?.message ?? ''}`)
    return d
  }
}

// A read-only copy of the live code, renewed when a new version goes live.
const run = promisify(execFile)
const git = async (...a) => (await run('git', ['-C', REPO, ...a], { windowsHide: true, timeout: 30_000, maxBuffer: 4e6 })).stdout.trim()
let making = null
const systemView = () => (making ||= makeView().finally(() => { making = null }))
let fetched = 0
async function makeView() {
  if (!REPO) return null
  try {
    if (Date.now() - fetched > 10 * 60_000) { fetched = Date.now(); await git('fetch', '-q', 'origin').catch(e => log('fetch failed:', e.message.slice(0, 120))) }
    const sha = await git('rev-parse', '--short=12', LIVE)
    const dir = join(VIEWS, sha)
    if (!existsSync(dir)) {
      const tmp = join(VIEWS, `tmp-${process.pid}`), tar = tmp + '.tar'
      mkdirSync(tmp, { recursive: true })
      await git('archive', '-o', tar, LIVE, '--', ...SHOWN)
      await run(process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar', ['-xf', tar, '-C', tmp], { windowsHide: true, timeout: 60_000 })
      rmSync(tar, { force: true }); renameSync(tmp, dir)
      // Older copies; one still being read is removed next time.
      for (const d of readdirSync(VIEWS)) if (/^[0-9a-f]{12}$/.test(d) && d !== sha) try { rmSync(join(VIEWS, d), { recursive: true, force: true }) } catch {}
      log('system view', sha)
    }
    const [live_since, waiting] = await Promise.all([git('log', '-1', '--format=%cI', LIVE), NEXT ? git('log', '--format=%s', '-30', `${LIVE}..${NEXT}`) : ''])
    return { dir, live_since, built_not_live_yet: waiting.split('\n').filter(x => /^(feat|fix|perf)/.test(x)) }
  } catch (e) { log('no system view:', e.message.slice(0, 200)); return null }
}

// The bot's character and rules. Read fresh, so an edit works at once.
const systemPrompt = () => readFileSync(join(HERE, 'prompt.md'), 'utf8').replaceAll('{BOT}', config.botName).replaceAll('{OWNER}', BOSS).replaceAll('{ABOUT}', config.about)

let exe
function claudeExe() {
  if (exe) return exe
  if (process.platform !== 'win32') return (exe = ['claude', []])
  const root = join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code')
  for (const p of [join(root, 'bin', 'claude.exe'), join(root, 'claude.exe')]) if (existsSync(p)) return (exe = [p, []])
  const js = join(root, 'cli.js')
  if (existsSync(js)) return (exe = [process.execPath, [js]])
  throw new Error('Claude Code not found')
}

function think(prompt, images = [], dir = null) {
  return new Promise((ok, fail) => {
    const [cmd, pre] = claudeExe()
    const p = spawn(cmd, [...pre, '-p', '--model', MODEL, '--effort', 'medium', '--tools', dir ? 'Read,Grep,Glob' : '', '--permission-mode', 'dontAsk', '--strict-mcp-config', '--safe-mode', '--restricted',
      '--disable-slash-commands', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--system-prompt', systemPrompt()], { cwd: dir || BLANK, windowsHide: true })
    let out = '', err = ''
    const t = setTimeout(() => { p.kill(); fail(new Error('timed out')) }, 240_000)
    p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { err += d })
    p.on('error', e => { clearTimeout(t); fail(e) })
    p.stdin.on('error', () => {})
    p.on('close', code => {
      clearTimeout(t)
      let res = null
      for (const l of out.split('\n')) { try { const j = JSON.parse(l); if (j.type === 'result') res = j } catch {} }
      if (!res || res.is_error || !res.result?.trim()) return fail(new Error(`claude exit ${code}: ${(res?.result || err || 'no reply').slice(0, 200)}`))
      ok(res.result.trim())
    })
    p.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }, ...images] } }) + '\n')
  })
}

const fromDiscord = a => ['cdn.discordapp.com', 'media.discordapp.net'].includes(new URL(a.url).hostname)
async function fetchFile(a, max) {
  const r = await fetch(a.url, { signal: AbortSignal.timeout(60_000) })
  const b = Buffer.from(await r.arrayBuffer())
  if (!r.ok || b.length > max) throw new Error('could not fetch the file')
  return b
}

// Voice messages become text on this PC, one at a time; each is kept so it is heard once.
let hearing = Promise.resolve()
function hear(a) {
  const cache = join(VOICE, 'heard'), saved = join(cache, `${a.id}.txt`)
  if (existsSync(saved)) return Promise.resolve(readFileSync(saved, 'utf8'))
  if (!existsSync(join(VOICE, 'model', 'model.bin')) || a.size > MAX_VOICE || (a.duration_secs || 0) > MAX_VOICE_S || !fromDiscord(a)) return Promise.resolve(null)
  return (hearing = hearing.catch(() => {}).then(async () => {
    mkdirSync(cache, { recursive: true })
    const file = join(cache, `${a.id}.audio`)
    try {
      writeFileSync(file, await fetchFile(a, MAX_VOICE))
      const { stdout } = await run(process.platform === 'win32' ? join(VOICE, 'venv', 'Scripts', 'python.exe') : join(VOICE, 'venv', 'bin', 'python'), ['-I', join(HERE, 'voice', 'transcribe.py'), join(VOICE, 'model'), file, config.voiceHint || ''], { windowsHide: true, timeout: 300_000, maxBuffer: 4e6, encoding: 'utf8' })
      const text = stdout.trim().slice(0, 6000)
      writeFileSync(saved, text); log('heard', a.id)
      return text
    } catch (e) { log('could not hear', a.id, e.message.slice(0, 150)); return null } finally { rmSync(file, { force: true }) }
  }))
}
const isVoice = a => /^audio\//.test(a.content_type || '')
const isText = a => (/^text\//.test(a.content_type || '') || /\.(txt|md|csv|json|log)$/i.test(a.filename)) && a.size <= MAX_TEXT
/** Reads the voice messages and text files of these messages, for plain() to show. */
async function openFiles(messages) {
  for (const m of messages) for (const a of m.attachments || []) {
    if (isVoice(a)) a.heard = await hear(a)
    else if (isText(a) && fromDiscord(a)) a.text = await fetchFile(a, MAX_TEXT).then(b => b.toString('utf8').slice(0, 6000), () => null)
  }
}

// The pictures in these messages, as Claude reads them. Only Discord's own file host.
async function imagesOf(messages) {
  const out = []
  let n = 0
  for (const [m, a] of messages.flatMap(m => (m.attachments || []).map(a => [m, a]))) {
    if (n >= MAX_IMAGES) break
    if (!/^image\/(png|jpeg|webp|gif)\b/.test(a.content_type || '') || a.size > MAX_IMAGE) continue
    if (!fromDiscord(a)) continue
    try {
      const r = await fetch(a.url, { signal: AbortSignal.timeout(20000) })
      const b = Buffer.from(await r.arrayBuffer())
      if (r.ok && b.length <= MAX_IMAGE && ++n) out.push({ type: 'text', text: `Image ${n}: ${a.filename}, from ${nameOf(m)} at ${m.timestamp}` }, { type: 'image', source: { type: 'base64', media_type: (r.headers.get('content-type') || a.content_type).split(';')[0], data: b.toString('base64') } })
    } catch {}
  }
  return out
}

// A private message to the owner, never to anyone else.
async function dmOwner(content) {
  const c = await api('POST', '/users/@me/channels', { recipient_id: OWNER })
  return api('POST', `/channels/${c.id}/messages`, { content: content.slice(0, 1900), allowed_mentions: { parse: [] }, flags: 4 }) // 4: no link preview
}
function noteForOwner(note, where, link) {
  const lines = note.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.replace(/^(Who|Wants|Now|Decide|How):\s*/, '**$1:** '))
  return [`📌 **Needs your decision** · #${where}`, ...lines, link].join('\n')
}

const nameOf = m => m.member?.nick || m.author.global_name || m.author.username
function plain(m, me) {
  let t = m.content || ''
  for (const u of m.mentions || []) t = t.replaceAll(`<@${u.id}>`, '@' + (u.global_name || u.username)).replaceAll(`<@!${u.id}>`, '@' + (u.global_name || u.username))
  t = t.replace(/<@&(\d+)>/g, (_, r) => (me.roles.has(r) ? '@' + config.botName : '@role'))
  for (const e of m.embeds || []) t += ` [card: ${[e.title, e.description].filter(Boolean).join(' - ').slice(0, 400)}]`
  t = t.trim().slice(0, 2000)
  for (const a of m.attachments || []) {
    if (isVoice(a)) t += a.heard ? ` [voice message, heard: ${a.heard}]` : a.heard === null ? ' [voice message, could not be heard]' : ' [voice message, not opened]'
    else t += a.text ? ` [file ${a.filename}: ${a.text}]` : ` [attached: ${a.filename}]`
  }
  return t.trim()
}

const readText = f => { try { return readFileSync(join(HERE, f), 'utf8').slice(0, 4000) } catch { return '' } }
/** Who may ask for a build: Discord ids in builders.json. Read fresh, so an edit works at once. */
const builders = () => { try { return Object.keys(JSON.parse(readFileSync(join(HERE, 'builders.json'), 'utf8'))) } catch { return [] } }

// ── Builds: tell the teammate in the channel and the owner in a DM ──
const tell = (job, content) => api('POST', `/channels/${job.channel}/messages`, {
  content: `<@${job.whoId}> ${content}`.slice(0, 1900), message_reference: { message_id: job.message, fail_if_not_exists: false },
  allowed_mentions: { parse: [], users: [job.whoId] }, flags: 4,
}).catch(e => log('could not tell:', e.message))
const linkTo = job => `https://discord.com/channels/${job.guild || '@me'}/${job.channel}/${job.message}`
const points = (a, n = 5) => (a || []).slice(0, n).map(x => `• ${String(x).replace(/\s+/g, ' ').slice(0, 220)}`).join('\n')
const dm = t => dmOwner(t).catch(e => log('DM failed:', e.message))

function startBuild(job) {
  const place = enqueueBuild(job, work)
  if (!place) { tell(job, `Ajker development limit shesh. Request ta ${BOSS} ke janiye dilam.`); return void dm(`📌 **Build not started: daily limit reached** · #${job.where}\n**Who:** ${job.who}\n**Wants:** ${job.title}\n${linkTo(job)}`) }
  log('build queued', job.title)
  dm(`🛠️ **Development started** · #${job.where}\n**Who:** ${job.who}\n**Building:** ${job.title}\nI will send you the pull request to review.\n${linkTo(job)}`)
}
async function work(job) {
  try {
    const r = await build(job, { claude: claudeExe(), log })
    if (r.blocked) {
      log('build blocked', job.title)
      await tell(job, `**${job.title}** er kaj ta shuru korte parini. Karon ta ${BOSS} ke janiyechi, uni dekhe janaben.`)
      return void await dm(`⚠️ **Build needs an answer** · #${job.where}\n**Who:** ${job.who}\n**Wants:** ${job.title}\n**Why it stopped:** ${r.blocked}\n${linkTo(job)}`)
    }
    log('PR', r.pr)
    await tell(job, `**${job.title}** er kaj ta shesh hoyeche, pull request open kora hoyeche.\n\n${points(r.summary, 3)}\n\n**PR:** ${r.pr}\nEkhon ${BOSS} review kore merge korben, tarpor deploy hole live hobe.`)
    const note = await dm([`✅ **Pull request ready for your review** · #${job.where}`, `**Who asked:** ${job.who}`, `**What:** ${r.title}`, points(r.summary),
      r.decisions.length ? `**Please confirm:**\n${points(r.decisions, 4)}` : '', r.test.length ? `**How to check:**\n${points(r.test, 4)}` : '',
      r.sql ? '⚠️ Has a database migration.' : '', `**Review:** ${r.pr}`, 'Not merged, not live. GitHub tests are running.'].filter(Boolean).join('\n').slice(0, 1900))
    // Don't hold the next job while GitHub runs its tests.
    ciResult(r.pr).then(ci => dm(ci === 'passed' ? `🟢 GitHub tests passed: ${r.pr}` : ci === 'still running' ? `🟡 GitHub tests are still running, please look: ${r.pr}` : `🔴 GitHub tests ${ci}\nPlease don't merge yet: ${r.pr}`)).catch(e => log('ci', e.message))
  } catch (e) {
    log('build failed', job.title, e.message.slice(0, 300))
    await tell(job, `Dukkhito, **${job.title}** er kaj ta shesh korte parini. ${BOSS} ke janiyechi, uni dekhben.`)
    await dm(`❌ **Build failed, no pull request** · #${job.where}\n**Who:** ${job.who}\n**Wanted:** ${job.title}\n**Reason:** ${e.message.slice(0, 400)}\n${linkTo(job)}`)
  }
}

const channels = new Map()
async function channelName(id) {
  if (!channels.has(id)) channels.set(id, await api('GET', `/channels/${id}`).then(c => c.name + (c.topic ? ` (${c.topic})` : '')).catch(() => ''))
  return channels.get(id)
}

const handled = new Set()   // messages already covered by a reply
const talking = new Map()   // "channel:person" -> when the bot last answered them

async function answer(m, me, { tagged = true, dry = false } = {}) {
  if (handled.has(m.id)) return
  const at = x => Date.parse(x.timestamp)
  const [before, after] = await Promise.all([
    api('GET', `/channels/${m.channel_id}/messages?limit=40&before=${m.id}`),
    dry ? [] : api('GET', `/channels/${m.channel_id}/messages?limit=10&after=${m.id}`),
  ])
  const all = [...before.reverse(), m, ...after.reverse()]
  // Everything this person wrote in a row around the tag is one message.
  let a = before.length, b = a
  const joins = (x, y) => x && !handled.has(x.id) && x.author.id === m.author.id && Math.abs(at(x) - at(y)) < BURST_MS
  while (joins(all[a - 1], all[a])) a--
  while (joins(all[b + 1], all[b])) b++
  const said = all.slice(a, b + 1)
  // Everything in this message, plus the latest voice messages before it.
  const replied = said.map(x => x.referenced_message).filter(Boolean)
  const typing = () => { if (tagged && !dry) api('POST', `/channels/${m.channel_id}/typing`).catch(() => {}) }
  typing(); const tick = setInterval(typing, 8000)
  try {
  const spoken = all.slice(0, a).filter(x => x.attachments?.some(isVoice)).slice(-2)
  await openFiles([...said, ...replied, ...spoken])
  const line = x => ({
    from: x.author.id === me.id ? `${config.botName} (you)` : nameOf(x), time: x.timestamp, text: plain(x, me),
    ...(x.referenced_message && { replying_to: { from: x.referenced_message.author.id === me.id ? `${config.botName} (you)` : nameOf(x.referenced_message), text: plain(x.referenced_message, me).slice(0, 1500) } }),
  })
  let facts = ''; try { facts = readFileSync(join(HERE, 'knowledge.md'), 'utf8').slice(0, 8000) } catch {}
  const view = await systemView()
  const system = view && { live_since: view.live_since, built_not_live_yet: view.built_not_live_yet }
  const prompt = JSON.stringify({ now: new Date().toString(), channel: await channelName(m.channel_id), facts, system, on_hold: readText('holds.md'), can_request_build: devReady() && builders().includes(m.author.id), tagged, earlier_messages: all.slice(0, a).map(line), answer_this: said.map(line) }, null, 1)

    const near = all.slice(Math.max(0, a - 6), a).filter(x => at(said[0]) - at(x) < 30 * 60_000).reverse()
    const pics = await imagesOf([...said, ...replied, ...near])
    let text = await think(prompt, pics, view?.dir)
    if (dry) return { content: text }
    for (const x of said) handled.add(x.id)
    while (handled.size > 1000) handled.delete(handled.values().next().value)
    const last = said[said.length - 1], talk = `${m.channel_id}:${m.author.id}`
    if (text.includes('[[SILENT]]')) { log('silent', m.id); if (tagged) return; return void talking.delete(talk) }
    const emoji = text.match(/^\[\[REACT\s+(\S+?)\s*\]\]$/u)?.[1]
    if (emoji) {
      await api('PUT', `/channels/${m.channel_id}/messages/${last.id}/reactions/${encodeURIComponent(emoji)}/@me`)
        .catch(() => api('PUT', `/channels/${m.channel_id}/messages/${last.id}/reactions/${encodeURIComponent('👍')}/@me`))
      return void log('reacted', last.id)
    }
    const asked = m.author.id !== OWNER && text.match(/\[\[OWNER\b:?([\s\S]*?)\]\]/)
    let wantsOwner = false
    if (asked) {
      const note = asked[1].trim() || `Who: ${nameOf(m)}\nWants: ${plain(m, me).slice(0, 300)}`
      const where = (await channelName(m.channel_id)).split(' (')[0]
      // The note goes to the owner's DM; only if that fails is the owner tagged in the channel.
      await dmOwner(noteForOwner(note, where, `https://discord.com/channels/${m.guild_id || last.guild_id || '@me'}/${m.channel_id}/${last.id}`))
        .then(() => log('DM to owner for', last.id), e => { wantsOwner = true; log('DM failed:', e.message) })
    }
    const job = builders().includes(m.author.id) && devReady() && text.match(/\[\[BUILD\b\s*Title:\s*(.+?)\s*\n\s*Spec:\s*([\s\S]+?)\]\]\s*$/)
    text = text.replace(/\[\[(BUILD|OWNER)\b[\s\S]*?\]\]/g, '').replace(/\[\[[^\]]*\]\]/gu, '').trim().slice(0, 1900)
    if (!text) return
    if (wantsOwner) text += `\n<@${OWNER}>`
    const sent = await api('POST', `/channels/${m.channel_id}/messages`, {
      content: text, message_reference: { message_id: last.id, fail_if_not_exists: false },
      allowed_mentions: { parse: [], users: wantsOwner ? [OWNER] : [], replied_user: true },
    })
    talking.set(talk, Date.now())
    if (job) startBuild({ title: job[1].slice(0, 100), spec: job[2].trim().slice(0, 6000), who: nameOf(m), whoId: m.author.id, where: (await channelName(m.channel_id)).split(' (')[0], channel: m.channel_id, message: last.id, guild: m.guild_id || last.guild_id })
    log('answered', m.id, 'in', m.channel_id, 'with', sent.id)
    return sent
  } finally { clearInterval(tick) }
}

const seen = new Set(), recent = new Map(), settling = new Map(), queues = new Map()
let day = '', today = 0, waiting = 0
function onMessage(m, me) {
  if (!m.guild_id || m.author.bot || m.webhook_id || seen.has(m.id)) return
  const key = `${m.channel_id}:${m.author.id}`, now = Date.now()
  let tagged = m.mentions?.some(u => u.id === me.id) || [...me.roles].some(r => m.mention_roles?.includes(r) || m.content?.includes(`<@&${r}>`))
  const open = settling.get(key)
  if (!tagged && !open) {
    // No tag: only someone the bot was just talking with, and not when they address somebody else.
    const elsewhere = m.mentions?.length || m.mention_roles?.length || m.mention_everyone || (m.referenced_message && m.referenced_message.author.id !== me.id)
    if (elsewhere || now - (talking.get(key) || 0) > TALK_MS) return
  }
  seen.add(m.id); if (seen.size > 500) seen.delete(seen.values().next().value)
  tagged ||= !!open?.tagged
  clearTimeout(open?.timer)
  settling.set(key, { tagged, timer: setTimeout(() => { settling.delete(key); enqueue(m, me, tagged) }, SETTLE_MS) })
}

function enqueue(m, me, tagged) {
  const now = Date.now(), d = new Date().toDateString()
  if (d !== day) { day = d; today = 0 }
  const mine = (recent.get(m.author.id) || []).filter(t => now - t < PER_USER_MS)
  if (mine.length >= PER_USER || today >= PER_DAY || waiting >= MAX_WAITING) return log('skipped (limit)', m.id)
  recent.set(m.author.id, [...mine, now]); today++; waiting++
  // One reply at a time per channel; channels don't wait for each other.
  const q = (queues.get(m.channel_id) || Promise.resolve()).then(() => answer(m, me, { tagged }))
    .catch(e => log('failed', m.id, e.message)).finally(() => { waiting-- })
  queues.set(m.channel_id, q)
}

async function whoAmI() {
  const u = await api('GET', '/users/@me')
  const roles = new Set()
  for (const g of await api('GET', '/users/@me/guilds')) for (const r of await api('GET', `/guilds/${g.id}/roles`)) if (r.tags?.bot_id === u.id) roles.add(r.id)
  return { id: u.id, roles }
}

const ONLINE = { status: 'online', afk: false, since: null, activities: [{ name: 'Custom Status', type: 4, state: 'Mention me to talk' }] }

// One connection to Discord's gateway; resolves when it closes.
let session = null, seq = null, resumeUrl = null
function connect(me) {
  return new Promise(done => {
    const ws = new WebSocket((session && resumeUrl ? resumeUrl : 'wss://gateway.discord.gg') + '/?v=10&encoding=json')
    let beat, acked = true, over = false
    const send = (op, d) => { if (ws.readyState === 1) ws.send(JSON.stringify({ op, d })) }
    const end = code => { if (over) return; over = true; clearInterval(beat); clearTimeout(hello); try { ws.close(4000) } catch {} ; done(code) }
    const hello = setTimeout(() => end('no hello'), 20_000)
    const heartbeat = () => { if (!acked) return end('heartbeat lost'); acked = false; send(1, seq) }
    ws.onmessage = e => {
      const p = JSON.parse(e.data)
      if (p.s != null) seq = p.s
      if (p.op === 10) {
        clearTimeout(hello)
        beat = setInterval(heartbeat, p.d.heartbeat_interval)
        if (session) send(6, { token: token(), session_id: session, seq })
        else send(2, {
          token: token(), intents: 1 | 512 | 32768, // servers, server messages, message text
          properties: { os: process.platform, browser: 'bot', device: 'bot' },
          presence: ONLINE,
        })
      } else if (p.op === 11) acked = true
      else if (p.op === 1) send(1, seq)
      else if (p.op === 7) end('asked to reconnect')
      else if (p.op === 9) { if (!p.d) session = null; end('session invalid') }
      else if (p.t === 'READY') { session = p.d.session_id; resumeUrl = p.d.resume_gateway_url; send(3, ONLINE); log('online') }
      else if (p.t === 'RESUMED') { send(3, ONLINE); log('back online') }
      else if (p.t === 'MESSAGE_CREATE') onMessage(p.d, me)
    }
    ws.onclose = e => end(e.code)
    ws.onerror = () => end('connection error')
  })
}

const [flag, channel, message] = process.argv.slice(2)
if (flag === '--ask') {
  const view = await systemView()
  console.log(await think(JSON.stringify({ now: new Date().toString(), channel: 'test', facts: readText('knowledge.md'), system: view && { live_since: view.live_since, built_not_live_yet: view.built_not_live_yet }, on_hold: readText('holds.md'), can_request_build: devReady(), tagged: true, earlier_messages: [], answer_this: [{ from: 'Test', text: process.argv.slice(3).join(' ') }] }), [], view?.dir))
  process.exit(0)
}
if (flag === '--dm') { console.log('sent', (await dmOwner(readFileSync(0, 'utf8').trim())).id); process.exit(0) }
if (flag === '--try') {
  const me = await whoAmI(), [newest] = await api('GET', `/channels/${channel}/messages?limit=1`)
  const m = { id: String(BigInt(newest.id) + 1n), channel_id: channel, content: `<@${me.id}> ${process.argv.slice(5).join(' ')}`, timestamp: new Date().toISOString(), author: await api('GET', `/users/${message}`), mentions: [], attachments: [] }
  console.log((await answer(m, me, { dry: true }))?.content ?? '(no text reply)')
} else if (flag === '--answer' || flag === '--dry') {
  const me = await whoAmI()
  console.log((await answer(await api('GET', `/channels/${channel}/messages/${message}`), me, { dry: flag === '--dry' }))?.content ?? '(no text reply)')
} else {
  // One copy at a time, or every mention would be answered twice.
  const lock = createServer()
  await new Promise(r => { lock.once('error', () => { console.log('The bot is already running.'); process.exit(0) }); lock.listen(config.port || 48770, '127.0.0.1', r) })
  let me; while (!me) { try { me = await whoAmI() } catch (e) { log('cannot reach Discord:', e.message); await sleep(15_000) } }
  const cut = interrupted()
  if (cut) dm(`⚠️ **Development stopped when the bot restarted** · #${cut.where}\n**Who:** ${cut.who}\n**Wants:** ${cut.title}\nAsk ${cut.who} to request it again if it is still needed.\n${linkTo(cut)}`)
  for (let wait = 2000; ;) {
    const at = Date.now(), why = await connect(me)
    log('disconnected:', why)
    if ([4004, 4010, 4011, 4012, 4013, 4014].includes(why)) { log('Discord refused the bot; not retrying'); process.exit(1) }
    if ([4007, 4009].includes(why)) session = null
    wait = Date.now() - at > 60_000 ? 2000 : Math.min(wait * 2, 60_000)
    await sleep(wait)
  }
}
