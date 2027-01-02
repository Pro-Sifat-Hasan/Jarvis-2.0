// The owner's daily standup, written from what they really did on GitHub.
// First the owner gets the draft in their private chat; at "postAt" exactly that text goes to the team's channel.
// Until then they can add something, post it at once or skip the day. Nothing is posted when there is nothing to say.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clean } from '../brain/vault.mjs'
import { atTime, DAYS, dayOf } from './schedule.mjs'

const DAY = 86_400_000, MINUTE = 60_000
const one = (t, n) => clean(String(t || '')).replace(/\s+/g, ' ').trim().slice(0, n)

const HISTORY = 'history(since:$since,author:{id:$me},first:100){nodes{oid message committedDate} pageInfo{hasNextPage endCursor}}'
const QUERY = `query($me:ID!,$since:GitTimestamp!){viewer{login repositories(first:15,affiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],ownerAffiliations:[OWNER,COLLABORATOR,ORGANIZATION_MEMBER],orderBy:{field:PUSHED_AT,direction:DESC}){nodes{
nameWithOwner pushedAt defaultBranchRef{name target{...on Commit{${HISTORY}}}} live:ref(qualifiedName:"LIVE"){target{...on Commit{${HISTORY}}}}
pullRequests(first:20,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title state createdAt mergedAt author{login} commits(last:40){nodes{commit{oid message committedDate author{user{login}}}}}}}}}}}`

const MORE = 'query($me:ID!,$since:GitTimestamp!,$owner:String!,$name:String!,$ref:String!,$after:String!){repository(owner:$owner,name:$name){ref(qualifiedName:$ref){target{...on Commit{history(since:$since,author:{id:$me},first:100,after:$after){nodes{oid message committedDate} pageInfo{hasNextPage endCursor}}}}}}}'

/** Everything the owner did on GitHub since then: [{ repo, commits: [{ at, what, live }], pull_requests }]. */
export async function workSince(since, { gh, skip = [], live = 'main' }) {
  const ask = async args => JSON.parse(await gh(['api', 'graphql', ...args])).data
  const me = (await ask(['-f', 'query={viewer{id}}'])).viewer.id
  const { viewer } = await ask(['-f', `query=${QUERY.replace('LIVE', `refs/heads/${live}`)}`, '-f', `me=${me}`, '-f', `since=${new Date(since).toISOString()}`])
  const hidden = new Set(skip.map(x => x.toLowerCase())), out = []
  for (const r of viewer.repositories.nodes) {
    if (Date.parse(r.pushedAt) < since || hidden.has(r.nameWithOwner.toLowerCase())) continue
    // A busy week has more than one page of commits.
    for (const [branch, name] of [[r.defaultBranchRef, r.defaultBranchRef?.name], [r.live, live]]) {
      const h = branch?.target?.history, [owner, repo] = r.nameWithOwner.split('/')
      for (let page = h?.pageInfo, n = 0; page?.hasNextPage && n < 10; n++) {
        const next = (await ask(['-f', `query=${MORE}`, '-f', `me=${me}`, '-f', `since=${new Date(since).toISOString()}`, '-f', `owner=${owner}`, '-f', `name=${repo}`, '-f', `ref=refs/heads/${name}`, '-f', `after=${page.endCursor}`])).repository.ref.target.history
        h.nodes.push(...next.nodes); page = next.pageInfo
      }
    }
    const onLive = r.live && r.defaultBranchRef?.name !== live ? new Set(r.live.target.history.nodes.map(c => c.oid)) : null
    const prs = r.pullRequests.nodes.filter(p => p.author?.login === viewer.login)
    const commits = new Map()
    for (const c of [...(r.defaultBranchRef?.target?.history?.nodes || []), ...(r.live?.target?.history?.nodes || []), ...prs.filter(p => p.state === 'OPEN').flatMap(p => p.commits.nodes.map(n => n.commit).filter(c => c.author?.user?.login === viewer.login).map(c => ({ ...c, pr: p.number })))]) {
      if (Date.parse(c.committedDate) < since || commits.has(c.oid) || /^Merge (branch|remote|pull)/.test(c.message)) continue
      commits.set(c.oid, { at: Date.parse(c.committedDate), what: one(c.message, 450), ...(c.pr && { only_in_open_pull_request: c.pr }), ...(onLive && { live: onLive.has(c.oid) }) })
    }
    const pulls = prs.filter(p => Math.max(Date.parse(p.createdAt), Date.parse(p.mergedAt) || 0) >= since).map(p => ({ number: p.number, title: one(p.title, 200), state: p.state.toLowerCase(), opened: Date.parse(p.createdAt), merged: Date.parse(p.mergedAt) || undefined }))
    if (commits.size || pulls.length) out.push({ repo: r.nameWithOwner, commits: [...commits.values()].sort((a, b) => a.at - b.at), pull_requests: pulls })
  }
  return out
}
/** The part of that work between two moments. */
export function between(work, from, to) {
  const inside = t => t >= from && t < to
  return work.map(r => ({ repo: r.repo, commits: r.commits.filter(c => inside(c.at)).map(({ at, ...c }) => c), pull_requests: r.pull_requests.filter(p => inside(p.opened) || inside(p.merged)).map(({ opened, merged, ...p }) => ({ ...p, opened: inside(opened), merged: inside(merged) })) }))
    .filter(r => r.commits.length || r.pull_requests.length)
}

export function layout({ name, day, today, before, beforeTitle }) {
  const list = l => l.map((x, i) => `${i + 1}. ${x}`).join('\n')
  const build = (a, b) => [`${titleOf(name)}\n🗓️ **${longDay(day)}**`, `**Today's plan**\n${list(a)}`, b.length && `**${beforeTitle}**\n${list(b)}`].filter(Boolean).join('\n\n')
  let a = today, b = before
  while (build(a, b).length > 1950 && (a.length > 3 || b.length)) if (b.length > 3 || a.length <= 3) b = b.slice(0, -1); else a = a.slice(0, -1)
  return build(a, b).slice(0, 1950)
}
const titleOf = name => `**📋 Daily Standup: ${name}**`
const longDay = t => { const d = new Date(t); return `${d.toLocaleDateString('en-GB', { weekday: 'long' })}, ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` }

/**
 * cfg: { channel, draftAt, postAt, until, days, skipRepos }. work(since): see workSince. calls(from, to): the calls the owner was in.
 * compose(facts): { today: [], before: [] }. dm(text, buttons) and recent(), post(text), edit(id, text) talk to Discord.
 */
export function createStandup({ dir, cfg = null, name, work, calls = () => [], compose, dm, recent, post, edit, paused = () => false, log = () => {}, now = Date.now }) {
  const FILE = join(dir, 'standup.json')
  const { draftAt = '18:00', postAt = '18:30', until = '22:00', days = ['sun', 'mon', 'tue', 'wed', 'thu', 'sat'] } = cfg || {}
  const load = () => { let s = {}; try { if (existsSync(FILE)) s = JSON.parse(readFileSync(FILE, 'utf8')) } catch {} ; return s.day === dayOf(now()) ? s : { day: dayOf(now()), state: 'none', extra: [] } }
  const save = s => { writeFileSync(`${FILE}.tmp`, JSON.stringify(s)); renameSync(`${FILE}.tmp`, FILE); return s }
  const works = t => days.includes(DAYS[new Date(t).getDay()])
  let line = Promise.resolve()
  const inLine = fn => (line = line.catch(() => {}).then(fn))
  /** Today's standup when it is in the channel already, also when somebody else posted it for the owner. */
  const posted = async () => (await recent()).find(m => m.content.startsWith(titleOf(name)) && m.content.includes(longDay(now())))

  async function write(s, change = '') {
    const midnight = atTime(now(), '00:00')
    let last = midnight; do last = atTime(last - DAY / 2, '00:00'); while (!works(last))
    const all = await work(last), old = (await recent()).filter(m => m.content.startsWith(titleOf(name)))
    const facts = { today: longDay(now()), work_today: between(all, midnight, now() + 1), calls_today: calls(midnight, now() + 1), day_before: longDay(last), work_day_before: between(all, last, midnight), calls_day_before: calls(last, midnight),
      earlier_standups: old.filter(m => !m.content.includes(longDay(now()))).slice(-2).map(m => m.content), owner_added: s.extra, ...(s.text && { current_text: s.text }), ...(change && { change_now: change }) }
    if (!facts.work_today.length && !facts.calls_today.length && !s.extra.length) return ''
    const r = await compose(facts), items = v => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x.trim()).map(x => one(x, 220).replace(/^\d+[.)]\s*/, '')).slice(0, 12)
    if (!items(r.today).length) return ''
    return layout({ name, day: now(), today: items(r.today), before: items(r.before), beforeTitle: last === atTime(midnight - DAY / 2, '00:00') ? "Yesterday's activity" : `Last workday, ${longDay(last).split(',')[0]}` })
  }
  async function show(s) {
    await dm(s.text ? `${s.goes ? `Your standup for today. I post it at ${s.goes}. Anything to add or change? Use the button, or just tell me here.` : 'Your standup for today. Press the button to post it.'}\n\n${s.text}` : 'I found no work of yours on GitHub today, so I have nothing to post in the standup. Tell me here what you did and I write it.', Boolean(s.text))
  }
  async function draft(change) {
    const s = load()
    if (change) s.extra = [...s.extra, change.slice(0, 1000)].slice(-10)
    s.text = await write(s, change)
    // Always a few minutes to read it, also when the PC was off at the usual time.
    s.goes = works(now()) && now() < atTime(now(), until) ? clock(Math.max(atTime(now(), postAt), now() + 15 * MINUTE)) : ''
    s.state = 'draft'; save(s); await show(s); log('standup draft', s.text ? 'sent' : 'empty')
    return s
  }
  async function send() {
    const s = load(), there = await posted()
    if (there) { save({ ...s, state: 'posted', message: there.id, text: there.content }); return 'It is in the channel already.' }
    if (!s.text) return 'There is nothing to post yet.'
    const m = await post(s.text)
    save({ ...s, state: 'posted', message: m.id }); log('standup posted', m.id)
    return 'Posted.'
  }
  return {
    state: () => (cfg ? load() : null),
    /** What it would write now; changes nothing. */
    preview: () => write({ extra: [] }),
    /** Called every minute. */
    tick: () => inLine(async () => {
      if (!cfg || paused() || !works(now())) return
      const s = load(), late = now() >= atTime(now(), until)
      if (s.tried && now() - s.tried < 5 * MINUTE) return
      try {
        if (s.state === 'none' && now() >= atTime(now(), draftAt) && !late) {
          const there = await posted()
          if (there) return void save({ ...s, state: 'posted', message: there.id, text: there.content })
          await draft()
        } else if (s.state === 'draft' && s.text && s.goes && now() >= atTime(now(), s.goes)) {
          if (now() < atTime(now(), until) + 30 * MINUTE) await send()
          else { save({ ...s, state: 'missed' }); await dm('I could not post your standup in time today, so it is not in the channel. Tell me here if I should still post it.', false) }
        }
      } catch (e) {
        const n = (s.failed || 0) + 1
        save({ ...load(), tried: now(), failed: n }); log('standup failed:', e.message.slice(0, 200))
        if (n === 3) await dm(`I have a problem with your standup and keep trying: ${e.message.slice(0, 200)}`, false).catch(() => {})
      }
    }),
    /** The owner says something about it. Returns what to tell them; '' when they got the new draft. */
    say: (word, text = '') => inLine(async () => {
      if (!cfg) return 'The standup is not set up.'
      const s = load()
      if (word === 'skip') { if (s.state === 'posted') return 'It is posted already.'; save({ ...s, state: 'skipped' }); return 'Skipped. No standup today.' }
      if (word === 'post') { if (!s.text) { await draft(); return '' } return send() }
      if (s.state !== 'posted') { await draft(text); return '' }
      s.extra = [...s.extra, text.slice(0, 1000)].slice(-10)
      const better = await write(s, text)
      if (!better) return 'I could not change it.'
      await edit(s.message, better); save({ ...s, text: better })
      return 'The posted standup is changed.'
    }),
  }
}
const clock = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
