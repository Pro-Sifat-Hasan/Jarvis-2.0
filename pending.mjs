// One reply for everything a person writes in a row. From the moment their message waits for an
// answer until that answer is sent, whatever they add belongs to it: the unfinished answer is
// dropped and the bot thinks again, about all of it.
export const AGAIN = Symbol('again')

/** max: how often thinking may start again; maxMs: after this long the answer goes out as it is. */
export function createTurn(m, { tagged = false, listening = false, max = 5, maxMs = 4 * 60_000, now = Date.now } = {}) {
  let stop = null, fresh = false, closed = false, restarts = 0, began = null
  return {
    messages: [m], tagged, listening, lastAt: now(),
    get last() { return this.messages.at(-1) },
    get closed() { return closed },
    get fresh() { return fresh },
    /** Takes one more message in. False = too late: it needs an answer of its own. */
    add(x, isTagged = false) {
      if (closed || (began !== null && (restarts >= max || now() - began > maxMs))) return false
      this.messages.push(x); this.lastAt = now()
      if (isTagged) { this.tagged = true; this.listening = false }
      if (began !== null && !fresh) { fresh = true; restarts++; stop.abort() }
      return true
    },
    /** Starts (again) with everything so far. The signal stops the thinking when more arrives. */
    begin() { began ??= now(); fresh = false; stop = new AbortController(); return stop.signal },
    /** The answer goes out now. False = something came in meanwhile, so think again. */
    close() { if (fresh) return false; closed = true; return true },
  }
}

/** Splits a channel's messages (oldest first) into what this person wrote and everything else up to there. */
export function withAdded(all, said, added) {
  const at = x => BigInt(x.id), order = (x, y) => (at(x) < at(y) ? -1 : at(x) > at(y) ? 1 : 0)
  const mine = [...new Map([...added, ...said].map(x => [x.id, x])).values()].sort(order)
  const ids = new Set(mine.map(x => x.id)), end = at(mine.at(-1))
  return { said: mine, earlier: all.filter(x => !ids.has(x.id) && at(x) < end) }
}
