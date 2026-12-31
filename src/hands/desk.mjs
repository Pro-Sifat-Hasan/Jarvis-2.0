// The actions of this bot, put together from config.json. The tools propose them, bot.mjs handles the buttons.
import { config, DATA } from '../config.mjs'
import { api, log, post } from '../discord/api.mjs'
import { createNotes } from '../brain/notes.mjs'
import { createActions, createKinds } from './actions.mjs'
import * as whatsapp from './whatsapp.mjs'
import { createSchedule } from '../work/schedule.mjs'
import { createProjectMemory } from '../brain/memory.mjs'
import { proposal } from '../discord/ui.mjs'

export const notes = createNotes(config.vault)
export const schedule = createSchedule({ dir: DATA })
export const ownMemory = createProjectMemory({ dir: DATA, main: config.project?.github || 'general' })
const live = (config.project?.liveBranch || 'origin/main').replace(/^origin\//, '')
export const kinds = createKinds({ notes, schedule, whatsapp: whatsapp.whatsappReady() ? whatsapp.send : null, isProtected: (repo, branch) => Boolean(config.project?.github) && repo.toLowerCase() === config.project.github.toLowerCase() && branch === live })
export const actions = createActions({
  dir: DATA, kinds, auto: config.autonomy || [], log,
  async ask(id, preview, kind) {
    const dm = await api('POST', '/users/@me/channels', { recipient_id: config.ownerId })
    await post(dm.id, proposal(id, preview, kind))
  },
})
