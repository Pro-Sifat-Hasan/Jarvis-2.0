// What Discord shows besides text: buttons, and forms with input boxes, choices and check marks.
// Only plain data here. bot.mjs sends it and handles the presses.
const cut = (t, n) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s }

const STYLE = { blue: 1, grey: 2, green: 3, red: 4 }
/** ['Do it', 'do:1', 'green'] or ['Open', 'https://…'] -> one row of at most five buttons. */
export const buttons = (...list) => [{ type: 1, components: list.filter(Boolean).slice(0, 5).map(([label, to, colour = 'grey']) => (/^https:\/\//.test(to) ? { type: 2, style: 5, label: cut(label, 80), url: to } : { type: 2, style: STYLE[colour], label: cut(label, 80), custom_id: to })) }]
export const COLOUR = { waiting: 0xF59E0B, done: 0x22C55E, off: 0x6B7280, failed: 0xEF4444 }

/** The small grey line under a message that says what was chosen, and no buttons any more. */
export const settled = (content, line) => ({ content: `${String(content || '').slice(0, 1700)}\n-# ${cut(line, 250)}`.trim(), components: [], allowed_mentions: { parse: [] } })

// ── Forms (Discord calls them modals) ──
/** fields: [{ id, label, hint, choices, several, must, value }]. Without choices it is an input box. */
export const form = (id, title, fields) => ({ type: 9, data: { custom_id: id, title: cut(title, 45), components: fields.slice(0, 5).map(f => ({
  type: 18, ...(f.label.length > 45 && !f.hint ? { label: f.short || 'Question', description: cut(f.label, 100) } : { label: cut(f.label, 45), ...(f.hint && { description: cut(f.hint, 100) }) }),
  component: f.choices
    ? { type: f.several ? 22 : 21, custom_id: f.id, required: Boolean(f.must), options: f.choices.slice(0, 10).map((c, i) => ({ value: String(i), label: cut(c, 100) })), ...(f.several && { min_values: f.must ? 1 : 0 }) }
    : { type: 4, custom_id: f.id, style: 2, required: Boolean(f.must), max_length: 1500 },
})) } })
/** One input box. */
export const box = (id, title, label) => form(id, title, [{ id: 'text', label, must: true }])
/** What was filled in: { id: text or [numbers of the choices] }. */
export const filled = data => Object.fromEntries((data?.components || []).map(c => c.component).filter(Boolean).map(c => [c.custom_id, c.type === 4 ? String(c.value || '').trim() : (c.values || (c.value == null ? [] : [c.value])).map(Number)]))

// ── Questions of the bot ──
/** The ASK block in an answer -> [{ text, choices, several }], at most four questions. */
export function questionsIn(answer) {
  const block = answer.match(/\[\[ASK\b\s*([\s\S]+?)\]\]/)?.[1], out = []
  for (const l of (block || '').split('\n').map(x => x.trim())) {
    const [, what, text] = l.match(/^(Question|Choice|Pick):\s*(.+)$/i) || []
    if (!what) continue
    if (/question/i.test(what)) out.push({ text: cut(text, 300), choices: [], several: false })
    else if (out.length && /choice/i.test(what)) out.at(-1).choices.push(cut(text, 80))
    else if (out.length) out.at(-1).several = /several|many|all/i.test(text)
  }
  for (const q of out) { q.choices = [...new Set(q.choices)].slice(0, 10); if (q.choices.length < 2) q.choices = [] }
  return out.slice(0, 4)
}
/** One question with a few choices is answered with one press; everything else opens a form. */
const quick = q => q.length === 1 && !q[0].several && q[0].choices.length > 0 && q[0].choices.length <= 4
const options = x => (x.choices.length ? `\n-# ${x.choices.join(' · ')}` : '')
export const questionText = (text, q) => [text, q.length === 1 ? `**${q[0].text}**${quick(q) ? '' : options(q[0])}` : q.map((x, i) => `${i + 1}. ${x.text}${options(x)}`).join('\n')].filter(Boolean).join('\n\n')
export const questionButtons = (id, q) => (quick(q) ? buttons(...q[0].choices.map((c, i) => [c, `ask:${id}:${i}`, i ? 'grey' : 'blue']), ['Something else…', `ask:${id}:form`]) : buttons(['Answer', `ask:${id}:form`, 'blue']))
export const questionForm = (id, q) => (quick(q) ? box(`ask:${id}:send`, 'Your answer', q[0].text)
  : form(`ask:${id}:send`, q.length > 1 ? 'A few questions' : 'One question', [...q.map((x, i) => ({ id: `q${i}`, label: x.text, short: `Question ${i + 1}`, choices: x.choices.length ? x.choices : null, several: x.several })), { id: 'text', label: 'Anything else?', hint: 'Only if you want to add something' }]))
/** The filled form in words. typed: only the person's own part. Empty when nothing was filled in. */
export function answersOf(q, got) {
  const one = q.map((x, i) => { const v = got[`q${i}`]; return typeof v === 'string' ? v : (v || []).map(n => x.choices[n]).filter(Boolean).join(', ') })
  const typed = [...one, got.text].filter(Boolean).join('\n')
  return { typed, text: typed && [...q.map((x, i) => one[i] && (q.length > 1 ? `${x.text} ${one[i]}` : one[i])), got.text].filter(Boolean).join('\n') }
}

// ── What waits for the owner's button ──
const PROPOSAL = {
  whatsapp_send: ['Send this on WhatsApp?', 'Send'], note_change: ['Change this in your notes?', 'Change it'], pr_merge: ['Merge this pull request?', 'Merge'], workflow_run: ['Start this workflow?', 'Start'],
  release_create: ['Publish this release?', 'Publish'], schedule_add: ['Shall I do this regularly?', 'Yes, do it'], schedule_remove: ['Stop this scheduled task?', 'Stop it'], issue_create: ['Open this issue?', 'Open it'], issue_comment: ['Post this comment?', 'Post'],
}
export function proposal(id, preview, kind) {
  const [title, yes] = PROPOSAL[kind] || ['Shall I do this?', 'Do it']
  // As plain text in a box, so nothing in it can look different from what it is.
  return { content: `**${title}**`, embeds: [{ color: COLOUR.waiting, description: `\`\`\`\n${preview.replaceAll('```', "'''").slice(0, 4000)}\n\`\`\`` }], allowed_mentions: { parse: [] },
    components: buttons([yes, `do:${id}`, 'green'], ['Change…', `ch:${id}`], ['Cancel', `no:${id}`, 'red']) }
}
