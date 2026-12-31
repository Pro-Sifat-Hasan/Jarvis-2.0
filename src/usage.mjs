// The meter: what every call to Claude used, one line each in <dataDir>/usage.jsonl.
// Costs are what the API would charge; on a Claude plan they only show how much of your limits is used.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function createUsage({ dir, dailyUsd = 0, keepDays = 60, now = Date.now }) {
  const FILE = join(dir, 'usage.jsonl')
  const dayOf = t => new Date(t).toDateString()
  const all = () => { try { return readFileSync(FILE, 'utf8').split('\n').flatMap(l => { try { return l ? [JSON.parse(l)] : [] } catch { return [] } }) } catch { return [] } }
  const sum = list => list.reduce((s, x) => ({ calls: s.calls + 1, tokens: s.tokens + x.in + x.out + x.cached, fresh: s.fresh + x.in + x.out, usd: s.usd + x.usd }), { calls: 0, tokens: 0, fresh: 0, usd: 0 })
  const short = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
  const line = s => `${s.calls} calls, ${short(s.tokens)} tokens (${short(s.fresh)} new, the rest from the cache), about $${s.usd.toFixed(2)}`
  return {
    /** result: the last line of a Claude Code run. */
    add(purpose, model, result) {
      const u = result?.usage || {}
      const x = { at: now(), purpose, model, in: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), cached: u.cache_read_input_tokens || 0, out: u.output_tokens || 0, usd: result?.total_cost_usd || 0 }
      try { appendFileSync(FILE, JSON.stringify(x) + '\n') } catch {}
      return x
    },
    /** Is today's limit used up, or nearly? 0 = no limit. */
    today() {
      const usd = sum(all().filter(x => dayOf(x.at) === dayOf(now()))).usd
      return { usd, limit: dailyUsd, near: dailyUsd > 0 && usd >= dailyUsd * 0.8, over: dailyUsd > 0 && usd >= dailyUsd }
    },
    report() {
      const list = all(), today = list.filter(x => dayOf(x.at) === dayOf(now())), week = list.filter(x => now() - x.at < 7 * 86_400_000)
      const by = Object.entries(Object.groupBy(week, x => x.purpose)).map(([p, l]) => [p, sum(l)]).sort((a, b) => b[1].usd - a[1].usd).slice(0, 6)
      return [`**Today:** ${line(sum(today))}${dailyUsd ? ` of $${dailyUsd}` : ''}`, `**Last 7 days:** ${line(sum(week))}`, ...by.map(([p, s]) => `• ${p}: ${s.calls} calls, about $${s.usd.toFixed(2)}`)].join('\n')
    },
    tidy() { const l = all(), keep = l.filter(x => now() - x.at < keepDays * 86_400_000); if (keep.length < l.length) writeFileSync(FILE, keep.map(x => JSON.stringify(x) + '\n').join('')) },
  }
}
