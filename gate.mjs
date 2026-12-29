// Decides whether the bot may be heard in a call. The speech model sometimes answers talk that was
// not meant for it, so this is decided here: somebody said its name, the same person goes on right after it spoke,
// or it brings the result of something it was asked to look up.
const FOLLOW_MS = 15_000, NAMED_MS = 60_000, RESULT_MS = 60_000

/** Names as a RegExp source in config.call.names; the default knows "Jarvis" in both scripts. */
export function createGate({ name, names, now = Date.now }) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const called = new RegExp(names || (/^jarvis$/i.test(name) ? 'j[aeo]+r+[vbw]+h?[ie]+[sc]|জ[াে]?র্?[ভবব়][িীে]?[সশষ]' : escaped), 'i')
  let namedAt = -Infinity, spokeUntil = -Infinity, resultAt = -Infinity, allowed = false, tail = '', speaking = null, caller = null
  const decide = () => {
    if (allowed) return true
    const t = now()
    if (t - namedAt < NAMED_MS || t - resultAt < RESULT_MS || (t - spokeUntil < FOLLOW_MS && speaking === caller)) { allowed = true; namedAt = resultAt = -Infinity }
    return allowed
  }
  return {
    /** What people said, in pieces. True when the name was in it. */
    heard(text) {
      tail = (tail + text).slice(-200)
      if (!called.test(tail)) return false
      namedAt = now(); tail = ''; caller = speaking
      return true
    },
    open: decide,
    /** Who is talking now. */
    speaker(id) { speaking = id },
    /** It was heard until then. */
    spoke(until) { spokeUntil = Math.max(spokeUntil, until) },
    result() { resultAt = now() },
    done() { allowed = false; tail = '' },
  }
}
