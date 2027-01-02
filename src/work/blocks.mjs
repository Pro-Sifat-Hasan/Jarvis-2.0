/** The BUILD block in an answer. Another repository only when "repos" says so. */
export function buildIn(text, { may, repos = false }) {
  const x = may && text.match(/\[\[BUILD\b\s*Title:[ \t]*(.+?)[ \t]*\n(?:[ \t]*Repo:[ \t]*(\S*)[ \t]*\n)?(?:[ \t]*Issue:[ \t]*#?(\d*)[ \t]*\n)?\s*Spec:\s*([\s\S]+?)\]\]/)
  if (!x || (x[2] && !(repos && /^[\w.-]+\/[\w.-]+$/.test(x[2])))) return null
  return { title: x[1].slice(0, 100), spec: x[4].trim().slice(0, 6000), ...(x[2] && { repo: x[2] }), ...(Number(x[3]) && { issue: Number(x[3]) }) }
}
/** The TASK blocks in an answer: work for the background, at most three side by side. */
export const tasksIn = text => [...text.matchAll(/\[\[TASK\b\s*Title:[ \t]*(.+?)[ \t]*\n\s*Task:\s*([\s\S]+?)\]\](?!\])/g)].slice(0, 3).map(x => ({ title: x[1].slice(0, 100), task: x[2].trim().slice(0, 6000) }))
/** What it wants to say as a voice message, or ''. */
export const voiceIn = text => text.match(/\[\[VOICE\b:?\s*([\s\S]+?)\]\]/)?.[1].trim() || ''
/** [[WEEKLY DRAFT 2027-01-08: wishes]], [[WEEKLY CHANGE: …]] or [[WEEKLY POST]] */
export function weeklyIn(text) {
  const m = text.match(/\[\[WEEKLY\s+(DRAFT|CHANGE|POST)\b\s*(\d{4}-\d\d-\d\d)?\s*:?([\s\S]*?)\]\]/)
  return m && { word: m[1].toLowerCase(), day: m[2] || '', text: m[3].trim() }
}
