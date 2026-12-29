// Turns "@Name" in an answer into a real Discord mention. Discord only pings <@id>; a typed name is plain text.
const MAX_PINGS = 5
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const straight = s => s.replace(/[‘’]/g, "'")

/** people: [{ id, names }]. Returns the text with mentions, and the ids that may be pinged. */
export function withMentions(text, people) {
  const byName = new Map()
  for (const p of people) for (const n of p.names) {
    const key = straight(n || '').trim().toLowerCase()
    if (key) byName.set(key, byName.has(key) && byName.get(key) !== p.id ? null : p.id) // null: two people share it, so nobody is pinged
  }
  if (!byName.size) return { text, users: [] }
  const users = new Set()
  // The longest name first, so "@Al Rahim" is not read as "@Al". Code stays as it is.
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(n => escape(n).replace(/'/g, "['‘’]"))
  const find = new RegExp(`(\`\`\`[\\s\\S]*?\`\`\`|\`[^\`\\n]*\`)|(?<![\\p{L}\\p{N}_.@<])@(${names.join('|')})(?![\\p{L}\\p{N}_])`, 'giu')
  const out = text.replace(find, (all, code, name) => {
    const id = !code && byName.get(straight(name).toLowerCase())
    if (!id || (!users.has(id) && users.size >= MAX_PINGS)) return all
    users.add(id)
    return `<@${id}>`
  })
  return { text: out, users: [...users] }
}
