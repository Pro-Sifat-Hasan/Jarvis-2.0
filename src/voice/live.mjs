// Google's Gemini Live API, in two parts like a person: ears that write down everything as it is
// said (startEar), and a mouth that hears only what is meant for it and answers aloud (startLive).
// Nothing here knows about Discord; call.mjs connects them.
const URL_LIVE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
export const LIVE_MODEL = 'gemini-live-1', EAR_MODEL = 'gemini-3.5-transcribe-live'
const sound = pcm => ({ realtimeInput: { audio: { data: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } })

/** One connection that renews itself. setup(handle) -> first message; closed(reason) when it cannot go on. */
async function session({ key, setup, message, closed, log, what }) {
  let ws, handle = null, over = false, ready = false, failures = 0, renewing = false
  const open = () => new Promise((ok, fail) => {
    const mine = new WebSocket(URL_LIVE, { headers: { 'x-goog-api-key': key } })
    mine.binaryType = 'arraybuffer'
    const slow = setTimeout(() => { fail(new Error('the speech service did not answer')); mine.close() }, 15_000)
    mine.onopen = () => mine.send(JSON.stringify(setup(handle)))
    mine.onerror = () => {}
    mine.onclose = e => {
      clearTimeout(slow); fail(new Error(`speech service closed: ${e.code} ${e.reason}`.slice(0, 250)))
      if (mine === ws && !over) { ready = false; renew(`${e.code} ${e.reason}`) }
    }
    mine.onmessage = e => {
      const m = JSON.parse(typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString('utf8'))
      if (m.setupComplete) { clearTimeout(slow); const old = ws; ws = mine; ready = true; old?.close(); return ok() }
      if (mine !== ws || over) return
      if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) handle = m.sessionResumptionUpdate.newHandle
      if (m.goAway) renew('goAway')
      if (m.serverContent) failures = 0
      message(m)
    }
  })
  async function renew(why) {
    if (over || renewing) return
    renewing = true
    log(`call: renewing the ${what}: ${why}`.slice(0, 200))
    while (!over) {
      if (++failures > 4) { over = true; closed(why); break }
      if (failures > 1) await new Promise(r => setTimeout(r, 1500 * failures))
      if (over) break
      try { await open(); if (over) ws.close(); break } catch (e) { why = e.message; handle = null }
    }
    renewing = false
  }
  await open()
  return {
    send(o) { if (!ready || ws.readyState !== 1) return false; ws.send(JSON.stringify(o)); return true },
    close() { over = true; ready = false; try { ws.close() } catch {} },
  }
}

/** on.text(text, final): what is being said; it grows until final. */
export async function startEar({ key, model = EAR_MODEL, words = [], languages = [], on, log = () => {} }) {
  const s = await session({
    key, log, what: 'ears', closed: on.closed,
    setup: () => ({ setup: { model: `models/${model}`, generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: { ...(words.length && { customVocabulary: words.slice(0, 200) }), ...(languages.length && { languageCodes: languages }) } } }),
    message(m) {
      const c = m.serverContent
      if (c?.interimInputTranscription?.text) on.text(c.interimInputTranscription.text, false)
      if (c?.inputTranscription?.text) on.text(c.inputTranscription.text, true)
    },
  })
  return { /** false: not now, keep it. */ hear: pcm => s.send(sound(pcm)), close: s.close }
}

/** on.audio(pcm 24 kHz mono), on.said(text), on.done() after a spoken turn, on.tool(name, text) -> Promise<text>, on.closed(reason).
 * voice: one of Google's voices; Charon is a man's.
 * tools: [[name, when to use it, what to pass]]; without the last one nothing is passed. */
export async function startLive({ key, model = LIVE_MODEL, voice = 'Charon', tools = [], system, on, log = () => {} }) {
  const cancelled = new Set()
  const declare = ([name, description, text]) => ({ name, description, behavior: 'NON_BLOCKING', ...(text && { parameters: { type: 'OBJECT', properties: { text: { type: 'STRING', description: text } }, required: ['text'] } }) })
  const s = await session({
    key, log, what: 'voice', closed: on.closed,
    setup: handle => ({ setup: {
      model: `models/${model}`,
      generationConfig: { responseModalities: ['AUDIO'], ...(voice && { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }) },
      systemInstruction: { parts: [{ text: system }] },
      ...(tools.length && { tools: [{ functionDeclarations: tools.map(declare) }] }),
      realtimeInputConfig: { automaticActivityDetection: { disabled: true } }, // turns.mjs decides when it is its turn
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: handle ? { handle } : {},
      outputAudioTranscription: {},
    } }),
    message(m) {
      for (const id of m.toolCallCancellation?.ids || []) cancelled.add(id)
      for (const c of m.toolCall?.functionCalls || []) tool(c)
      const c = m.serverContent
      if (!c) return
      for (const p of c.modelTurn?.parts || []) if (p.inlineData?.data) on.audio(Buffer.from(p.inlineData.data, 'base64'))
      if (c.outputTranscription?.text) on.said?.(c.outputTranscription.text)
      if (c.turnComplete) on.done?.()
    },
  })
  async function tool(call) {
    let result
    try { result = await on.tool(call.name, String(call.args?.text || '').slice(0, 3000)) } catch (e) { log('call:', call.name, 'failed:', e.message.slice(0, 150)); result = 'That failed. Say that you could not check it right now.' }
    if (!cancelled.delete(call.id)) s.send({ toolResponse: { functionResponses: [{ id: call.id, name: call.name, response: { result }, scheduling: 'WHEN_IDLE' }] } })
  }
  return {
    start: () => s.send({ realtimeInput: { activityStart: {} } }),
    hear: pcm => s.send(sound(pcm)),
    end: () => s.send({ realtimeInput: { activityEnd: {} } }),
    /** Something it should know without answering. */
    note: text => s.send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: false } }),
    close: s.close,
  }
}
