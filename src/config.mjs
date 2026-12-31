// Reads config.json (your own settings; copy examples/config.example.json to start).
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
/** The folder with your own files: config.json, token.txt and so on. */
export const ROOT = dirname(import.meta.dirname), PROMPTS = join(ROOT, 'prompts')
const file = join(ROOT, 'config.json')
const testing = Boolean(process.env.NODE_TEST_CONTEXT) // tests never touch your settings or data
if (!testing && !existsSync(file)) { console.error('config.json is missing. Copy examples/config.example.json to config.json and fill it in.'); process.exit(1) }
export const config = { botName: 'Jarvis', ownerName: 'the owner', about: 'our team', ...JSON.parse(readFileSync(testing ? join(ROOT, 'examples', 'config.example.json') : file, 'utf8').replace(/^\uFEFF/, '')) }
export const DATA = testing ? join(tmpdir(), 'jarvis-test') : resolve(ROOT, config.dataDir || 'data')
mkdirSync(DATA, { recursive: true })
/** Your own additions, in a file that is not shared. '' when there is none. */
export const local = f => { try { return '\n' + readFileSync(join(ROOT, f), 'utf8') } catch { return '' } }
