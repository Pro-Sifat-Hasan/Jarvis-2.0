/** The BUILD block in an answer. Another repository only when "repos" says so. */
export function buildIn(text, { may, repos = false }) {
  const x = may && text.match(/\[\[BUILD\b\s*Title:[ \t]*(.+?)[ \t]*\n(?:[ \t]*Repo:[ \t]*(\S*)[ \t]*\n)?(?:[ \t]*Issue:[ \t]*#?(\d*)[ \t]*\n)?\s*Spec:\s*([\s\S]+?)\]\]/)
  if (!x || (x[2] && !(repos && /^[\w.-]+\/[\w.-]+$/.test(x[2])))) return null
  return { title: x[1].slice(0, 100), spec: x[4].trim().slice(0, 6000), ...(x[2] && { repo: x[2] }), ...(Number(x[3]) && { issue: Number(x[3]) }) }
}
