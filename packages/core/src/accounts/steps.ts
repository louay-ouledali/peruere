import type { AccountDeed } from '@app/shared'

/** What the words of the user have to ask for. One name for each kind of wish, see `asked.ts`. */
export type Wanted = 'push' | 'publish' | 'release' | 'share' | 'visibility' | 'delete' | 'send' | 'reply' | 'merge' | 'open' | 'change' | 'sign-in'
/** A setting of a repository, or `label:` with the words of an option the app has no other words for. */
export type Turned = 'description' | 'website' | 'topics' | 'name' | 'archive' | 'default branch' | `option ${string}`
const TURNS: Record<string, Turned> = { description: 'description', d: 'description', homepage: 'website', h: 'website', 'add-topic': 'topics', 'remove-topic': 'topics', 'default-branch': 'default branch' }
/** Something a step names: a repository, a person, a branch. */
export interface Named { label: string; value: string }
/** One step that touches an account of the user. The same form for commands, for tools and for buttons on a page. */
export interface AccountStep {
  deed: AccountDeed
  wants: Wanted
  /** GitHub, npm. */
  at: string
  /** In one sentence what will happen. */
  what: string
  /** The same afterwards, said by the app when it worked. */
  did: string
  names: Named[]
  where?: string
  seen?: string
  /** What the call leaves open and should not. */
  missing?: string
  /** Gone for good, by force, or something private becomes public. */
  final?: true
  /** The app doesn't know everything in this command, so nobody does it without a question. In words when it is no command. */
  unsure?: true | string
  /** Asked every time, whatever the user allowed before. */
  asks?: true
  /** What else the user should know. It always brings a question. */
  aside?: string
  /** What of a repository is changed. Each has to stand in the words of the user. */
  turns?: Turned[]
  /** The script of the project it stands in. */
  script?: string
  /** What leaves this computer with it: the commits, the folder, or these files. Looked through for keys first. */
  takes?: 'commits' | 'folder' | string[]
  /** The folder in which it happens, when that isn't the top one. */
  in?: string
  /** Names of files for the card. */
  files?: string[]
}
/** `read`: only looks. `never`: shows a key, so it doesn't run at all, and why. */
export type Reading = AccountStep | 'read' | { never: string } | null

/** Words of a command: what stands alone, and its options with their values. */
interface Words { own: string[]; has: (...names: string[]) => boolean; value: (...names: string[]) => string | undefined; /** Options nobody told the app about. */ strange: string[]; /** The names of all options. */ given: string[] }
/** `on` are options without a value, `takes` those with one. */
function take(args: string[], on: string, takes: string): Words {
  const plain = new Set(on.split(' ').filter(Boolean)), valued = new Set(takes.split(' ').filter(Boolean)), own: string[] = [], options = new Map<string, string>(), strange: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') { own.push(...args.slice(i + 1)); break }
    if (!a.startsWith('-') || a === '-') { own.push(a); continue }
    const cut = a.indexOf('='), name = (cut < 0 ? a : a.slice(0, cut)).replace(/^--?/, '')
    if (valued.has(name)) options.set(name, cut >= 0 ? a.slice(cut + 1) : args[++i] ?? '')
    else if (plain.has(name)) options.set(name, cut >= 0 ? a.slice(cut + 1) : '')
    // -fu are two letters, and -Rowner/name is a letter with its value.
    else if (/^-[A-Za-z]{2,}$/.test(a) && [...a.slice(1)].every((c) => plain.has(c))) for (const c of a.slice(1)) options.set(c, '')
    else if (/^-[A-Za-z]./.test(a) && !a.startsWith('--') && valued.has(a[1]!)) options.set(a[1]!, a.slice(2))
    else strange.push(a)
  }
  return { own, has: (...n) => n.some((x) => options.has(x) && options.get(x) !== 'false'), value: (...n) => n.map((x) => options.get(x)).find((x) => x), strange, given: [...options.keys()] }
}
const names = (list: Record<string, string | undefined>): Named[] => Object.entries(list).flatMap(([label, value]) => (value ? [{ label, value }] : []))
const PUBLIC = 'Everybody on the internet', PRIVATE = 'Only you and the people you let in', READERS = 'Everybody who can see the repository'

const GH_ON = 'web w public private internal clone push fill fill-first fill-verbose draft d prerelease p latest generate-notes verify-tag clobber yes y confirm squash s merge m rebase r delete-branch auto disable-auto admin force f no-maintainer dry-run archived no-archived paginate i include silent comments c all failed log log-failed exit-status watch checks name-only patch required fail-fast undo approve a request-changes comment edit-last delete-last disable-wiki disable-issues add-readme include-all-branches add-author include-forks enable-issues enable-wiki enable-projects enable-discussions delete-branch-on-merge allow-forking allow-update-branch enable-merge-commit enable-squash-merge enable-rebase-merge enable-auto-merge template cleanup-tag accept-visibility-change-consequences detach'
const GH_TAKES = 'R repo L limit q jq json T t title b body F body-file notes n notes-file target tag B base H head l label a assignee A author A S search state language topic visibility source remote description homepage h gitignore g license reviewer milestone project template-repo add-label remove-label add-assignee remove-assignee add-reviewer remove-reviewer add-topic remove-topic default-branch match-head-commit subject reason X method field raw-field input hostname cache preview env e org o user u app color c desc filename sort order created updated owner w workflow branch event ref run job j discussion-category notes-start-tag key visibility'
/** gh, by its first two words. What only looks is listed, everything else changes something. */
const GH_READS = /^(repo (list|view)|pr (list|view|diff|checks|status)|issue (list|view|status)|release (list|view)|run (list|view|watch)|workflow (list|view)|gist (list|view)|label list|search (repos|issues|prs|code|commits|users)|org list|cache list|secret list|variable list|ruleset (list|view|check)|project (list|view|item-list|field-list)|ssh-key list|gpg-key list|repo deploy-key list|auth status|browse|status|version|help)\b/
const VISIBLE = /^(public|private|internal)$/

function gh(args: string[]): Reading {
  if (args.length === 1 && /^(--version|--help)$/.test(args[0]!)) return 'read'
  const w = take(args, GH_ON, GH_TAKES), sub = w.own.slice(0, 2).join(' '), third = w.own[2], repo = w.value('R', 'repo'), at = 'GitHub'
  if (/^auth token/.test(sub) || (w.own[0] === 'auth' && args.some((a) => /^(-t|--show-token)/.test(a)))) return { never: 'This would show the key of your sign-in to GitHub, so the app doesn\'t run it.' }
  const unsure = w.strange.length || w.has('web', 'w') ? { unsure: true as const } : {}
  const step = (s: Omit<AccountStep, 'at' | 'did'> & { did: string }): AccountStep => ({ at, ...(repo ? { where: `github.com/${repo}` } : {}), ...s, names: [...names({ repository: repo }), ...s.names], ...unsure })
  if (GH_READS.test(w.own.join(' '))) {
    if (w.strange.length) return step({ deed: 'change', wants: 'change', what: `Runs gh ${sub} with options the app doesn't know.`, did: `Ran gh ${sub}.`, names: [], unsure: true })
    // It would open the user's own browser. And the filter of gh can read the surroundings, where a key may stand.
    return w.own[0] === 'browse' || w.has('web', 'w') || /\benv\b|input/i.test(w.value('q', 'jq') ?? '') ? null : 'read'
  }
  switch (sub) {
    case 'repo create': {
      const name = third ?? w.value('source')?.split(/[\\/]/).filter((x) => x && x !== '.').at(-1), open = w.has('public'), said = open || w.has('private', 'internal')
      return step({ deed: 'publish', wants: 'publish', what: `Makes a new ${open ? 'public' : w.has('private') ? 'private' : ''} repository${name ? ` called ${name}` : ''} on GitHub${w.has('push') ? ' and sends this project there' : ''}.`.replace('  ', ' '), did: `Made the ${open ? 'public ' : w.has('private') ? 'private ' : ''}repository ${name ?? ''} on GitHub.`.replace('  ', ' '), names: names({ repository: name, visibility: open ? 'public' : undefined }), seen: open ? PUBLIC : PRIVATE, ...(open ? { final: true as const } : {}), ...(said ? {} : { missing: 'whether it is private or public' }), ...(w.has('push') ? { takes: 'commits' as const } : {}) })
    }
    case 'repo edit': {
      const v = w.value('visibility'), what = third ? ` ${third}` : ' this project', turned = [...new Set(w.given.filter((o) => !/^(R|repo|visibility|accept-visibility-change-consequences)$/.test(o)).map((o): Turned => TURNS[o] ?? `option ${o.replaceAll('-', ' ')}`))], turns = turned.length ? { turns: turned } : {}, also = turned.length ? ` It also changes: ${turned.map((t) => t.replace(/^option /, '')).join(', ')}.` : ''
      if (v) return step({ deed: 'share', wants: 'visibility', ...turns, what: `Makes the repository${what} ${v}.${also}`, did: `The repository${what} is ${v} now.`, names: names({ repository: third, visibility: v }), seen: v === 'public' ? PUBLIC : PRIVATE, ...(v === 'private' ? {} : { final: true as const }), ...(VISIBLE.test(v) ? {} : { missing: 'a visibility that exists' }) })
      return step({ deed: 'change', wants: 'change', ...turns, what: `Changes the settings of the repository${what} on GitHub: ${turned.map((t) => t.replace(/^option /, '')).join(', ') || 'nothing is named'}.`, did: `Changed the settings of the repository${what}.`, names: names({ repository: third }), ...(args.length - w.own.length > 0 ? {} : { missing: 'which setting' }) })
    }
    case 'repo delete': return step({ deed: 'delete', wants: 'delete', what: `Deletes the repository ${third ?? 'of this folder'} on GitHub, with everything in it.`, did: `Deleted the repository ${third ?? 'of this folder'} on GitHub.`, names: names({ repository: third }), final: true, ...(third ? {} : { missing: 'which repository' }) })
    case 'repo archive': case 'repo unarchive': case 'repo rename': case 'repo sync': case 'repo fork': case 'repo set-default': {
      const verb = w.own[1]!, turns: Turned = verb === 'rename' ? 'name' : /archive/.test(verb) ? 'archive' : `option ${verb.replace('set-', '')}`
      return step({ deed: 'change', wants: 'change', turns: [turns], what: `Does ${verb} for the repository ${third ?? 'of this folder'} on GitHub.`, did: `Did ${verb} for ${third ?? 'this repository'} on GitHub.`, names: names({ [verb === 'rename' ? 'new name' : 'repository']: third }), ...(w.has('force', 'f') ? { final: true as const } : {}) })
    }
    case 'release create': return step({ deed: 'publish', wants: 'release', what: `Publishes the release ${third ?? ''} on GitHub${w.own.length > 3 ? ` with ${w.own.slice(3).join(', ')}` : ''}.`.replace('  ', ' '), did: `Published the release ${third ?? ''} on GitHub.`, names: [...names({ version: third }), ...w.own.slice(3).map((value) => ({ label: 'file', value: value.split('#')[0]! }))], seen: READERS, ...(third ? {} : { missing: 'the version' }), takes: w.own.slice(3).map((f) => f.split('#')[0]!) })
    case 'release upload': return step({ deed: 'publish', wants: 'release', what: `Adds ${w.own.slice(3).join(', ') || 'files'} to the release ${third ?? ''} on GitHub.`, did: `Added ${w.own.slice(3).join(', ')} to the release ${third ?? ''}.`, names: [...names({ version: third }), ...w.own.slice(3).map((value) => ({ label: 'file', value }))], seen: READERS, takes: w.own.slice(3), ...(w.has('clobber') ? { final: true as const } : {}) })
    case 'release delete': case 'release delete-asset': case 'issue delete': case 'gist delete': case 'label delete': case 'run delete': case 'cache delete': case 'secret delete': case 'variable delete': case 'ssh-key delete': case 'gpg-key delete': case 'codespace delete': case 'project delete':
      return step({ deed: 'delete', wants: 'delete', what: `Deletes the ${w.own[0]} ${third ?? ''} on GitHub.`.replace('  ', ' '), did: `Deleted the ${w.own[0]} ${third ?? ''} on GitHub.`, names: names({ [w.own[0]!]: third }), final: true, ...(third ? {} : { missing: `which ${w.own[0]}` }) })
    case 'pr create': return step({ deed: 'publish', wants: 'open', what: `Opens a pull request on GitHub${w.value('title', 't') ? `: “${w.value('title', 't')}”` : ''}.`, did: 'Opened a pull request on GitHub.', names: names({ branch: w.value('base', 'B') }), seen: READERS })
    case 'issue create': return step({ deed: 'publish', wants: 'open', what: `Opens an issue on GitHub${w.value('title', 't') ? `: “${w.value('title', 't')}”` : ''}.`, did: 'Opened an issue on GitHub.', names: [], seen: READERS })
    case 'pr comment': case 'issue comment': case 'pr review': return step({ deed: 'send', wants: 'reply', what: `Writes to ${w.own[0] === 'pr' ? 'the pull request' : 'the issue'} ${third ?? 'of this branch'} on GitHub in your name.`, did: `Wrote to ${w.own[0] === 'pr' ? 'the pull request' : 'the issue'} ${third ?? 'of this branch'}.`, names: names({ number: third }), seen: READERS })
    case 'pr merge': return step({ deed: 'change', wants: 'merge', what: `Merges the pull request ${third ?? 'of this branch'} on GitHub.`, did: `Merged the pull request ${third ?? 'of this branch'}.`, names: names({ number: third }), ...(w.has('admin') ? { final: true as const } : {}) })
    case 'gist create': return step({ deed: 'publish', wants: 'publish', what: `Puts ${third ?? 'a text'} on GitHub as a ${w.has('public', 'p') ? 'public' : 'secret'} gist.`, did: `Put ${third ?? 'a text'} on GitHub as a gist.`, names: w.own.slice(2).map((value) => ({ label: 'file', value })), seen: w.has('public', 'p') ? PUBLIC : 'Everybody who has the address', takes: w.own.slice(2), ...(w.has('public', 'p') ? { final: true as const } : {}) })
    case 'auth login': case 'auth logout': case 'auth refresh': case 'auth switch': case 'auth setup-git': return step({ deed: 'change', wants: 'sign-in', what: 'Changes who is signed in to GitHub on this computer.', did: 'Changed the sign-in to GitHub.', names: [], unsure: true })
  }
  if (w.own[0] === 'api') {
    const how = (w.value('X', 'method') ?? (w.has('f', 'F', 'field', 'raw-field', 'input') || args.some((a) => /^(-f|-F|--field|--raw-field|--input)/.test(a)) ? 'POST' : 'GET')).toUpperCase(), to = w.own[1] ?? ''
    if (how === 'GET' && !w.strange.length && !/^https?:/i.test(to) && !/graphql/i.test(to)) return /\benv\b|input/i.test(w.value('q', 'jq') ?? '') ? null : 'read'
    const guest = /^\/?repos\/([^/]+\/[^/]+)\/collaborators\/([\w-]+)$/.exec(to)
    if (guest && how === 'PUT' && !w.strange.length) { const writes = /permission=(push|maintain|admin|triage)/.exec(args.join(' '))?.[1] ?? (args.some((a) => a.includes('permission=pull')) ? '' : 'push'); return step({ deed: 'share', wants: 'share', what: `Invites ${guest[2]} to ${guest[1]}, to ${writes === 'admin' ? 'read, write and change everything' : writes ? 'read and write' : 'read'}.`, did: `Invited ${guest[2]} to ${guest[1]}.`, names: names({ repository: guest[1], person: guest[2] }) }) }
    const visible = /visibility=public|private=false/i.test(args.join(' '))
    return step({ deed: how === 'DELETE' ? 'delete' : visible ? 'share' : 'change', wants: how === 'DELETE' ? 'delete' : visible ? 'visibility' : 'change', what: `Sends ${how} to ${to || 'GitHub'}, straight to the interface of GitHub.`, did: `Sent ${how} to ${to} at GitHub.`, names: names({ address: to }), ...(how === 'DELETE' || visible ? { final: true as const } : {}), unsure: true })
  }
  // Downloads and the like end up on this computer. The gate asks about them as about every download.
  if (/^(repo clone|release download|run download|pr checkout|gist clone|alias|config|extension|completion|codespace)\b/.test(sub)) return null
  return step({ deed: 'change', wants: 'change', what: `Changes something on GitHub: ${sub}${third ? ` ${third}` : ''}.`, did: `Did ${sub}${third ? ` ${third}` : ''} on GitHub.`, names: names({ [w.own[0] ?? 'thing']: third }), unsure: true })
}

/** What the app knows of the project, to name where a push goes. */
export interface Repo { branch: string | null; remotes: Map<string, string>; /** Its settings can lead a push to another address than the one that stands there, or to several. */ led?: true }
const GIT_ON = 'u set-upstream tags follow-tags f force force-if-includes force-with-lease delete d all branches mirror prune n dry-run v verbose q quiet progress no-progress porcelain atomic no-atomic thin no-thin verify no-verify signed no-signed ipv4 ipv6 4 6'
/** Addresses without a name and password in them. */
export const plainAddress = (url: string): string => url.replace(/^[a-z+]+:\/\/(?:[^@/]*@)?/i, '').replace(/^git@([^:]+):/, '$1/').replace(/\.git$/, '')
function push(args: string[], repo: Repo): Reading {
  const w = take(args, GIT_ON, 'o push-option'), remote = w.own[0] ?? (repo.remotes.has('origin') ? 'origin' : [...repo.remotes.keys()][0]), refs = w.own.slice(1)
  if (w.has('n', 'dry-run') && !w.strange.length) return null
  const lease = args.some((a) => a.startsWith('--force')), address = remote ? repo.remotes.get(remote) : undefined, there = address ? plainAddress(address) : remote ? plainAddress(remote) : 'the online copy'
  const gone = w.has('delete', 'd', 'mirror', 'prune') || refs.some((r) => r.startsWith(':')), force = lease || w.has('f', 'force') || refs.some((r) => r.startsWith('+'))
  const own = refs.map((r) => r.replace(/^[+:]/, '').split(':').at(-1)!.replace(/^refs\/(heads|tags)\//, '')).filter((r) => r && r !== 'HEAD'), what = own.length ? own.join(', ') : w.has('tags') ? 'the tags' : w.has('all', 'branches') ? 'all branches' : repo.branch ?? 'your commits'
  return {
    deed: gone ? 'delete' : 'publish', wants: gone ? 'delete' : 'push', at: 'git', where: there,
    what: gone ? `Deletes ${what} from ${there}.` : `Sends ${what} to ${there}${force ? ' by force, which replaces what is there' : ''}.`, did: gone ? `Deleted ${what} from ${there}.` : `Sent ${what} to ${there}.`,
    names: [...own.filter((b) => gone || b !== repo.branch).map((value) => ({ label: 'branch', value })), ...(remote && !address ? [{ label: 'address', value: remote }] : [])],
    seen: 'Everybody who can see that repository', ...(gone || force ? { final: true as const } : {}), ...(repo.led ? { aside: 'The settings of this project can lead this to another address, or to several.' } : {}), ...(w.strange.length ? { unsure: true as const } : {}), ...(gone ? {} : { takes: 'commits' as const }),
  }
}

/** The others, one line each: which words, what it does. `$` in the sentence is the first word after those. A version in a store of packages can't be taken back, so it is final. */
interface Line { at: string; words: RegExp; deed: AccountDeed; wants: Wanted; what: string; did: string; label?: string; seen?: string; final?: true; takes?: 'folder' }
const line = (at: string, words: RegExp, deed: AccountDeed, wants: Wanted, what: string, did: string, more: Partial<Line> = {}): Line => ({ at, words, deed, wants, what, did, ...more })
const deploy = (at: string, words: RegExp): Line => line(at, words, 'publish', 'publish', `Puts this project online at ${at}.`, `Put this project online at ${at}.`, { seen: PUBLIC, takes: 'folder' })
const drop = (at: string, words: RegExp, thing = ''): Line => line(at, words, 'delete', 'delete', `Deletes ${thing}$ at ${at}.`, `Deleted ${thing}$ at ${at}.`, { final: true, label: 'name' })
const NPM = [
  line('npm', /^publish\b/, 'publish', 'publish', 'Publishes this package at npm. A version that is out can never be replaced.', 'Published this package at npm.', { final: true, seen: PUBLIC, takes: 'folder' }),
  drop('npm', /^unpublish\b/, 'the package '), line('npm', /^(deprecate|dist-tag (add|rm)|owner (add|rm)|access|team|org|star|unstar)\b/, 'change', 'change', 'Changes $ in your npm account.', 'Changed $ in your npm account.', { label: 'package' }),
]
const LINES: Record<string, Line[]> = {
  npm: NPM, pnpm: NPM, yarn: [...NPM, line('npm', /^npm publish\b/, 'publish', 'publish', 'Publishes this package at npm. A version that is out can never be replaced.', 'Published this package at npm.', { final: true, seen: PUBLIC, takes: 'folder' })], bun: NPM,
  docker: [line('Docker', /^(image |compose |manifest )?push\b/, 'publish', 'push', 'Sends the image $ to its registry.', 'Sent the image $ to its registry.', { label: 'image', seen: 'Everybody who can see that registry' })],
  cargo: [line('crates.io', /^publish\b/, 'publish', 'publish', 'Publishes this package at crates.io. That can never be deleted.', 'Published this package at crates.io.', { final: true, seen: PUBLIC, takes: 'folder' }), line('crates.io', /^(yank|owner)\b/, 'change', 'change', 'Changes $ at crates.io.', 'Changed $ at crates.io.')],
  twine: [line('PyPI', /^upload\b/, 'publish', 'publish', 'Publishes this package at PyPI.', 'Published this package at PyPI.', { final: true, seen: PUBLIC })],
  gem: [line('RubyGems', /^push\b/, 'publish', 'publish', 'Publishes $ at RubyGems.', 'Published $ at RubyGems.', { final: true, seen: PUBLIC }), drop('RubyGems', /^yank\b/)],
  dotnet: [line('NuGet', /^nuget push\b/, 'publish', 'publish', 'Publishes $ at NuGet.', 'Published $ at NuGet.', { final: true, seen: PUBLIC }), drop('NuGet', /^nuget delete\b/)],
  mvn: [line('Maven', /\bdeploy\b|release:perform/, 'publish', 'publish', 'Sends this package to its repository.', 'Sent this package to its repository.')],
  vercel: [drop('Vercel', /^(remove|rm|project rm|env rm|domains rm|alias rm|dns rm|certs rm)\b/), line('Vercel', /^(env (add|pull)|domains|alias|dns|certs|promote|rollback|redeploy|project add|link|git|teams|switch|secrets)\b/, 'change', 'change', 'Changes $ in your Vercel account.', 'Changed $ in your Vercel account.'), deploy('Vercel', /^(deploy\b|$|\.)/)],
  netlify: [drop('Netlify', /^(sites:delete|env:unset|blobs:delete)\b/), deploy('Netlify', /^deploy\b/)],
  firebase: [drop('Firebase', /^(firestore:delete|database:remove|functions:delete|hosting:channel:delete|hosting:sites:delete|apphosting:backends:delete)\b/), line('Firebase', /^hosting:disable\b/, 'delete', 'delete', 'Takes your site at Firebase offline.', 'Took your site at Firebase offline.', { final: true }), deploy('Firebase', /^(deploy|hosting:channel:deploy|hosting:clone)\b/)],
  wrangler: [drop('Cloudflare', /^(delete|kv key delete|kv namespace delete|r2 object delete|r2 bucket delete|d1 delete|secret delete|pages project delete)\b/), deploy('Cloudflare', /^(deploy|publish|pages deploy|versions deploy)\b/)],
  heroku: [drop('Heroku', /^(apps:destroy|apps:delete|addons:destroy|pg:reset|config:unset)\b/)], flyctl: [drop('Fly.io', /^(apps destroy|destroy|volumes destroy|machine destroy|secrets unset)\b/), deploy('Fly.io', /^(deploy|launch)\b/)],
  railway: [deploy('Railway', /^up\b/), drop('Railway', /^(delete|down)\b/)], surge: [drop('Surge', /^teardown\b/), deploy('Surge', /^/)],
  uv: [line('PyPI', /^publish\b/, 'publish', 'publish', 'Publishes this package at PyPI.', 'Published this package at PyPI.', { final: true, seen: PUBLIC })],
  terraform: [line('Terraform', /^destroy\b/, 'delete', 'delete', 'Deletes everything this setup made in your cloud.', 'Deleted what this setup made in your cloud.', { final: true }), line('Terraform', /^apply\b/, 'change', 'change', 'Changes your cloud to what this setup says.', 'Changed your cloud to what this setup says.', { final: true })],
  kubectl: [drop('Kubernetes', /^(delete|drain)\b/), line('Kubernetes', /^(apply|create|replace|patch|scale|rollout (restart|undo|pause|resume)|set|edit|label|annotate|expose|run|autoscale|taint|cordon|uncordon)\b/, 'change', 'change', 'Changes $ in the cluster you are connected to.', 'Changed $ in the cluster.')],
}
/** Programs whose whole purpose is to publish. */
const PUBLISHERS: Record<string, string> = { 'semantic-release': 'npm and GitHub', 'release-it': 'npm and GitHub', np: 'npm', 'gh-pages': 'GitHub', ghp: 'GitHub', 'electron-builder': '', poetry: 'PyPI', flit: 'PyPI', hatch: 'PyPI', lerna: 'npm', changeset: 'npm' }
const PUBLISHES: Record<string, RegExp> = { poetry: /^publish\b/, flit: /^publish\b/, hatch: /^publish\b/, lerna: /^publish\b/, changeset: /^publish\b/, 'electron-builder': /(^|\s)(-p|--publish)\b/ }
/** Here every command reaches the user's account. What isn't known counts as a change. */
const ACCOUNT_ONLY: Record<string, string> = { vercel: 'Vercel', netlify: 'Netlify', firebase: 'Firebase', wrangler: 'Cloudflare', heroku: 'Heroku', flyctl: 'Fly.io', railway: 'Railway', supabase: 'Supabase', aws: 'Amazon Web Services', gcloud: 'Google Cloud', az: 'Microsoft Azure', glab: 'GitLab', surge: 'Surge', rclone: 'your cloud storage' }
const SAME: Record<string, string> = { vc: 'vercel', ntl: 'netlify', fly: 'flyctl', podman: 'docker', 'docker-compose': 'docker', rushx: 'npm' }

/** What only looks, by program, with the options that change nothing about that. */
const LOOKS: Record<string, { words: RegExp; on: string; takes: string }> = {
  docker: { words: /^(ps|images|version|info|top \S+|port \S+|logs \S+|search \S+|(container|image|volume|network|context) ls|compose (ps|ls|logs|images|top)|system df|stats)$/, on: 'a all q quiet no-trunc s size f follow t timestamps details no-stream no-color services latest l', takes: 'filter n tail last since until format limit' },
  kubectl: { words: /^(get|describe|logs|top|version|cluster-info|api-resources|explain|config (get-contexts|current-context|get-clusters))\b(?!.*secret)/i, on: 'A all-namespaces show-labels w watch f follow p previous wide client recursive no-headers', takes: 'n namespace o output l selector c container tail since field-selector sort-by context' },
  npm: { words: /^(view|info|show|v|search|outdated|whoami|ping)\b/, on: 'json long parseable versions', takes: 'searchlimit' },
  winget: { words: /^(list|search|show)\b/, on: 'e exact versions upgrade-available disable-interactivity', takes: 'q query id name moniker source s tag n count' },
  firebase: { words: /^(projects:list|apps:list|hosting:sites:list|hosting:channel:list|functions:list|login:list)\b/, on: 'json', takes: 'project P' },
  vercel: { words: /^(ls|list|whoami|inspect|project ls|domains ls|alias ls|env ls|teams ls)\b/, on: 'json', takes: 'limit scope S' },
  netlify: { words: /^(status|sites:list|env:list)\b/, on: 'json', takes: 'filter' }, wrangler: { words: /^(whoami|deployments list|pages project list|kv namespace list|r2 bucket list|d1 list|secret list)\b/, on: 'json', takes: 'name' },
  glab: { words: /^(repo (list|view)|mr (list|view|diff)|issue (list|view)|release (list|view)|ci (list|status|view))\b/, on: '', takes: 'R repo P per-page p page' }, heroku: { words: /^(apps|ps|releases|logs|status|auth:whoami)$/, on: 'json all', takes: 'a app n num' },
  brew: { words: /^(list|search|info|outdated|leaves|deps)\b/, on: 'cask formula versions json', takes: '' }, choco: { words: /^(list|search|info|outdated)\b/, on: 'exact', takes: '' }, scoop: { words: /^(list|search|info|status)\b/, on: '', takes: '' },
}
/** Commands whose only purpose is to show a key, or that show one on the way. */
const KEYS: [RegExp, string][] = [
  [/\bgh(\.exe)?\s+auth\s+token\b/i, 'GitHub'], [/\bgh(\.exe)?\s+auth\s+status\b[^\n;|&]*\s(-t\b|--show-token)/i, 'GitHub'], [/\bglab\s+auth\s+(token|status\b[^\n;|&]*(-t\b|--show-token))/i, 'GitLab'],
  [/\bgit(\.exe)?\s+credential(-[\w-]+)?\s+(fill|get|approve)\b/i, 'git'], [/\bgit-credential-[\w-]+\s+get\b/i, 'git'], [/\b(npm|pnpm|yarn)\s+(token|config\s+(get|list|ls)\b[^\n;|&]*(_?auth|--json))/i, 'npm'], [/\bfirebase\s+login:ci\b/i, 'Firebase'],
  [/\bgcloud\s+auth\s+(application-default\s+)?print-/i, 'Google Cloud'], [/\baz\s+account\s+get-access-token\b/i, 'Microsoft Azure'], [/\baws\s+(configure\s+(get|export-credentials)|ecr\s+get-login|sts\s+(get-session|assume))/i, 'Amazon Web Services'],
  [/\bheroku\s+auth:token\b/i, 'Heroku'], [/\b(fly|flyctl)\s+(auth\s+token|tokens\s+create)\b/i, 'Fly.io'], [/\bkubectl\s+(config\s+view\b[^\n;|&]*--raw|create\s+token)/i, 'Kubernetes'], [/\bwrangler\s+auth\s+token\b/i, 'Cloudflare'], [/(--show-token|--show-secret|--with-token\s*>)\b/i, 'an account'],
]
const WORDY = /^(git|gh|echo|printf|write-output|write-host|write)$/
export const showsKey = (text: string): string | null => { const hit = KEYS.find(([r]) => r.test(text)); return hit ? `This would show the key of your sign-in to ${hit[1]}, so the app doesn't run it.` : null }

/** One command, cut into words. null: it touches no account, or the app doesn't know. */
export function stepOf(first: string, args: string[], repo: Repo): Reading {
  const bare = first.replaceAll('\\', '/').split('/').at(-1)!.toLowerCase().replace(/\.(exe|cmd|bat|ps1|com)$/, ''), name = SAME[bare] ?? bare
  // The words of a message for a commit or a release may speak of such a command.
  if (!WORDY.test(name)) { const key = showsKey([name, ...args].join(' ')); if (key) return { never: key } } else if (name === 'git') { const key = /^credential/.test(args.find((a) => !a.startsWith('-')) ?? '') ? showsKey([name, ...args].join(' ')) : null; if (key) return { never: key } }
  if (name === 'gh') return gh(args)
  if (name === 'git') { const at = args.findIndex((a, i) => !a.startsWith('-') && !/^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(args[i - 1] ?? '')); if (args[at] !== 'push') return null; const s = push(args.slice(at + 1), repo); return s && typeof s === 'object' && 'deed' in s && at > 0 && args.slice(0, at).some((a) => a !== '--no-pager') ? { ...s, unsure: true } : s }
  const looks = LOOKS[name]
  if (looks) { const w = take(args, looks.on, looks.takes); if (!w.strange.length && looks.words.test(w.own.join(' '))) return 'read' }
  const words = args.filter((a) => !a.startsWith('-')), said = words.join(' '), dry = args.some((a) => /^(--dry-run|--dryRun|--dry)(=(true|client|server))?$/.test(a))
  const hit = LINES[name]?.find((l) => l.words.test(said))
  if (hit) {
    if (dry) return null
    const rest = said.replace(hit.words, '').trim().split(' ')[0] || (/\$/.test(hit.what) ? words.at(-1) : undefined), named = hit.what.includes('$') && rest ? rest : undefined, put = (s: string): string => s.replace('$', named ?? 'something')
    const open = name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun' ? args.some((a) => /^--access=?restricted/.test(a)) : false
    return { deed: hit.deed, wants: hit.wants, at: hit.at, what: put(hit.what), did: put(hit.did), names: named ? [{ label: hit.label ?? 'name', value: named }] : [], ...(hit.seen ? { seen: open ? PRIVATE : hit.seen } : {}), ...(hit.final || args.some((a) => /^(-f|--force)$/.test(a)) ? { final: true as const } : {}), ...(hit.takes ? { takes: hit.takes } : {}) }
  }
  if (name === 'docker' && /^(buildx )?build\b/.test(said) && args.includes('--push')) return { deed: 'publish', wants: 'push', at: 'Docker', what: 'Builds an image and sends it to its registry.', did: 'Sent an image to its registry.', names: [], seen: 'Everybody who can see that registry' }
  if (Object.hasOwn(PUBLISHERS, name) && !dry && (!PUBLISHES[name] || PUBLISHES[name]!.test(args.join(' ')))) return { deed: 'publish', wants: 'publish', at: name, what: `Publishes this project with ${name}${PUBLISHERS[name] ? `, to ${PUBLISHERS[name]}` : ''}.`, did: `Published this project with ${name}.`, names: [], seen: PUBLIC, unsure: true, ...(/npm|PyPI/.test(PUBLISHERS[name]!) ? { final: true as const } : {}) }
  if (/^(scp|sftp|rsync|mail|mailx|mutt|sendmail|msmtp|swaks|send-mailmessage)$/.test(name) && (!/^(scp|rsync)$/.test(name) || words.some((x) => /^[^\\/]{2,}:/.test(x)))) return { deed: 'send', wants: 'send', at: name, what: 'Sends something to another computer or person.', did: 'Sent it.', names: names({ address: words.find((x) => /[@:]/.test(x)) }), unsure: true }
  if (Object.hasOwn(ACCOUNT_ONLY, name) && !(args.length === 1 && /^(--version|-v|--help|-h|version|help)$/.test(args[0]!))) {
    const gone = /(^|[\s:-])(delete|destroy|remove|rm|purge|rb|terminate|drop|reset)\b/.test(said), at = ACCOUNT_ONLY[name]!
    return { deed: gone ? 'delete' : 'change', wants: gone ? 'delete' : /login|logout|auth/.test(said) ? 'sign-in' : 'change', at, what: `Does “${words.slice(0, 3).join(' ') || name}” with ${at}. The app doesn't know what that changes there.`, did: `Did “${words.slice(0, 3).join(' ') || name}” with ${at}.`, names: [], unsure: true, ...(gone ? { final: true as const } : {}) }
  }
  return null
}
