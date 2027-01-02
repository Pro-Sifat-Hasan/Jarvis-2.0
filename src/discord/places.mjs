// Which channels everybody on the server can read. What is said in the others stays there.
import { api } from './api.mjs'

const VIEW = 1024n, known = new Map()
async function guildOf(id) {
  if (!(Date.now() - known.get(id)?.at < 5 * 60_000)) {
    const [channels, roles, threads] = await Promise.all([api('GET', `/guilds/${id}/channels`), api('GET', `/guilds/${id}/roles`), api('GET', `/guilds/${id}/threads/active`).then(t => t.threads, () => [])])
    known.set(id, { at: Date.now(), channels: new Map([...channels, ...threads].map(c => [c.id, c])), everyone: BigInt(roles.find(r => r.id === id)?.permissions || 0) })
  }
  return known.get(id)
}
/** Can everybody on the server read this channel? */
export function readableByAll(c, guild, everyone, parent = null) {
  if (c.type === 12) return false // a private thread
  const o = ([10, 11].includes(c.type) ? parent : c)?.permission_overwrites?.find(x => x.id === guild)
  if ([10, 11].includes(c.type) && !parent) return false
  if (o && BigInt(o.deny || 0) & VIEW) return false
  return Boolean((o && BigInt(o.allow || 0) & VIEW) || everyone & VIEW)
}
const open = (c, guild, g) => readableByAll(c, guild, g.everyone, g.channels.get(c.parent_id))
/** Unsure is no. */
export async function isOpen(guild, channel) { try { const g = await guildOf(guild), c = g.channels.get(channel); return Boolean(c) && open(c, guild, g) } catch { return false } }
export async function openChannels(guild, all = false) { const g = await guildOf(guild); return [...g.channels.values()].filter(c => [0, 5, 10, 11, ...(all ? [12] : [])].includes(c.type) && (all || open(c, guild, g))) }
export async function messagesOf(channel, limit = 25, chars = 500) {
  const list = await api('GET', `/channels/${channel}/messages?limit=${limit}`)
  return list.reverse().map(m => {
    let t = m.content || ''
    for (const u of m.mentions || []) t = t.replaceAll(`<@${u.id}>`, `@${u.global_name || u.username}`)
    for (const e of m.embeds || []) t += ` ${[e.title, e.description, ...(e.fields || []).map(f => `${f.name}: ${f.value}`)].filter(Boolean).join(' ')}`
    if (m.attachments?.length) t += ` [${m.attachments.length} file(s)]`
    return `[${new Date(m.timestamp).toString().slice(4, 21)}] ${m.author.global_name || m.author.username}: ${t.replace(/\s+/g, ' ').slice(0, chars)}`
  }).join('\n')
}
