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

/** Takes n samples from every person's queue (a list of Int16Array) and adds them up. */
export function mix(queues, n) {
  const sum = new Int32Array(n)
  for (const q of queues) for (let i = 0; i < n && q.length;) {
    const part = q[0], take = Math.min(part.length, n - i)
    for (let k = 0; k < take; k++) sum[i + k] += part[k]
    i += take
    if (take === part.length) q.shift(); else q[0] = part.subarray(take)
  }
  return Int16Array.from(sum, v => Math.max(-32768, Math.min(32767, v)))
}
