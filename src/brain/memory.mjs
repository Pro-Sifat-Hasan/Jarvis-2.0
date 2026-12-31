// The bot's own memory: one folder for each project, one short Markdown note for each topic, written by the bot
// itself while it works (<dataDir>/memory/<project>/<topic>.md). It is apart from the owner's notes. What it
// learned in private lies in "private" folders, and only the owner gets it, alone. You can read and edit all files.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clean } from './vault.mjs'

const MAX = 4000, MAX_TOPICS = 150
const slug = v => String(v || '').toLowerCase().replace(/^.*\//, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60)

export function createProjectMemory({ dir, main = 'general', now = Date.now }) {
  const ROOT = join(dir, 'memory')
  const folder = (project, secret) => join(ROOT, slug(project) || slug(main), ...(secret ? ['private'] : []))
  const names = d => { try { return readdirSync(d).filter(f => f.endsWith('.md')).sort() } catch { return [] } }
  const projects = () => { try { return readdirSync(ROOT, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) } catch { return [] } }
  const places = alone => (alone ? [false, true] : [false])
  const day = t => new Date(t).toISOString().slice(0, 10)
  return {
    /** The whole note for a topic; what was there before is kept once as .old. */
    save({ project, topic, text, secret = false, from = '' }) {
      const name = slug(topic), t = String(text || '').trim()
      if (!name || !t) return 'Give a topic and a text.'
      if (t.length > MAX) return `Too long: at most ${MAX} characters. Keep what matters, or split it into two topics.`
      if (clean(`${topic}\n${t}`) !== `${topic}\n${t}`) return 'Not saved: this looks like it holds a password, key or card number.'
      const d = folder(project, secret), f = join(d, `${name}.md`)
      if (!existsSync(f) && names(d).length >= MAX_TOPICS) return 'This project has too many notes. Put it into one that exists.'
      mkdirSync(d, { recursive: true })
      if (existsSync(f)) renameSync(f, `${f}.old`)
      writeFileSync(f, `<!-- ${day(now())}${from ? `, from ${String(from).replace(/[\r\n>]+/g, ' ').slice(0, 80)}` : ''} -->\n${t}\n`)
      return `Saved in my memory of ${slug(project) || slug(main)}: ${name}.`
    },
    read({ project, topic, alone = false }) {
      const found = places(alone).map(s => join(folder(project, s), `${slug(topic)}.md`)).filter(existsSync)
      return found.map(f => readFileSync(f, 'utf8')).join('\n') || 'There is no such note.'
    },
    forget({ project, topic }) {
      let n = 0
      for (const s of [false, true]) for (const end of ['.md', '.md.old']) { const f = join(folder(project, s), slug(topic) + end); if (slug(topic) && existsSync(f)) { rmSync(f); n++ } }
      return n ? 'Forgotten.' : 'There is no such note.'
    },
    /** One line for each note, newest first: project / topic: how it begins. */
    index({ alone = false, room = 5000 } = {}) {
      const all = projects().flatMap(p => places(alone).flatMap(s => names(folder(p, s)).map(f => ({ p, s, f, at: statSync(join(folder(p, s), f)).mtimeMs })))).sort((a, b) => b.at - a.at), out = []
      for (const x of all) {
        const text = readFileSync(join(folder(x.p, x.s), x.f), 'utf8').replace(/^<!--.*?-->\s*/, '').replace(/\s+/g, ' ')
        const l = `${x.p} / ${x.f.slice(0, -3)}${x.s ? ' (private)' : ''}: ${text.slice(0, 130)}`
        if ((room -= l.length) < 0) break
        out.push(l)
      }
      return out.join('\n')
    },
    /** Everything the team may know about one project, for its development. */
    all(project, room = 16_000) {
      const d = folder(project, false), out = []
      for (const f of names(d).sort((a, b) => statSync(join(d, b)).mtimeMs - statSync(join(d, a)).mtimeMs)) { const t = `## ${f.slice(0, -3)}\n${readFileSync(join(d, f), 'utf8')}`; if ((room -= t.length) < 0) break; out.push(t) }
      return out.join('\n')
    },
  }
}
