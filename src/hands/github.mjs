// GitHub through the GitHub CLI, signed in as the owner. Reading is free; every change is one named
// action with its own checks (actions.mjs). There is no way here to delete, force-push, or touch
// secrets, settings, keys or access.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { clean } from '../brain/vault.mjs'

const exec = promisify(execFile)
export const gh = async (args, timeout = 60_000) => (await exec('gh', args, { windowsHide: true, timeout, maxBuffer: 32e6, env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' } })).stdout

const READ = { repo: ['list', 'view'], issue: ['list', 'view'], pr: ['list', 'view', 'diff', 'checks'], run: ['list', 'view'], workflow: ['list', 'view'], release: ['list', 'view'], search: ['code', 'issues', 'prs', 'repos', 'commits'] }
const FLAGS = new Set(['--repo', '-R', '--json', '--jq', '-q', '--limit', '-L', '--state', '-s', '--label', '-l', '--author', '-A', '--assignee', '-a', '--search', '-S', '--log-failed', '--log', '--job', '-j', '--comments', '-c', '--name-only', '--branch', '-b', '--status', '--workflow', '--owner', '--language', '--sort', '--order', '--visibility', '--source', '--fork', '--base', '-B', '--head', '-H', '--yaml', '-y', '--user', '-u', '--commit', '--event', '-e', '--updated', '--created', '--paginate'])
const FLAGS_API = new Set(['--jq', '-q', '--paginate'])

/** Why this may not be read, or ''. */
export function refuseRead(args) {
  if (!Array.isArray(args) || !args.length || args.some(a => typeof a !== 'string' || a.length > 500 || /[\0\r\n]/.test(a))) return 'Give the arguments as a list of texts.'
  const api = args[0] === 'api', flags = api ? FLAGS_API : FLAGS
  if (!api && !READ[args[0]]?.includes(args[1])) return `Only reading is possible: ${Object.entries(READ).map(([k, v]) => `${k} ${v.join('/')}`).join(', ')}, api <path>.`
  for (const a of args.slice(1)) if (a.startsWith('-') && !flags.has(a.split('=')[0])) return `The option ${a} is not possible here.`
  // jq can print the environment of this PC.
  if (args.some((a, i) => /^(-q|--jq)(=|$)/.test(a) && /\$ENV|\benv\b|\binput_filename\b|\$__/.test(`${a} ${args[i + 1] || ''}`))) return 'That filter is not possible here.'
  if (api) {
    const path = args[1] || ''
    if (path.startsWith('-') || /^\/?graphql\b|:\/\/|\.\.|%/i.test(path) || /\/(secrets|variables|keys|hooks|installations?|tokens?|credentials)\b/i.test(path)) return 'That address cannot be read here.'
  }
  return ''
}
export async function read(args) {
  const no = refuseRead(args)
  if (no) return no
  const out = clean(await gh(args).catch(e => `${e.stdout || ''}\nGitHub said: ${(e.stderr || e.message).slice(0, 600)}`)).trim()
  return out.length > 14_000 ? `${out.slice(0, 14_000)}\n[cut: ${out.length} characters; ask for less, for example with --json, --jq or --limit]` : out || '(nothing found)'
}
/** { isPrivate, canPush, base } of a repository, straight from GitHub. */
export async function repoInfo(repo) {
  const r = JSON.parse(await gh(['repo', 'view', repo, '--json', 'nameWithOwner,isPrivate,viewerPermission,defaultBranchRef,isArchived']))
  return { name: r.nameWithOwner, isPrivate: r.isPrivate, canPush: ['ADMIN', 'MAINTAIN', 'WRITE'].includes(r.viewerPermission) && !r.isArchived, base: r.defaultBranchRef?.name }
}
