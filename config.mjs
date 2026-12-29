// Reads config.json (your own settings; copy config.example.json to start).
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
const here = import.meta.dirname, file = join(here, 'config.json')
if (!existsSync(file)) { console.error('config.json is missing. Copy config.example.json to config.json and fill it in.'); process.exit(1) }
export const config = { botName: 'Jarvis', ownerName: 'the owner', about: 'our team', ...JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) }
export const DATA = resolve(here, config.dataDir || 'data')
mkdirSync(DATA, { recursive: true })
/** Your own additions, in a file that is not shared. '' when there is none. */
export const local = f => { try { return '\n' + readFileSync(join(here, f), 'utf8') } catch { return '' } }
