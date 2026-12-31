// What was said in this call, by whom. Every person has their own ears (live.mjs), so names are right
// also when people talk at the same time. It lives only in memory: clear() forgets everything.
// meetings.mjs keeps notes of past calls, when that is switched on.
export function createMemory({ nameOf, now = Date.now }) {
  const saying = new Map() // person -> what they are saying right now
  let lines = [], told = 0, alive = true
  const add = (at, name, text) => { if (alive && text.trim()) lines.push({ at, name, text: text.trim() }) }
  const show = l => `${l.name ? `${l.name}: ` : ''}${l.text}`
  const open = except => [...saying].filter(([id, s]) => id !== except && s.text).map(([id, s]) => ({ at: s.at, name: nameOf(id), text: s.text }))
  return {
    /** text grows until final. */
    heard(id, text, final) {
      const s = saying.get(id) || { at: now() }
      if (final) { saying.delete(id); add(s.at, nameOf(id), text) } else if (alive) saying.set(id, { ...s, text })
    },
    /** Their ears are closed: what was heard so far is kept. */
    close(id) { const s = saying.get(id); if (!s) return; saying.delete(id); add(s.at, nameOf(id), s.text || '') },
    said: text => add(now(), 'You', text),
    event: text => add(now(), '', text),
    /** What is new since the last time, without the bot's own words and what this person is saying now. */
    news(except) { const n = lines.slice(told).filter(l => l.name !== 'You'); told = lines.length; return [...n, ...open(except)].map(show).join('\n') },
    /** The last things that were said, to understand the next one. */
    last: (n, except) => [...lines.slice(-n), ...open(except)].map(show).join('\n'),
    text: () => [...lines, ...open()].sort((a, b) => a.at - b.at).map(l => `[${new Date(l.at).toTimeString().slice(0, 5)}] ${show(l)}`).join('\n'),
    /** What this person said lately. */
    by: (id, ms) => [...lines.filter(l => l.name === nameOf(id) && now() - l.at < ms).map(l => l.text), saying.get(id)?.text].filter(Boolean).join(' ').slice(-1200),
    /** Did anybody say something? */
    any: () => lines.some(l => l.name && l.name !== 'You'),
    clear() { alive = false; saying.clear(); lines = [] },
  }
}
