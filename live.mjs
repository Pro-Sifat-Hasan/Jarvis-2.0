// A live spoken conversation with Google's Gemini Live API: sound in, sound out.
// It knows nothing about Discord; call.mjs connects the two.
const URL_LIVE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
export const LIVE_MODEL = 'gemini-live-1'

/**
 * on.audio(pcm 24 kHz mono), on.interrupted(), on.done() after each spoken turn,
 * on.lookUp(question) -> Promise<text>, on.closed(reason) when it cannot go on.
 */
export async function startLive({ key, model = LIVE_MODEL, voice, system, on, log = () => {} }) {
  let ws, handle = null, over = false, ready = false, failures = 0
  const cancelled = new Set()
  const send = o => { if (ready && ws?.readyState === 1) ws.send(JSON.stringify(o)) }
  const setup = () => ({ setup: {
    model: `models/${model}`,
    generationConfig: { responseModalities: ['AUDIO'], ...(voice && { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }) },
    systemInstruction: { parts: [{ text: system }] },
    tools: [{ functionDeclarations: [{
      name: 'look_up', behavior: 'NON_BLOCKING',
      description: 'Looks up a question about the product or the team\'s work in the real code and notes. Takes 10 to 40 seconds. Use it for every question about how the product works, what is live or what was decided, unless the answer is in your facts.',
      parameters: { type: 'OBJECT', properties: { question: { type: 'STRING', description: 'The complete question in English, understandable on its own' } }, required: ['question'] },
    }] }],
    realtimeInputConfig: { automaticActivityDetection: { startOfSpeechSensitivity: 'START_SENSITIVITY_LOW', silenceDurationMs: 700 } },
    contextWindowCompression: { slidingWindow: {} },
    sessionResumption: handle ? { handle } : {},
    inputAudioTranscription: {}, outputAudioTranscription: {},
  } })

  async function tool(call) {
    let answer
    try { answer = call.name === 'look_up' ? await on.lookUp(String(call.args?.question || '').slice(0, 1000)) : 'Unknown function.' } catch (e) { log('look-up failed:', e.message.slice(0, 150)); answer = 'The look-up failed. Say that you could not check it right now.' }
    if (cancelled.delete(call.id)) return
    send({ toolResponse: { functionResponses: [{ id: call.id, name: call.name, response: { result: answer }, scheduling: 'WHEN_IDLE' }] } })
  }

  const open = () => new Promise((ok, fail) => {
    ready = false
    const mine = ws = new WebSocket(URL_LIVE, { headers: { 'x-goog-api-key': key } })
    mine.binaryType = 'arraybuffer'
    const slow = setTimeout(() => { fail(new Error('the speech service did not answer')); mine.close() }, 15_000)
    mine.onopen = () => mine.send(JSON.stringify(setup()))
    mine.onerror = () => {}
    mine.onclose = e => {
      clearTimeout(slow)
      fail(new Error(`speech service closed: ${e.code} ${e.reason}`.slice(0, 250)))
      if (mine === ws && ready && !over) { ready = false; again(`${e.code} ${e.reason}`) }
    }
    mine.onmessage = e => {
      if (mine !== ws || over) return
      const m = JSON.parse(typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString('utf8'))
      if (m.setupComplete) { clearTimeout(slow); ready = true; return ok() }
      if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) handle = m.sessionResumptionUpdate.newHandle
      if (m.goAway) { log('live: renewing the connection'); again('goAway') }
      for (const id of m.toolCallCancellation?.ids || []) cancelled.add(id)
      for (const c of m.toolCall?.functionCalls || []) tool(c)
      const s = m.serverContent
      if (!s) return
      failures = 0
      if (s.interrupted) on.interrupted?.()
      for (const p of s.modelTurn?.parts || []) if (p.inlineData?.data) on.audio(Buffer.from(p.inlineData.data, 'base64'))
      if (s.inputTranscription?.text) on.heard?.(s.inputTranscription.text)
      if (s.outputTranscription?.text) on.said?.(s.outputTranscription.text)
      if (s.turnComplete) on.done?.()
    }
  })
  async function again(why) {
    if (over) return
    const old = ws
    while (!over) {
      if (++failures > 4) { over = true; return on.closed?.(why) }
      if (failures > 1) await new Promise(r => setTimeout(r, 1500 * failures))
      if (over) return
      try { await open(); old.close(); return } catch (e) { log('live:', e.message); why = e.message; handle = null }
    }
  }

  await open()
  return {
    /** 16 kHz mono, 16 bit. */
    hear: pcm => send({ realtimeInput: { audio: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=16000' } } }),
    /** Something it should know without answering. */
    note: text => send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: false } }),
    close() { over = true; ready = false; try { ws.close() } catch {} },
  }
}
