// When is it the bot's turn? Like a person in a meeting: it listens to everybody and takes a turn when
//   - somebody begins with its name, or says something that is meant for it (judge decides; it reads
//     every sentence, because speech recognition often gets a name wrong),
//   - the person who called it goes on talking to it: one call by name is enough for a conversation,
//   - only one person is in the call.
// It lets people finish, waits for its turn when it is already answering, and stops when they talk over it.
const RATE = 16_000
const PAUSE = 800       // silence that ends what somebody says
const THINKING = 2600   // when the sentence is not finished: they are thinking, wait this long
const UNSURE = 1500     // the same while nobody can say whether it is finished
const FOLLOW = 180_000  // so long after it spoke, the same person needs no name
const BARGE = 700, BARGE_OTHERS = 1600 // talking this long over the bot stops it: who asked, anybody else
const GUESS = 350       // after this much silence the judge already thinks
const LATE = 3000       // words can be recognised a little after they were said
const LONGEST = 45 * RATE
const JUDGED_PER_MINUTE = 25 // sentences without its name

/** A name as it is spoken to somebody, not about them ("Jarvis er voice", "জার্ভিসের"). */
export function nameFinder(name, pattern) {
  const src = pattern || (/^jarvis$/i.test(name) ? 'j[aeo]+r+[vbw]+h?[ie]+[sc]|জ[াে]?র্?[ভবব়][িীে]?[সশষ]' : name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  // Also what it is often mistaken for: Jaris, Jarris, Jervis, জেরিস.
  const any = new RegExp(pattern || !/^jarvis$/i.test(name) ? src : `${src}|(?<!\\p{L})j[aeiou]+r+[vbwf]*h?[aeiou]+[szc]e?(?!\\p{L})|(?<![\\p{L}\\p{M}])জ[াে]?র্?[ভবফ]?[িীে]?[সশষ]`, 'iu')
  const first = new RegExp(`^[^\\p{L}]*(?:(?:hey|hi|hello|ok|okay|accha|achha|ei|oi|হেই|হ্যালো|হাই|আচ্ছা|এই|ওকে|ও)[^\\p{L}\\p{M}]+)*(?:${src})(?![\\p{L}\\p{M}'’]|\\s+(?:er|r|ke|ta|to|is|was|এর|কে|টা)(?![\\p{L}\\p{M}]))`, 'iu')
  return { any: t => any.test(t), first: t => first.test(t) }
}

// "... ar", "মানে", "তাহলে", "because": more is coming, whatever the punctuation says.
const GOES_ON = /(?:^|\s)(?:and|but|so|because|if|or|that|the|to|ar|ebong|kintu|mane|jodi|tahole|karon|je|আর|এবং|কিন্তু|মানে|যদি|তাহলে|কারণ|যে|তো|হচ্ছে|ধরো|ধরেন|যেমন|এখন|দেন|বা|ইয়ে|ইয়ে|এরকম)[\s.,।…]*$/iu
const plain = t => t.replace(/[\s.,।?!…]+/gu, ' ').trim()

/**
 * complete(id, text) -> Promise<boolean>: is the sentence finished? why(id, reason): for the log.
 * bot: { begin(id), feed(pcm), finish(), cut(), talking() }. judge(id, text, { named, follows }) -> Promise<boolean>.
 */
export function createTurns({ names, bot, judge, complete = async () => true, why = () => {}, now = Date.now }) {
  const people = new Map() // person -> what they are saying now
  const ended = []         // what was said a moment ago, for words that are recognised late
  const owner = new Map()  // person -> what the words belong to that are being recognised now
  const queue = []         // meant for the bot while it was busy with somebody else
  let caller = null, spokeAt = -Infinity, waiting = 0, open = null, alone = false, hushed = false, judged = []
  const mine = u => { u.taken = true; caller = u.id }
  const busy = () => Boolean(open) || bot.talking() || now() - waiting < 20_000
  const ms = u => u.loud * 1000 / RATE

  function begin(u) { // from now on the bot hears this person live
    if (bot.talking()) bot.cut()
    mine(u); open = u; waiting = 0; hushed = false
    bot.begin(u.id); for (const p of u.parts) bot.feed(p)
    u.parts = []
  }
  function finish(u) { bot.finish(); open = null; waiting = now() }
  function whole(u) { // all at once: it was finished before we knew
    if (u.taken) return
    if (busy() && u.id !== caller) { u.taken = true; if (queue.length < 5) queue.push(u); why(u.id, 'waits until I finished with somebody else'); return }
    begin(u); finish(u)
  }
  /** The judge's answer for these words; asked once. */
  function verdict(u) {
    if (u.verdict?.text === u.text) return u.verdict.answer
    if (!u.named && !u.follows) {
      judged = judged.filter(t => now() - t < 60_000)
      if (judged.length >= JUDGED_PER_MINUTE) return Promise.resolve(false)
      judged.push(now())
    }
    const how = { named: u.named, follows: u.follows }
    u.verdict = { text: u.text, answer: Promise.resolve(judge(u.id, u.text, how)).catch(() => u.named || (u.follows && /\?/.test(u.text))) }
    return u.verdict.answer
  }
  async function ask(u) {
    if (u.taken || !u.text) return
    // Probably not for the bot: one look at the complete sentence is enough.
    if (!u.named && !u.follows && u.text !== u.before) return
    const text = u.text
    const yes = await verdict(u)
    if (!yes && u.text === text && !u.taken && (u.named || u.follows)) why(u.id, u.named ? 'name heard, but not meant for me' : 'went on, but not meant for me')
    if (!yes || u.taken || u.text !== text) return
    if (u.endedAt) whole(u); else if (!busy() || u.id === caller) begin(u) // still talking: hear the rest live
  }
  function end(u) {
    people.delete(u.id)
    if (open === u) return finish(u)
    if (u.taken) return
    u.endedAt = now(); ended.push(u) // also when it was short or quiet: it may have been the name
    if (ms(u) >= 200) ask(u)
  }
  /** Did they finish, or are they only thinking? */
  function finished(u, silence) {
    if (silence > THINKING) return true
    if (!(open === u || u.named || u.follows || alone)) return true
    if (!u.text) return silence > UNSURE
    const text = plain(u.text)
    if (u.full?.text !== text) {
      const full = u.full = { text, yes: GOES_ON.test(u.text) ? false : undefined }
      if (full.yes === undefined) complete(u.id, u.text).then(y => { full.yes = y }, () => { full.yes = true })
    }
    return u.full.yes ?? silence > UNSURE
  }
  return {
    /** 16 kHz sound of one person; loud: a voice, not only noise. */
    hear(id, pcm, loud) {
      let u = people.get(id)
      if (!u) {
        if (!loud) return
        // The words of the last sentence are not complete yet: it is still the same one.
        const before = owner.get(id)
        if (before?.endedAt && !before.taken) { u = before; u.endedAt = 0; ended.splice(ended.indexOf(u), 1); u.last = now(); people.set(id, u) }
      }
      if (!u) {
        people.set(id, u = { id, parts: [], size: 0, loud: 0, at: now(), last: now(), text: '', follows: id === caller && (bot.talking() || now() - waiting < 20_000 || now() - spokeAt < FOLLOW) })
        if (owner.has(id)) owner.set(id, u)
      }
      if (loud) { u.last = now(); u.loud += pcm.length }
      if (open === u) return bot.feed(pcm)
      u.parts.push(pcm); u.size += pcm.length
      while (u.size > LONGEST) u.size -= u.parts.shift().length
      if (u.taken || open) return
      const over = bot.talking()
      if (over && ms(u) > (alone || id === caller ? BARGE : BARGE_OTHERS)) bot.cut()
      // Going on before the bot said anything: it belongs to the same question.
      if (!over && ms(u) > 300 && ((alone && !hushed) || (id === caller && now() - waiting < 20_000 && u.at - waiting < 2500))) begin(u)
    },
    /** What this person's ears recognise; grows until final. */
    text(id, text, final) {
      if (names.any(text) && !owner.has(id) && !people.has(id) && !ended.some(x => x.id === id && now() - x.endedAt < LATE)) why(id, 'name heard, but too late to take the turn')
      const u = owner.get(id) || people.get(id) || ended.findLast(x => x.id === id && now() - x.endedAt < LATE)
      if (final) owner.delete(id); else if (u) owner.set(id, u)
      if (!u) return
      const all = `${u.before || ''} ${text}`.trim()
      if (final) u.before = all
      u.text = all
      if (u.taken) return
      if (names.any(text)) u.named = true
      if (names.first(text)) { if (u.endedAt) whole(u); else if (!busy() || u.id === caller) begin(u) } else if (u.endedAt) ask(u)
    },
    /** Ten times a second. */
    tick() {
      const t = now()
      for (const u of [...people.values()]) {
        const silence = t - u.last
        if (silence > GUESS && finished(u, silence) && silence > PAUSE) end(u)
      }
      for (const u of people.values()) if (!u.taken && u.text && (u.named || u.follows) && t - u.last > GUESS && ms(u) >= 200) verdict(u)
      while (ended.length && t - ended[0].endedAt > 10_000) ended.shift()
      if (queue.length && !busy()) { const u = queue.shift(); if (t - u.endedAt < 60_000) { begin(u); finish(u) } }
    },
    /** The bot was heard until now. */
    spoke() { spokeAt = now() },
    /** Its turn is complete, also when it chose to say nothing. */
    done() { waiting = 0 },
    alone(yes) { alone = yes },
    /** Asked to be quiet: from now on only its name brings it back. */
    hush() { hushed = true; caller = null; queue.length = 0 },
    left(id) { const u = people.get(id); if (u) end(u); owner.delete(id) },
  }
}
