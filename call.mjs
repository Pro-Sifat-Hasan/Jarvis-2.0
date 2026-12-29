// Live talking in a Discord voice channel. Joins only when the owner asks, says so in the chat,
// and keeps no sound and no text of what was said. live.mjs is the speech service, gate.mjs decides when it may be heard.
import { readFileSync } from 'node:fs'
import { join as path } from 'node:path'
import { PassThrough } from 'node:stream'
import { createGate } from './gate.mjs'
import { LIVE_MODEL, startLive } from './live.mjs'
import { mix, pcmForDiscord, toSamples } from './sound.mjs'

const RATE = 16_000, TICK = 100, MAX_LOOKUPS = 30

/** gateway(op, data) sends to Discord and says whether it could; lookUp(question) -> text. */
export function createCalls({ config, key, gateway, lookUp, log, facts, tell }) {
  const set = { idleMinutes: 30, minutesPerDay: 180, ...config.call }
  const where = new Map() // person -> { guild, channel }, for everybody in a voice channel
  let me = null, call = null, joining = false, adapter = null, day = '', used = 0

  /** Discord's gateway events; the ones about voice are used. */
  function onEvent(type, d, bot) {
    me = bot
    const put = (v, guild) => { if (v.channel_id) where.set(v.user_id, { guild, channel: v.channel_id, bot: Boolean(v.member?.user?.bot) }); else where.delete(v.user_id) }
    if (type === 'GUILD_CREATE') {
      const bots = new Set((d.members || []).filter(x => x.user?.bot).map(x => x.user.id))
      for (const [id, v] of where) if (v.guild === d.id) where.delete(id)
      for (const v of d.voice_states || []) { put(v, d.id); if (bots.has(v.user_id)) where.get(v.user_id).bot = true }
    } else if (type === 'VOICE_STATE_UPDATE') {
      put(d, d.guild_id)
      if (d.user_id === me.id && d.guild_id === adapter?.guild) { if (call && d.channel_id) call.channel = d.channel_id; adapter.on.onVoiceStateUpdate(d) }
    } else if (type === 'VOICE_SERVER_UPDATE' && d.guild_id === adapter?.guild) adapter.on.onVoiceServerUpdate(d)
  }
  const channelOf = person => where.get(person)
  const people = channel => [...where].filter(([id, v]) => v.channel === channel && id !== me?.id && !v.bot).map(([id]) => id)

  /** Resolves when it is in the call and can hear and talk. chat: the text channel for messages. */
  async function join({ guild, channel, chat, names }) {
    if (call || joining) throw new Error('I am already in a call.')
    const today = new Date().toDateString()
    if (today !== day) { day = today; used = 0 }
    if (used >= set.minutesPerDay) throw new Error(`Today's limit of ${set.minutesPerDay} minutes in calls is reached.`)
    if (!key()) throw new Error('There is no voice key yet (README, step 7).')
    joining = true
    let live, connection
    try {
      // Loaded here, so the bot also runs without these packages.
      const voice = await import('@discordjs/voice').catch(() => { throw new Error('The voice packages are missing. Run "npm ci" in my folder.') })
      const { default: Opus } = await import('opusscript')
      const gate = createGate({ name: config.botName, names: set.names })
      const say = speaker(voice, gate)
      let lookups = 0
      const c = { channel, chat, started: Date.now(), addressed: Date.now(), alone: 0 }
      const system = readFileSync(path(import.meta.dirname, 'call-prompt.md'), 'utf8').replaceAll('{BOT}', config.botName).replaceAll('{OWNER}', config.ownerName).replaceAll('{ABOUT}', config.about) + facts()
      live = await startLive({
        key: key(), model: set.model || LIVE_MODEL, voice: set.voice, system, log,
        on: {
          audio: say.sound, interrupted: say.stop, done: say.done,
          heard(t) { if (gate.heard(t)) { c.addressed = Date.now(); say.release() } },
          async lookUp(q) {
            if (!gate.open()) return 'Nobody asked you. Stay silent.'
            if (++lookups > MAX_LOOKUPS) { gate.result(); return 'You have looked up enough in this call. Ask them to write the question in the chat.' }
            const t = Date.now()
            try { return await lookUp(q) } finally { gate.result(); log('call: looked something up in', `${((Date.now() - t) / 1000).toFixed(0)}s`) }
          },
          closed(why) { log('call: speech service gone:', why); stop('The speech service stopped working, so I left the call.') },
        },
      })
      connection = voice.joinVoiceChannel({
        guildId: guild, channelId: channel, selfDeaf: false, selfMute: false,
        adapterCreator: on => { adapter = { guild, on }; return { sendPayload: p => gateway(p.op, p.d), destroy: () => { adapter = null } } },
      })
      connection.on('error', e => log('call:', e.message))
      await voice.entersState(connection, voice.VoiceConnectionStatus.Ready, 20_000).catch(() => { throw new Error('I could not connect to the voice channel.') })
      connection.subscribe(say.player)
      connection.on(voice.VoiceConnectionStatus.Disconnected, () => Promise.race([
        voice.entersState(connection, voice.VoiceConnectionStatus.Signalling, 5000), voice.entersState(connection, voice.VoiceConnectionStatus.Connecting, 5000),
      ]).then(() => voice.entersState(connection, voice.VoiceConnectionStatus.Ready, 20_000)).catch(() => { if (call === c) stop() })) // removed from the call, or the connection is gone

      // Everybody's sound, per person; mixed ten times a second. Silence is sent too: that is how the end of a sentence is noticed.
      const ears = new Map()
      connection.receiver.speaking.on('start', id => {
        const v = where.get(id)
        if (id === me.id || v?.bot) return
        if (c.speaking !== id) { c.speaking = id; gate.speaker(id); live.note(`[Speaking: ${names(id) || 'somebody'}]`) }
        if (ears.has(id)) return
        const opus = new Opus(RATE, 1), ear = { queue: [], close() { if (ears.get(id) !== ear) return; ears.delete(id); opus.delete() } }
        ears.set(id, ear)
        const stream = connection.receiver.subscribe(id, { end: { behavior: voice.EndBehaviorType.AfterInactivity, duration: 60_000 } })
        stream.on('data', packet => {
          if (ears.get(id) !== ear) return
          try { ear.queue.push(toSamples(opus.decode(Buffer.from(packet.payload || packet))).slice()) } catch { return } // one broken packet
          while (ear.queue.length > 50) ear.queue.shift() // never more than a second behind
        })
        stream.on('error', e => { log('call: lost a voice, listening again:', e.message.slice(0, 100)); ear.close() })
        stream.on('close', ear.close)
      })
      let sent = Date.now()
      const listen = setInterval(() => {
        const n = Math.min(10, Math.floor((Date.now() - sent) / TICK))
        if (n < 1) return
        sent = n === 10 ? Date.now() : sent + n * TICK
        const pcm = mix([...ears.values()].map(e => e.queue), n * RATE * TICK / 1000)
        live.hear(Buffer.from(pcm.buffer))
      }, TICK)
      const watch = setInterval(() => {
        const now = Date.now()
        c.alone = people(c.channel).length ? 0 : c.alone || now
        if (c.alone && now - c.alone > 30_000) return stop()
        if (now - c.addressed > set.idleMinutes * 60_000) return stop(`Nobody talked to me for ${set.idleMinutes} minutes, so I left the call.`)
        if (used + (now - c.started) / 60_000 > set.minutesPerDay) stop(`Today's limit of ${set.minutesPerDay} minutes in calls is reached, so I left.`)
      }, 5000)
      c.end = () => {
        clearInterval(listen); clearInterval(watch)
        used += (Date.now() - c.started) / 60_000
        say.stop(); live.close()
        for (const e of [...ears.values()]) e.close()
        try { connection.destroy() } catch {}
        log('call: left after', `${((Date.now() - c.started) / 60_000).toFixed(1)} min`)
      }
      call = c
      log('call: joined', channel)
    } catch (e) {
      live?.close(); try { connection?.destroy() } catch {}
      adapter = null
      throw e
    } finally { joining = false }
  }

  /** Leaves; with a reason, that is written in the chat. */
  function stop(reason) {
    const c = call
    if (!c) return false
    call = null; c.end()
    if (reason) tell(c.chat, reason)
    return true
  }
  return { onEvent, channelOf, join, stop, active: () => Boolean(call) }
}

/** Plays what the speech service says, one turn after the other, and holds it back while the gate is closed. */
function speaker(voice, gate) {
  const player = voice.createAudioPlayer({ behaviors: { noSubscriber: voice.NoSubscriberBehavior.Play, maxMissedFrames: 100 } })
  let held = [], turn = null, line = [], until = 0
  const next = () => { if (player.state.status === voice.AudioPlayerStatus.Idle && line.length) player.play(voice.createAudioResource(line.shift(), { inputType: voice.StreamType.Raw })) }
  player.on(voice.AudioPlayerStatus.Idle, next)
  player.on('error', () => {})
  const play = b => {
    if (!turn) { turn = new PassThrough({ highWaterMark: 1 << 24 }); line.push(turn) }
    turn.write(pcmForDiscord(b))
    until = Math.max(until, Date.now()) + b.length / 48 // 48 bytes are a millisecond
    gate.spoke(until)
    next()
  }
  const release = () => { if (held.length && gate.open()) { const h = held; held = []; h.forEach(play) } }
  return {
    player, release,
    sound(b) { if (gate.open()) { release(); play(b) } else held.push(b) },
    done() { turn?.end(Buffer.alloc(3840 * 5)); turn = null; held = []; gate.done() }, // a little silence, or the last word is cut
    stop() { held = []; line = []; turn = null; if (until > Date.now()) { until = Date.now() } player.stop(true) },
  }
}
