// "How far are you?" while the bot works in its browser: they get one picture of its screen, and the work goes on.
const ASKS = [
  /\b(how far|progress|any update|update (dao|den)|what('?s| is| are) (the status|you doing|happening)|still working|screen ?shots?|show (me )?(your|the) screen)\b/i,
  /\b(kot[ao]\s?d[uo]+r|kot[ao]tuku|ki (kaj )?(korte?[cs]h?[oei]|korcho|koro|kortes?o|obost?ha)|k[ao]j (kemon|koto)|screen (dao|den|dekha\w*)|hoi(se|lo|che|yeche) ?(naki|\?))/i,
  /কত ?দূর|কতদুর|কতটুকু|কি (কাজ )?কর(ছ|তেছ|তাছ)|কী (কাজ )?কর(ছ|তেছ)|কি অবস্থা|কী অবস্থা|স্ক্রিন ?শট|স্ক্রিন দেখা/,
]
export const asksProgress = text => { const t = String(text || '').replace(/<@[!&]?\d+>/g, '').trim(); return t.length > 0 && t.length <= 90 && ASKS.some(r => r.test(t)) }
