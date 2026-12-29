// Small helpers for raw 16-bit sound.
const samples = b => new Int16Array(b.buffer, b.byteOffset, b.length >> 1)
export const toSamples = b => samples(b.byteOffset % 2 ? Uint8Array.from(b) : b) // copied when it starts at an odd place

/** 24 kHz mono (the speech service) to 48 kHz stereo (Discord). */
export function pcmForDiscord(b) {
  const x = toSamples(b), out = new Int16Array(x.length * 4)
  for (let i = 0; i < x.length; i++) {
    const half = (x[i] + (x[i + 1] ?? x[i])) >> 1
    out[i * 4] = out[i * 4 + 1] = x[i]; out[i * 4 + 2] = out[i * 4 + 3] = half
  }
  return Buffer.from(out.buffer)
}

/** Somebody is talking, not only breathing or a fan. */
export const loud = x => { let e = 0; for (const v of x) e += v * v; return e / x.length > 400 * 400 }

/** Many small pieces as one. */
export function join(parts) {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of parts) { out.set(p, i); i += p.length }
  return out
}
