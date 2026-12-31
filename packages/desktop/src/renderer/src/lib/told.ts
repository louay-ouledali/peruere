/**
 * What a command does, in plain words, for somebody who is no programmer. Worked out here from a list, at once and without a model.
 * Everything is closed at first: each command has the options that are known, and one that isn't among them makes it "in a way the app can't put into words". So nothing sounds more harmless than it is.
 * Before an option is added: does it start another program, write or delete a file, or send something? Then it belongs into the sentence, or it stays out.
 */
interface Words { /** Options without a value. */ o: Set<string>; v: Map<string, string[]>; /** Names. */ a: string[]; /** What belongs to the first name, or to an option that ends the reading. */ rest: string[] }
const set = (t: string): Set<string> => new Set(t.split(' '))

/**
 * Reads the options of a command. null as soon as one isn't known, also a shortened one.
 * `-#` stands for a number, `--x=` for one that may have a short value. `first`: what follows the first name belongs to that. `ends`: the same for the value of such an option.
 */
function read(words: string[], flags: string, valued = '', first = false, ends = ''): Words | null {
  const on = set(flags), takes = set(valued), last = set(ends), out: Words = { o: new Set(), v: new Map(), a: [], rest: [] }
  let i = 0, over = false
  const value = (k: string, v: string | undefined): boolean => { if (v === undefined) return false; out.v.set(k, [...(out.v.get(k) ?? []), v]); if (ends && last.has(k)) { out.rest = words.slice(i + 1); over = true } return true }
  for (; i < words.length && !over; i++) {
    const w = words[i]!, at = w.indexOf('='), k = at < 0 ? w : w.slice(0, at)
    if (w === '--') { const more = words.slice(i + 1); if (first) { out.a.push(...more.slice(0, 1)); out.rest = more.slice(1) } else out.a.push(...more); return out }
    if (w === '-' || !w.startsWith('-')) { out.a.push(w); if (first) { out.rest = words.slice(i + 1); return out } continue }
    if (on.has(w)) { out.o.add(w); continue }
    if (takes.has(k) && (at >= 0 || k === w)) { if (!value(k, at < 0 ? words[++i] : w.slice(at + 1))) return null; continue }
    if (at > 0 && on.has(`${k}=`) && /^[\w.,-]+$/.test(w.slice(at + 1))) { out.o.add(k); continue }
    if (on.has(`${w}=`)) { out.o.add(w); continue }
    if (on.has('-#') && /^-\d+$/.test(w)) continue
    if (w.startsWith('--')) return null
    // Several short ones in one word. One with a value takes the rest of the word.
    for (let n = 1; n < w.length; n++) {
      const s = `-${w[n]!}`
      if (takes.has(s)) { if (!value(s, w.slice(n + 1) || words[++i])) return null; break }
      if (!on.has(s)) return null
      out.o.add(s)
    }
  }
  return out
}
/** The same for PowerShell, where an option is a word. A shortened one stays out too, and so does one with a colon. */
function cmdlet(words: string[], flags: string, valued = ''): Words | null {
  const on = set(flags), takes = set(valued), out: Words = { o: new Set(), v: new Map(), a: [], rest: [] }, many = (t: string): string[] => t.split(',').filter(Boolean)
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!, k = w.slice(1).toLowerCase()
    if (!w.startsWith('-')) out.a.push(...many(w))
    else if (on.has(k)) out.o.add(k)
    else if (takes.has(k) && words[i + 1] !== undefined) out.v.set(k, [...(out.v.get(k) ?? []), ...many(words[++i]!)])
    else return null
  }
  return out
}

const THIS_FOLDER = 'this folder'
const PARENT_FOLDER = 'the folder above'
const INTERNET = 'the internet'
const THIS_COMPUTER = 'this computer'
const SOMETHING = 'something'
const THAT = 'that'
const PROJECT_NEEDS = 'what this project needs'
/** Signs nobody sees, or that turn the direction of writing. */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g
/** A name as it was written. One that could be read as words of the app, in any of its languages, stands in quotation marks: a file called “nichts” must not read as “Löscht nichts”. Of a long one both ends stay, because the end says where it leads. */
function one(name: string): string {
  const n = name.replace(HIDDEN, '').replace(/[“”]/g, '"'), s = n.length > 60 ? `${n.slice(0, 28)}…${n.slice(-28)}` : n
  return s === '.' ? THIS_FOLDER : s === '..' ? PARENT_FOLDER : !s || /\s|…|[.,;:!?]$|^(nothing|none|no|any|anything|something|everything|all|and|or|nichts|kein|keine|alles|alle|etwas|und|oder|rien|aucun|aucune|tout|tous|toutes|et|ou)$/i.test(s) ? `“${s}”` : s
}
const names = (a: string[], most = 3): string => joined(a.map(one), most)
const joined = (x: string[], most: number): string => x.length > most ? `${x.slice(0, most).join(', ')} and ${x.length - most} more` : x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)!}` : x[0] ?? ''
/** For what gets lost: those that lead far away come first, and more of them are named. */
const lost = (a: string[]): string => names([...a.filter((n) => /[/\\~*?$]|\.\./.test(n)), ...a.filter((n) => !/[/\\~*?$]|\.\./.test(n))], 8)
const inFolder = (at: string): string => `, in the folder ${one(at)}`
/** What was given to a program along with its name. */
const given = (rest: string[]): string => (rest.length ? `, with ${one(rest.join(' '))}` : '')
/** Who is on the other side. Where two programs could read an address in two ways, nobody is named. */
function host(u: string): string {
  if (/[\\\s]/.test(u) || u.search(HIDDEN) >= 0 || /[$`{}[\]<>^|]/.test(u.replace(/^[a-z][a-z\d+.-]*:\/\//i, '').split(/[/?#]/)[0]!)) return INTERNET
  try { const h = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(u) ? u : `http://${u}`).hostname; return /^(localhost|127\.0\.0\.1)$/.test(h) ? THIS_COMPUTER : h || INTERNET } catch { return INTERNET }
}
/** The place of a project online. null: it isn't one, and some kinds of address start a program. */
const place = (u: string): string | null => { const at = /^[\w.-]+@([\w.-]+):/.exec(u); return at ? at[1]! : /^(https?|ssh|git):\/\//.test(u) ? host(u) : null }

/** A sentence marked "~" may be left out of a long list. One marked "!" must stay. */
type Say = (words: string[], name: string, piped?: boolean) => string | null
/** Without the sign. Only in front: a name can hold one too, and "Deletes ~" is the worst place to lose it. */
const bare = (says: string): string => says.replace(/^[~!]/, '')
const ordinary = (says: string): string => says.replace(/^~/, '')
const CODE = 'Runs code that stands in the command itself', MISTAKES = '~Checks the code for mistakes', VERSION = '~Shows which version is installed'
const script = (n: string): string => (n === 'test' ? 'Runs the tests of this project' : n === 'build' || n === 'all' ? 'Builds this project' : n === 'dev' || n === 'start' ? 'Starts this project' : n === 'lint' ? ordinary(MISTAKES) : `Runs “${n.replace(HIDDEN, '').slice(0, 60)}”, which this project set up itself`)
const tests = (a: string[]): string => (a.length ? `Runs the tests in ${names(a)}` : '~Runs the tests of this project')
const KEEPS = 'Runs the tests, and writes down what comes out as right from now on'
const shown = (a: string[]): string => a.length ? `~Shows ${names(a)}` : '~Shows what lies in this folder'

/** Names that surely are a state of the project. Every other one can be a file too. */
const STATE = /^(HEAD|main|master|develop|[\da-f]{7,40})([~^]\d*)*$/
/** Git, by its second word. */
const GIT: Record<string, Say> = {
  status: (w) => read(w, '-s --short -b --branch --porcelain= -u --untracked-files= --ignored -v -z') && '~Shows what changed',
  diff: (w) => read(w, '--stat --cached --staged --name-only --name-status --shortstat --numstat --word-diff --check -w --color --no-color --no-ext-diff', '-U --unified') && '~Shows what changed',
  log: (w) => read(w, '-# --oneline --graph --all --decorate --stat -p --patch --follow --name-only --name-status --reverse --no-merges --merges --no-color', '-n --max-count --since --until --after --before --author --grep --format --pretty --date -L') && '~Shows earlier states of the project',
  show: (w) => read(w, '--stat --name-only --name-status --no-color --oneline', '--format --pretty') && '~Shows an earlier state of the project',
  blame: (w) => read(w, '-w', '-L') && '~Shows who wrote which line',
  'ls-files': (w) => read(w, '-m -o -s -c -d --others --exclude-standard --modified --deleted --cached') && '~Shows files of the project',
  'rev-parse': (w) => read(w, '--short --abbrev-ref --show-toplevel --verify -q --git-dir --is-inside-work-tree') && '~Shows where the project stands',
  describe: (w) => read(w, '--tags --always --dirty --long') && '~Shows where the project stands',
  add: (w) => { const r = read(w, '-A --all -u --update -v --verbose -n --dry-run -N'); return r && (r.a.length && !r.a.includes('.') ? `~Picks ${names(r.a)} for the next saved state` : '~Picks all changes for the next saved state') },
  commit: (w) => { const r = read(w, '-a --all -v --allow-empty -q --quiet --amend --no-edit -s --signoff', '-m --message'); return r && (r.o.has('--amend') ? 'Replaces the last saved state with one that has the changes in it too' : r.a.length ? `Saves ${names(r.a)} as a state you can go back to` : r.o.has('-a') || r.o.has('--all') ? '~Saves all changes as a state you can go back to' : '~Saves the picked changes as a state you can go back to') },
  push: (w) => {
    const r = read(w, '-u --set-upstream --tags -f --force --force-with-lease --force-if-includes --all -q --quiet -v --verbose --dry-run -n --delete -d'), [to, ...what] = r?.a ?? [], far = to === undefined ? INTERNET : /[:/\\]/.test(to) ? place(to) : INTERNET
    if (!r || !far) return null
    if (r.o.has('--dry-run') || r.o.has('-n')) return '~Shows what would be sent'
    if (r.o.has('--delete') || r.o.has('-d')) return what.length ? `!Deletes ${lost(what)} on ${far}` : null
    if (what.some((x) => x.startsWith(':'))) return what.every((x) => /^:./.test(x)) ? `!Deletes ${lost(what.map((x) => x.slice(1)))} on ${far}` : null
    return r.o.has('-f') || r.o.has('--force') || r.o.has('--force-with-lease') || what.some((x) => x.startsWith('+')) ? `!Sends your saved states to ${far}, and replaces what is there` : `!Sends your saved states to ${far}`
  },
  pull: (w) => { const r = read(w, '--rebase --no-rebase --ff-only --autostash -q --quiet -v --tags --prune -p'), far = far1(r); return far && `Brings new states from ${far} into your files` },
  fetch: (w) => { const r = read(w, '--all --prune -p --tags -q --quiet -v', '--depth'), far = far1(r); return far && `~Looks on ${far} for new states, and your files stay` },
  clone: (w) => { const r = read(w, '-q --quiet --single-branch', '--depth -b --branch'), from = r?.a[0] === undefined ? null : place(r.a[0]); return r && from && r.a.length < 3 ? `Gets a project from ${from}` + (r.a[1] ? ` into ${one(r.a[1])}` : '') : null },
  branch: (w) => { const r = read(w, '-a --all -r --remotes -v -vv --list -l --show-current --merged --no-merged -d --delete -D -m --move', '--sort --contains'); return !r ? null : r.o.has('-D') ? `!Deletes the line of work ${lost(r.a)}, also when nothing else has it` : r.o.has('-d') || r.o.has('--delete') ? `!Deletes the line of work ${lost(r.a)}, if its states are somewhere else too` : r.o.has('-m') || r.o.has('--move') ? 'Gives a line of work another name' : r.a.length && !['-l', '--list', '--merged', '--no-merged', '--show-current'].some((x) => r.o.has(x)) && !r.v.has('--contains') ? `Begins the line of work ${one(r.a[0]!)}` : '~Shows the lines of work' },
  switch: (w) => { const r = read(w, '-q --quiet -', '-c --create'), fresh = r?.v.get('-c')?.[0] ?? r?.v.get('--create')?.[0]; return !r ? null : fresh ? `Begins the line of work ${one(fresh)} and goes to it` : r.a.length === 1 ? r.a[0] === '-' ? 'Goes to where you were before' : `Goes to ${one(r.a[0]!)}` : null },
  checkout: (w) => {
    const cut = w.indexOf('--'), r = read(cut < 0 ? w : w.slice(0, cut), '-q --quiet', '-b'), fresh = r?.v.get('-b')?.[0], paths = cut < 0 ? [] : w.slice(cut + 1)
    if (!r) return null
    if (fresh) return paths.length ? null : `Begins the line of work ${one(fresh)} and goes to it`
    if (paths.length) return `!Throws away the changes in ${lost(paths)}`
    // The first one is a state of the project only when it surely is one.
    if (r.a.length > 1) return `!Throws away the changes in ${lost(r.a.slice(1))}` + (STATE.test(r.a[0]!) ? '' : `, and in ${one(r.a[0]!)} if that is a file`)
    return r.a.length !== 1 ? null : r.a[0] === '.' ? '!Throws away all changes that aren’t saved' : STATE.test(r.a[0]!) ? `Goes to ${one(r.a[0]!)}` : `!Goes to ${one(r.a[0]!)}, or throws away the changes in it if that is a file`
  },
  restore: (w) => { const r = read(w, '-S --staged -W --worktree -q --quiet', '-s --source'); return !r?.a.length ? null : (r.o.has('-S') || r.o.has('--staged')) && !r.o.has('-W') && !r.o.has('--worktree') ? `~Takes ${names(r.a)} out of what is saved next, and the files stay as they are` : `!Throws away the changes in ${lost(r.a)}` },
  reset: (w) => { const r = read(w, '--hard --soft --mixed -q --quiet'), to = r?.a[0]; return !r ? null : r.o.has('--hard') ? r.a.length > 1 ? null : `!Throws away all changes that aren’t saved` + (to && to !== 'HEAD' ? `, and goes back to ${one(to)}` : '') : r.a.length === 1 && to !== 'HEAD' ? (STATE.test(to!) ? `Undoes saved states up to ${one(to!)}, and your files stay` : `Undoes saved states up to ${one(to!)}, or takes that file out of what is saved next, and your files stay`) : 'Takes files out of what is saved next, and the files stay as they are' },
  // "-e" takes a value, so it isn't here: a word such as "-en" would look like "only show it".
  clean: (w) => { const r = read(w, '-n --dry-run -f --force -d -x -X -q --quiet'); return !r ? null : r.o.has('-n') || r.o.has('--dry-run') ? '~Shows which files were never saved' : (r.a.length ? `!Deletes all files in ${lost(r.a)} that were never saved` : '!Deletes all files that were never saved') + (r.o.has('-x') || r.o.has('-X') ? ', also those the project leaves out on purpose' : '') },
  stash: (w) => { const [what = 'push', ...more] = w[0]?.startsWith('-') ? ['push', ...w] : w, r = read(more, '-u --include-untracked -k --keep-index -q -p --stat', '-m --message'); return !r ? null : what === 'push' ? 'Puts your changes aside, and they can be brought back' : what === 'pop' || what === 'apply' ? 'Brings back changes that were put aside' : what === 'list' || what === 'show' ? '~Shows changes that were put aside' : what === 'clear' ? '!Deletes everything that was put aside' : what === 'drop' ? '!Deletes one thing that was put aside' : null },
  merge: (w) => { const r = read(w, '--no-ff --ff-only --ff --squash --no-edit --no-commit --abort --continue -q', '-m'); return !r ? null : r.o.has('--abort') ? 'Gives up bringing two lines of work together' : r.a.length ? `Brings ${names(r.a)} into this line of work` : r.o.has('--continue') ? 'Goes on bringing two lines of work together' : null },
  rebase: (w) => { const r = read(w, '--abort --continue --skip -q --autostash', '--onto'); return !r ? null : r.o.has('--abort') ? 'Gives up moving your saved states' : r.o.has('--skip') ? 'Leaves out one saved state, and goes on' : 'Moves your saved states onto others, so they are written anew' },
  'cherry-pick': (w) => { const r = read(w, '--no-commit -n --abort --continue --skip -x'); return r && 'Takes single saved states over into this line of work' },
  revert: (w) => { const r = read(w, '--no-edit --no-commit -n --abort --continue'); return r && 'Takes a saved state back with a new one' },
  rm: (w) => { const r = read(w, '--cached -r -f --force -q'); return !r?.a.length ? null : r.o.has('--cached') ? `Takes ${names(r.a)} out of the project, and the files stay` : `!Deletes ${lost(r.a)}` },
  init: (w) => { const r = read(w, '-q --quiet', '-b --initial-branch'); return r && 'Begins to keep saved states here' },
  tag: (w) => { const r = read(w, '-l --list -a -d --delete -n', '-m --message'); return !r ? null : r.o.has('-d') || r.o.has('--delete') ? `!Deletes the name ${lost(r.a)} of a saved state` : r.a.length && !r.o.has('-l') && !r.o.has('--list') ? `~Gives a saved state the name ${one(r.a[0]!)}` : '~Shows names of saved states' },
  remote: (w) => (!w.length || (w.length === 1 && w[0] === '-v') || (w.length < 3 && w[0] === 'get-url') ? '~Shows where the project is kept online' : null),
  config: (w) => { const r = read(w, '--global --local --list -l', '--get'); return r && (r.v.has('--get') || r.o.has('--list') || r.o.has('-l')) && !r.a.length ? '~Shows settings of Git' : null },
}
/** Where a pull or a fetch goes to. One with a colon or a plus replaces a line of work here. */
function far1(r: Words | null): string | null { const [from, ...what] = r?.a ?? []; return !r || what.some((x) => /[:+]/.test(x)) ? null : from !== undefined && /[:/\\]/.test(from) ? place(from) : INTERNET }
const git: Say = (w) => {
  const r = read(w, '--no-pager --version', '-C', true), sub = r?.a[0], at = r?.v.get('-C')?.at(-1)
  if (r?.o.has('--version') && !sub) return VERSION
  if (!r || !sub || !Object.hasOwn(GIT, sub)) return null
  const says = GIT[sub]!(r.rest, sub)
  // Another folder is another project, so it isn't left out of a long list.
  return says && (at ? `${ordinary(says)}${inFolder(at)}` : says)
}

const ADD = '-D --save-dev -S --save -P --save-prod --production -E --save-exact -g --global --silent -s --legacy-peer-deps --force -f --no-audit --no-fund --frozen-lockfile --prefer-offline --ignore-scripts -y --yes --dev -d -w'
/** npm, pnpm, yarn and bun say nearly the same things. */
const packages: Say = (w, name) => {
  const r = read(w, '--silent -s --version -v', '--prefix', true), what = r?.a[0], more = r?.rest ?? [], at = r?.v.get('--prefix')?.at(-1), to = (f: string | undefined): string => (f ? inFolder(f) : ''), where = to(at)
  if (!r) return null
  if (!what) return r.o.has('--version') || r.o.has('-v') ? VERSION : name === 'yarn' || w.length ? `Installs ${PROJECT_NEEDS} from the internet` : null
  if (what === 'run' || what === 'run-script' || /^(test|t|start|build|dev|lint)$/.test(what)) {
    const run = what.startsWith('run'), s = run ? read(more, '--silent -s --if-present', '', true) : null
    if (run && !s) return null
    if (run && (!s!.a.length || s!.a[0] === '-')) return s!.a.length ? null : '~Shows what this project can run'
    const all = run ? s!.rest : more, cut = all.indexOf('--')
    // npm keeps options for itself as long as no "--" stands in front of them, and some of those start another program.
    if (name === 'npm' && all.slice(0, cut < 0 ? undefined : cut).some((x) => x.startsWith('-') && !/^(--silent|-s|--if-present)$/.test(x))) return null
    return `${script(run ? s!.a[0]! : what === 't' ? 'test' : what)}${given(all.filter((x, i) => i !== cut && !(name === 'npm' && (cut < 0 || i < cut) && /^(--silent|-s|--if-present)$/.test(x))))}${where}`
  }
  if (/^(exec|dlx|x)$/.test(what)) return npx(more, name)
  if (name === 'bun' && /^[^-].*\.\w+$/.test(what)) return `Runs the program ${one(what)}` + given(more)
  if (what === 'create' || what === 'init') {
    const c = read(more, '-y --yes', '', true), n = c?.a[0]
    if (n) return `Gets ${one(!n.startsWith('@') ? `create-${n}` : n.includes('/') ? n.replace('/', '/create-') : `${n}/create`)} from the internet and runs it` + given(c!.rest)
  }
  const x = read(more, `${ADD} --json --depth=`, '--omit --include --filter --prefix'), there = to(x?.v.get('--prefix')?.at(-1) ?? at), wide = x?.o.has('-g') || x?.o.has('--global') ? ' for the whole computer' : ''
  if (!x) return null
  if (/^(i|install|add|ci)$/.test(what)) return `Installs ${x.a.length ? names(x.a, 6) : PROJECT_NEEDS} from the internet` + wide + there
  if (/^(uninstall|remove|rm|un)$/.test(what)) return x.a.length ? `Removes ${names(x.a, 6)}` + wide + there : null
  if (/^(update|upgrade|up)$/.test(what)) return `Brings ${x.a.length ? names(x.a, 6) : 'the packages of this project'} up to date from the internet` + wide + there
  if (/^(ls|list|outdated|view|info|why|search)$/.test(what)) return '~Shows something about packages'
  if (what === 'audit') return x.a[0] === 'fix' ? 'Replaces packages with known weak points' : x.a.length ? null : '~Looks for packages with known weak points'
  if (what === 'publish') return '!Publishes this project for everybody'
  if (what === 'init' && !x.a.length) return 'Makes a new project here'
  return null
}
const npx: Say = (w) => {
  const r = read(w, '-y --yes --no-install', '', true), what = r?.a[0]
  if (!what || what === '-') return null
  // These four are Python's. What npm has under their names is something else.
  const known = Object.hasOwn(TOOLS, what) && !/^(pytest|mypy|ruff|black)$/.test(what) ? TOOLS[what]!(r!.rest, what) : `Runs ${one(what)}` + given(r!.rest)
  return known && `${ordinary(known)}${r!.o.has('--no-install') ? '' : `, and gets ${one(what)} from the internet if it isn’t here`}`
}
const ORDER = 'Puts the code in order', ORDERED = '~Checks whether the code is in order', REPAIRS = 'Checks the code for mistakes and repairs some by itself'
/** Tools that a project brings along. */
const TOOLS: Record<string, Say> = {
  tsc: (w) => { const r = read(w, '--noEmit -w --watch --pretty --strict --skipLibCheck -v --version', '-p --project'); return !r || r.a.some((x) => /^(true|false)$/i.test(x)) ? null : r.o.has('-v') || r.o.has('--version') ? VERSION : r.o.has('--noEmit') ? MISTAKES : 'Turns the code into JavaScript, and writes it down' },
  eslint: (w) => { const r = read(w, '--fix --quiet --cache --no-error-on-unmatched-pattern', '--ext --max-warnings'); return r && (r.o.has('--fix') ? REPAIRS : MISTAKES) },
  prettier: (w) => { const r = read(w, '--write -w --check -c --list-different -l --ignore-unknown -u'); return r && (r.o.has('--write') || r.o.has('-w') ? ORDER : r.o.size ? ORDERED : '~Shows the code in order') },
  ruff: (w) => { const [what = '', ...more] = w, r = read(more, what === 'format' ? '--check --diff -q --quiet' : '--fix --fix-only --unsafe-fixes --diff -q --quiet', '--select --ignore --extend-select'), looks = r?.o.has('--check') || r?.o.has('--diff'); return !r ? null : what === 'format' ? (looks ? ORDERED : ORDER) : what === 'check' ? (!r.o.has('--diff') && (r.o.has('--fix') || r.o.has('--fix-only')) ? REPAIRS : MISTAKES) : null },
  black: (w) => { const r = read(w, '--check --diff -q --quiet', '-l --line-length'); return r && (r.o.has('--check') || r.o.has('--diff') ? ORDERED : ORDER) },
  mypy: (w) => read(w, '--strict --ignore-missing-imports') && MISTAKES,
  vitest: (w) => { const r = read(w, '--run --watch --coverage --silent --passWithNoTests -u --update', '-t --testNamePattern --bail --testTimeout'); return r && (r.o.has('-u') || r.o.has('--update') ? KEEPS : tests(/^(run|watch)$/.test(r.a[0] ?? '') ? r.a.slice(1) : r.a)) },
  jest: (w) => { const r = read(w, '--watch --watchAll --coverage --ci --silent --verbose -i --runInBand -u --updateSnapshot --passWithNoTests', '-t --testNamePattern --maxWorkers'); return r && (r.o.has('-u') || r.o.has('--updateSnapshot') ? KEEPS : tests(r.a)) },
  pytest: (w) => { const r = read(w, '-v -vv -q -x -s -l --lf --ff --no-header -ra', '-k -m --maxfail --tb --durations -n'); return r && tests(r.a) },
}

/** Asking a page. `into`: where the answer is written. */
function web(all: string[], sends: boolean, way: string | undefined, into: string[], files: string[] = [], piped = false): string | null {
  if (!all.length) return null
  const who = [...new Set(all.map(host))], from = joined(who, who.length), to = into.filter((f) => !/^(-|\/dev\/null|\$null|nul)$/i.test(f)), other = way !== undefined && !/^(get|head)$/i.test(way)
  const deletes = /^delete$/i.test(way ?? ''), sending = sends || other || all.some((u) => u.includes('$'))
  // The old pipe description also covered a file literally named "that".
  const stdin = files.length === 1 && files[0] === '-'
  const fromPipe = stdin || (files.length === 1 && /^that$/.test(files[0]!.replace(HIDDEN, '')))
  if (piped && (deletes || !sending || !fromPipe)) return null
  const says = deletes ? `!Asks ${from} to delete something` : sending
    ? stdin ? `!Sends that to ${from}` : `!Sends ${files.length ? joined(files.map((f) => f === '-' ? THAT : one(f)), 6) : SOMETHING} to ${from}`
    : `Gets something from ${from}`
  return says + (!to.length ? '' : sends || other ? `, and writes the answer into ${names(to, 6)}` : `, and writes it into ${names(to, 6)}`)
}
const some = (r: Words, ...k: string[]): string[] => k.flatMap((x) => r.v.get(x) ?? [])
/** What a header may carry along: something of this computer, or a key. */
const carries = (v: string): boolean => /^@|\$|authorization|cookie|token|key|secret/i.test(v)
const curl: Say = (w, _name, piped) => {
  const r = read(w, '-s -S -L -f -i -I -v -O -g -4 -6 --silent --show-error --location --fail --include --head --verbose --compressed --remote-name --fail-with-body',
    '-o --output -c --cookie-jar -D --dump-header -X --request -d --data --data-raw --data-binary --data-urlencode --json -F --form -T --upload-file -u --user -b --cookie -H --header -A --user-agent -e --referer --url -m --max-time --connect-timeout --retry')
  if (!r) return null
  const sends = some(r, '-d', '--data', '--data-raw', '--data-binary', '--data-urlencode', '--json', '-F', '--form', '-T', '--upload-file', '-u', '--user', '-b', '--cookie').length > 0 || some(r, '-H', '--header', '-A', '--user-agent', '-e', '--referer').some(carries)
  const files = [...some(r, '-d', '--data', '--data-binary', '--json').flatMap((v) => /^@(.+)/.exec(v)?.[1] ?? []), ...some(r, '--data-urlencode').flatMap((v) => /^[^=]*@(.+)/.exec(v)?.[1] ?? []), ...some(r, '-F', '--form').flatMap((v) => /^[^=]*=@([^;]+)/.exec(v)?.[1] ?? []), ...some(r, '-T', '--upload-file')]
  return web([...r.a, ...some(r, '--url')], sends, some(r, '-X', '--request').at(-1), [...some(r, '-o', '--output', '-c', '--cookie-jar', '-D', '--dump-header'), ...(r.o.has('-O') || r.o.has('--remote-name') ? ['.'] : [])], files, piped)
}
const wget: Say = (w, _name, piped) => {
  const r = read(w, '-q --quiet -c --continue -nv --no-verbose -nc --no-clobber -N', '-O --output-document -P --directory-prefix -T --timeout -t --tries --post-data --post-file --method --body-data --body-file --header')
  if (!r) return null
  const into = some(r, '-O', '--output-document')
  return web(r.a, some(r, '--post-data', '--post-file', '--body-data', '--body-file').length > 0 || some(r, '--header').some(carries), some(r, '--method').at(-1), into.length ? into : r.v.has('-P') || r.v.has('--directory-prefix') ? some(r, '-P', '--directory-prefix') : ['.'], some(r, '--post-file', '--body-file'), piped)
}
// A comma parts names there, and an address can hold one.
const request: Say = (w) => { const r = w.some((x) => x.includes(',')) ? null : cmdlet(w, 'usebasicparsing passthru', 'uri outfile method body infile headers contenttype timeoutsec useragent'); return r && web([...r.a, ...some(r, 'uri')], some(r, 'body', 'infile', 'headers').length > 0, some(r, 'method').at(-1), some(r, 'outfile')) }

/** A program in a file, and what is given to it. */
const program = (file: string | undefined, rest: string[]): string | null => (!file || file.startsWith('-') ? null : `Runs the program ${one(file)}` + given(rest))
const simple: Say = (w) => program(w[0], w.slice(1))
const python: Say = (w) => {
  const r = read(w, '-u -B -O -I -s -E -V --version', '-m -c', true, '-m -c'), m = r?.v.get('-m')?.[0]
  if (!r) return null
  if (r.v.has('-c')) return CODE
  if (!m) return r.a.length ? program(r.a[0], r.rest) : r.o.has('-V') || r.o.has('--version') ? VERSION : null
  if (m === 'pip') return pip(r.rest, m)
  if (m === 'venv') return r.rest.length === 1 && !r.rest[0]!.startsWith('-') ? `Makes ${one(r.rest[0]!)}, a folder for packages` : null
  if (m === 'http.server') return !r.rest.length || (r.rest.length === 1 && /^\d+$/.test(r.rest[0]!)) ? 'Opens this folder to this computer and to others in your network' : null
  return /^(pytest|mypy|ruff|black)$/.test(m) ? TOOLS[m]!(r.rest, m) : m === 'unittest' && !r.rest.length ? tests([]) : `Runs ${one(m)}, a part of Python or of this project` + given(r.rest)
}
const node: Say = (w) => {
  const r = read(w, '--test --watch --experimental-strip-types --no-warnings --enable-source-maps --check -v --version', '--import -e --eval -p --print', true, '-e --eval -p --print')
  if (!r || some(r, '--import').some((x) => x !== 'tsx')) return null
  if (some(r, '-e', '--eval', '-p', '--print').length) return CODE
  if (r.o.has('--test')) return r.rest.some((x) => x.startsWith('-')) ? null : tests([...r.a, ...r.rest])
  return r.a.length ? r.o.has('--check') ? MISTAKES : program(r.a[0], r.rest) : r.o.has('-v') || r.o.has('--version') ? VERSION : null
}
const pip: Say = (w) => {
  const [what, ...more] = w, r = read(more, '-U --upgrade --user -q --quiet -y --yes --no-cache-dir --outdated -e --editable', '-r --requirement'), from = r ? some(r, '-r', '--requirement') : []
  if (what === '--version' || !r) return what === '--version' ? VERSION : null
  const own = what === 'install' ? r.a.filter((x) => /^\.\.?($|[/\\[])/.test(x)) : []
  if (own.length) { const other = r.a.filter((x) => !own.includes(x)); return `Runs the setup of ${own.length === 1 && /^\.([/\\]?$|\[)/.test(own[0]!) ? THIS_FOLDER : `the folder ${names(own, 6)}`} and installs it` + (from.length ? `, and what ${names(from)} names` : '') + (other.length ? `, and installs ${names(other, 6)} from the internet` : '') }
  if (what === 'install') return from.length ? (r.a.length ? `Installs what ${names(from)} names, and ${names(r.a, 6)}, from the internet` : `Installs what ${names(from)} names, from the internet`) : r.a.length ? `Installs ${names(r.a, 6)} from the internet` : null
  return what === 'uninstall' && r.a.length ? `Removes ${names(r.a, 6)}` : /^(list|show|freeze|check)$/.test(what ?? '') ? '~Shows something about packages' : null
}
const shell: Say = (w) => { const r = read(w, '-e -u -x -l', '-o', true); return r && program(r.a[0], r.rest) }
const powershell: Say = (w) => {
  for (let i = 0; i < w.length; i++) { const k = w[i]!.toLowerCase(); if (k === '-file') return program(w[i + 1], w.slice(i + 2)); if (k === '-executionpolicy') i++; else if (!/^-(noprofile|nologo|noninteractive)$/.test(k)) return null }
  return null
}

const cargo: Say = (w) => {
  const [what, ...all] = w, cut = all.indexOf('--'), r = read(cut < 0 ? all : all.slice(0, cut), '--release -r --all --workspace --all-features --no-default-features --all-targets -q --quiet -v --verbose --lib --bins --tests --locked --offline --check', '-p --package --features --bin --example --test -j --jobs'), end = cut < 0 ? [] : all.slice(cut + 1)
  if (what === '--version') return VERSION
  if (!r || (end.length && !/^(run|test)$/.test(what ?? ''))) return null
  switch (what) {
    case 'build': return 'Builds this project'
    case 'check': case 'clippy': return MISTAKES
    case 'test': return `${tests([])}` + given([...r.a, ...end])
    case 'run': return `Builds this project and starts it` + given([...r.a, ...end])
    case 'fmt': return r.o.has('--check') ? ORDERED : ORDER
    case 'clean': return '!Deletes what was built'
    case 'add': case 'install': return r.a.length ? `Installs ${names(r.a, 6)} from the internet` : null
    case 'remove': return `Removes ${names(r.a, 6)}`
    case 'new': case 'init': return 'Makes a new project here'
    default: return null
  }
}
const go: Say = (w) => {
  const [what, ...more] = w, r = read(more, '-v -race -cover -short', `-run -count -timeout -bench -tags ${what === 'build' ? '-o' : ''}`, what === 'run'), far = r?.a[0]?.includes('@')
  if (!r) return null
  switch (what) {
    case 'build': return `Builds this project` + (r.v.has('-o') ? `, and writes it into ${names(some(r, '-o'))}` : '')
    case 'test': return tests(r.a.filter((x) => x !== './...'))
    case 'vet': return MISTAKES
    case 'fmt': return ORDER
    case 'version': return VERSION
    case 'run': return !r.a.length ? null : far ? `Gets ${one(r.a[0]!)} from the internet and runs it` + given(r.rest) : program(r.a[0], r.rest)
    case 'get': case 'install': return r.a.length ? `Installs ${names(r.a, 6)} from the internet` : null
    case 'mod': return r.a[0] === 'tidy' || r.a[0] === 'download' ? `Installs ${PROJECT_NEEDS} from the internet` : null
    default: return null
  }
}
const dotnet: Say = (w) => {
  const [what, ...more] = w, r = read(more, '--no-restore --no-build --nologo', '-c --configuration -v --verbosity -f --framework --filter', what === 'run'), of = r?.a.length ? names(r.a) : 'this project'
  return what === '--version' ? VERSION : !r ? null : what === 'build' ? `Builds ${of}` : what === 'test' ? tests(r.a) : what === 'run' ? `Starts this project` + given([...r.a, ...r.rest]) : what === 'restore' ? `Installs what ${of} needs from the internet` : what === 'clean' ? '!Deletes what was built' : null
}
const make: Say = (w) => { const a = w.filter((x) => !/^(-j\d*|-s|-k|-B)$/.test(x)); return a.some((x) => /^-|=/.test(x)) ? null : a.length ? a.length === 1 ? script(a[0]!) : `Runs ${names(a, 6)}, which this project set up itself` : 'Builds this project' }

const docker: Say = (w) => {
  const [what, ...more] = w
  if (what === 'compose') {
    const c = read(more, '', '-f --file -p --project-name', true), sub = c?.a[0], file = c ? some(c, '-f', '--file') : [], of = file.length ? `what ${names(file)} names` : 'the parts of this project'
    const r = c && read(c.rest, sub === 'down' ? '-v --volumes --remove-orphans' : '-d --detach --build --force-recreate --wait -f --follow -a', sub === 'logs' ? '--tail' : '')
    return !r ? null : sub === 'up' ? `Starts ${of}` : sub === 'down' ? r.o.has('-v') || r.o.has('--volumes') ? `!Stops ${of}, and deletes what they have kept` : `Stops ${of}` : sub === 'stop' ? `Stops ${of}` : sub === 'restart' ? `Starts again ${of}` : sub === 'build' ? `Builds ${of}` : sub === 'logs' || sub === 'ps' ? '~Shows how the parts of this project are doing' : null
  }
  if (what === 'run') {
    const r = read(more, '--rm -i -t -d --interactive --tty --detach', '--name -p --publish -e --env -w --workdir -v --volume', true), of = r ? some(r, '-v', '--volume') : []
    const open = r && some(r, '-p', '--publish').length > 0, all = of.some((v) => /^(\/|\/\/?var\/run\/docker\.sock|[A-Za-z]:[/\\]?):/.test(v))
    if (!r?.a.length) return null
    const image = one(r.a[0]!)
    const starts = open && all ? `Starts ${image}, and opens it to the network, and gives it the whole computer, and gets it from the internet if it isn’t here`
      : open ? `Starts ${image}, and opens it to the network, and gets it from the internet if it isn’t here`
      : all ? `Starts ${image}, and gives it the whole computer, and gets it from the internet if it isn’t here`
      : `Starts ${image}, closed in for itself, and gets it from the internet if it isn’t here`
    return starts + given(r.rest) + (of.length && !all ? `. It can use ${names(of, 6)} on this computer` : '')
  }
  const r = read(more, '-a --all -f --force --follow -q --quiet --no-cache --pull', '-t --tag --tail -n --file')
  if (!r) return null
  if (what === 'ps' || what === 'images' || what === 'logs' || what === 'version' || what === 'info') return '~Shows what Docker has here'
  if (what === 'build') return `Builds a closed-in program out of ${r.a.length ? names(r.a) : THIS_FOLDER}`
  if (!r.a.length) return null
  return what === 'stop' ? `Stops ${names(r.a)}` : what === 'start' || what === 'restart' ? `Starts ${names(r.a)}` : what === 'rm' || what === 'rmi' ? `!Deletes ${lost(r.a)} in Docker` : what === 'pull' ? `Gets ${names(r.a)} from the internet` : null
}
/** Programs that install others for the whole computer. */
const installs: Say = (w, name) => {
  const [what, ...more] = w, r = read(more, '-y --yes -q -e --exact --silent --cask --accept-package-agreements --accept-source-agreements', name === 'winget' ? '--id' : ''), a = r ? [...r.a, ...some(r, '--id')] : []
  return !r ? null : what === 'install' && a.length ? `Installs ${names(a, 6)} for the whole computer, from the internet` : /^(uninstall|remove)$/.test(what ?? '') && a.length ? `Removes ${lost(a)} from the whole computer` : /^(list|search|info|show)$/.test(what ?? '') ? '~Shows something about programs' : what === 'update' && !a.length ? '~Looks for newer programs' : null
}

/** The words of a cmdlet that names files, however they were given. */
const paths = (r: Words | null): string[] => (r ? [...r.a, ...some(r, 'path', 'literalpath')] : [])
const list: Say = (w) => { const r = read(w, '-l -a -A -h -R -t -r -1 -S -F -d') ?? cmdlet(w, 'recurse force file directory name hidden', 'path literalpath filter include exclude depth'); return r && shown(paths(r)) }
const see: Say = (w) => { const r = read(w, '-n -A -b -s') ?? cmdlet(w, 'raw', 'path literalpath totalcount tail head encoding'), a = paths(r); return r && a.length ? shown(a) : null }
const ends: Say = (w, name) => { const r = read(w, '-# -q -v', '-n -c'); return r?.a.length ? name === 'head' ? `~Shows the beginning of ${names(r.a)}` : `~Shows the end of ${names(r.a)}` : null }
const GREP: [string, string] = ['-r -R -n -i -l -L -v -w -c -E -F -o -h -H -q -s -S -P -x -a --hidden --no-ignore --files --no-heading --color=', '-e -A -B -C -m -g --glob -t --type --include --exclude --exclude-dir --max-count']
const search: Say = (w, name) => { const r = read(w, ...GREP) ?? (name === 'select-string' ? cmdlet(w, 'casesensitive simplematch quiet list allmatches notmatch', 'pattern path context include exclude encoding') : null); return r && '~Searches for words in files' }
const WITH_ALL = ' with everything in it'
const wipe: Say = (w) => {
  const u = read(w, '-r -R -f -v -i -d --recursive --force --verbose'), r = u ?? cmdlet(w, 'recurse force', 'path literalpath'), a = paths(r)
  return !r || !a.length ? null : `!Deletes ${lost(a)}` + (r.o.has('-r') || r.o.has('-R') || r.o.has('--recursive') || r.o.has('recurse') ? WITH_ALL : '')
}
const REPLACES = ', and replaces what has that name there'
/** From one or more places to another. */
const carry = (copy: boolean): Say => (w) => {
  const r = read(w, '-r -R -a -p -v -f -n -i -u --recursive --force --verbose') ?? cmdlet(w, 'recurse force', 'path literalpath destination'), a = paths(r), to = r ? some(r, 'destination')[0] ?? (a.length > 1 ? a.pop() : undefined) : undefined
  // With the option for where it goes to, the names left are where it comes from.
  return !r || !a.length || to === undefined ? null : (copy ? `Copies ${names(a, 6)} to ${one(to)}` : `Moves ${names(a, 6)} to ${one(to)}`) + (r.o.has('-n') || r.o.has('-i') ? '' : REPLACES)
}
const folder: Say = (w) => { const r = read(w, '-p -v --parents') ?? cmdlet(w, 'force', 'path'), a = paths(r); return a.length ? `~Makes the folder${a.length > 1 ? 's' : ''} ${names(a)}` : null }
const fresh: Say = (w) => {
  const r = cmdlet(w, '', 'path itemtype name value'), kind = r ? some(r, 'itemtype')[0]?.toLowerCase() ?? 'file' : '', a = r ? [...paths(r), ...some(r, 'name')] : []
  return !r || !a.length || !/^(file|directory)$/.test(kind) ? null : kind === 'file' ? `~Makes the file ${names(a)}` : `~Makes the folder ${names(a)}`
}
const find: Say = (w) => {
  const from: string[] = [], rest = [...w]
  while (rest.length && !/^[-!]/.test(rest[0]!)) from.push(rest.shift()!)
  const gone = rest.at(-1) === '-delete' && rest.length > 1; if (gone) rest.pop()
  while (rest.length) { const k = rest.shift()!; if (/^(!|-not|-o|-or|-a|-and|-print|-empty|-print0)$/.test(k)) continue; if (!/^-(name|iname|path|ipath|type|maxdepth|mindepth|size|mtime|mmin|newer)$/.test(k) || rest.shift() === undefined) return null }
  return gone ? `!Deletes everything that fits in ${from.length ? lost(from) : THIS_FOLDER}` : `~Looks for files in ${from.length ? names(from) : THIS_FOLDER}`
}
const rights: Say = (w) => { const all = w[0] === '-R', [mode, ...a] = all ? w.slice(1) : w; return mode && a.length && /^([0-7]{3,4}|[ugoa]*[+=-][rwxX]+)$/.test(mode) && !a.some((x) => x.startsWith('-')) ? `Changes who may read, write or start ${names(a, 6)}` + (all ? ' and everything in it' : '') : null }
const stop: Say = (w) => { const r = read(w, '-9 -15 -TERM -KILL') ?? cmdlet(w, 'force', 'id name'), a = r ? [...r.a, ...some(r, 'id', 'name')] : []; return a.length && a.every((x) => /^[\w.-]+$/.test(x) && !x.startsWith('-') && !/^0+$/.test(x)) ? `Ends the running program${a.length > 1 ? 's' : ''} ${names(a, 6)}` : null }
const EVERY = '!Ends every program it can reach'
/** 0 and -1 are no single program. In front, -1 is only the kind of the sign. */
const kill: Say = (w, name) => (w.some((x, i) => x === '0' || (x === '-1' && i > 0)) ? EVERY : stop(w, name))
const taskkill: Say = (w) => (w.some((x, i) => x.toLowerCase() === '/im' && w[i + 1] === '*') ? EVERY : null)
const pack: Say = (w) => {
  // Without a stroke the values stand behind in the order of their letters. Only one that takes the next word, standing last, is read right.
  if (w[0] && !w[0].startsWith('-') && /[fC]./.test(w[0])) return null
  const r = read(w[0] && !w[0].startsWith('-') ? [`-${w[0]}`, ...w.slice(1)] : w, '-x -c -t -z -j -J -v', '-f -C'), file = r?.v.get('-f')?.[0], to = r?.v.get('-C')?.at(-1)
  // A colon after more than a drive letter names another computer.
  return !r || !file || /^[^/\\]{2,}:/.test(file) ? null : r.o.has('-x') ? `Unpacks ${one(file)} into ${to ? one(to) : THIS_FOLDER}, and replaces files with the same name` : r.o.has('-c') ? r.a.length ? `Packs ${names(r.a, 6)} into ${one(file)}` + REPLACES : null : r.o.has('-t') ? `~Shows what is in ${one(file)}` : null
}
const unpack: Say = (w, name) => { const r = name === 'unzip' ? read(w, '-o -q -n', '-d') : cmdlet(w, 'force', 'path literalpath destinationpath'), a = paths(r), to = r ? some(r, '-d', 'destinationpath')[0] : undefined; return a.length !== 1 ? null : `Unpacks ${one(a[0]!)} into ${to ? one(to) : THIS_FOLDER}, and may replace files with the same name` }
const nothing = (says: string, flags = '', valued = ''): Say => (w) => { const r = read(w, flags, valued); return r && !r.a.length ? says : null }

const SAYS: Record<string, Say> = {
  ...TOOLS, git, npm: packages, pnpm: packages, yarn: packages, bun: packages, npx, bunx: npx, pnpx: npx, node, python, pip, bash: shell, sh: shell, zsh: shell, powershell, pwsh: powershell, tsx: simple, perl: simple, ruby: simple, php: simple, cargo, go, dotnet, make, gradle: make, docker,
  winget: installs, brew: installs, apt: installs, 'apt-get': installs, choco: installs, scoop: installs, curl, wget, 'invoke-webrequest': request,
  ls: list, cat: see, head: ends, tail: ends, grep: search, rg: search, 'select-string': search, find, rm: wipe, cp: carry(true), mv: carry(false), mkdir: folder, 'new-item': fresh, touch: (w) => (w.length && !w.some((x) => x.startsWith('-')) ? `~Makes the file${w.length > 1 ? 's' : ''} ${names(w)}` : null),
  rmdir: (w) => { const a = w.filter((x) => !/^\/[sq]$/i.test(x)); return a.length && !a.some((x) => x.startsWith('-')) ? `!Deletes ${lost(a)}` + (w.some((x) => /^\/s$/i.test(x)) ? WITH_ALL : '') : null },
  chmod: rights, kill, taskkill, tar: pack, unzip: unpack, 'expand-archive': unpack,
  cd: (w) => { const r = cmdlet(w, '', 'path literalpath'), a = w[0] === '-' ? ['-'] : paths(r); return a.length > 1 ? null : a[0] === '-' ? 'Goes back to the folder before' : !a.length ? 'Goes into your own folder' : a[0] === '..' ? `Goes into ${PARENT_FOLDER}` : `Goes into the folder ${one(a[0]!)}` },
  echo: () => '~Writes some words', pwd: nothing('~Shows which folder it is in'), whoami: nothing('~Shows who you are here'), date: nothing('~Shows the time'), true: nothing('~Does nothing'), clear: nothing('~Clears the page'), hostname: nothing('~Shows the name of this computer'), ps: () => '~Shows which programs run', tasklist: () => '~Shows which programs run', 'get-process': () => '~Shows which programs run',
  printenv: () => 'Shows the settings of this computer, and there can be keys among them', df: nothing('~Shows how full the disk is', '-h'), du: (w) => { const r = read(w, '-s -h -a -c', '-d --max-depth'); return r && '~Shows how large something is' }, tree: (w) => { const r = read(w, '-a -d', '-L -I'); return r && shown(r.a) },
  which: (w) => (w.some((x) => x.startsWith('-')) ? null : '~Shows where a program is'), sleep: (w) => (w.some((x) => !/^(-seconds|-s|[\d.]+[smh]?)$/i.test(x)) ? null : '~Waits a moment'), wc: (w) => read(w, '-l -w -c -m') && '~Counts words or lines', sort: (w) => { const r = read(w, '-r -n -u -h -f', '-k -t'); return r?.a.length ? '~Shows sorted lines' : null },
  'set-content': (w) => { const r = cmdlet(w, 'nonewline force', 'path literalpath value encoding'), a = r ? [...some(r, 'path', 'literalpath'), ...r.a] : []; return a.length ? `Writes something into ${one(a[0]!)}, in place of what was there` : null }, 'add-content': (w) => { const r = cmdlet(w, 'nonewline force', 'path literalpath value encoding'), a = r ? [...some(r, 'path', 'literalpath'), ...r.a] : []; return a.length ? `Writes something at the end of ${one(a[0]!)}` : null },
}
const SAME: Record<string, string> = { python3: 'python', py: 'python', pip3: 'pip', sls: 'select-string', dir: 'ls', gci: 'ls', 'get-childitem': 'ls', type: 'cat', gc: 'cat', 'get-content': 'cat', del: 'rm', erase: 'rm', ri: 'rm', 'remove-item': 'rm', rd: 'rmdir', copy: 'cp', 'copy-item': 'cp', cpi: 'cp', move: 'mv', 'move-item': 'mv', mi: 'mv', md: 'mkdir', ni: 'new-item', 'set-location': 'cd', sl: 'cd', chdir: 'cd', 'write-output': 'echo', 'write-host': 'echo', printf: 'echo', iwr: 'invoke-webrequest', irm: 'invoke-webrequest', 'invoke-restmethod': 'invoke-webrequest', 'stop-process': 'kill', where: 'which', 'get-command': 'which', 'get-location': 'pwd', 'start-sleep': 'sleep', ac: 'add-content' }
/** What is said at least when the rest can't be read, so that a deletion never hides behind an option. */
const AT_LEAST: Record<string, string> = { rm: '!Deletes something', rmdir: '!Deletes something', find: '!Looks for files and does something with them', kill: '!Ends running programs', taskkill: '!Ends running programs', mv: '!Moves something', cp: '!Copies something', chmod: '!Changes who may use something', curl: '!Talks to the internet', wget: '!Talks to the internet', 'invoke-webrequest': '!Talks to the internet', tar: '!Packs or unpacks something', docker: '!Does something with Docker', git: '!Does something with Git' }

/** After a pipe these only shorten, sort or count what came before. With a file or an unknown option they aren't one any more. */
const FILTERS: Record<string, (w: string[]) => boolean> = {
  head: (w) => read(w, '-# -q', '-n -c')?.a.length === 0, tail: (w) => read(w, '-# -q', '-n -c')?.a.length === 0, cat: (w) => !w.length, wc: (w) => read(w, '-l -w -c -m')?.a.length === 0, sort: (w) => read(w, '-r -n -u -h -f', '-k -t')?.a.length === 0 || cmdlet(w, 'descending unique', 'property') !== null, uniq: (w) => read(w, '-c -d -u -i')?.a.length === 0,
  grep: (w) => { const r = read(w, ...GREP); return !!r && r.a.length + (r.v.has('-e') ? 1 : 0) <= 1 }, rg: (w) => { const r = read(w, ...GREP); return !!r && r.a.length <= 1 }, 'select-string': (w) => { const r = cmdlet(w, 'casesensitive simplematch quiet list allmatches notmatch', 'pattern context'); return !!r && r.a.length <= 1 },
  cut: (w) => read(w, '-s', '-d -f -c')?.a.length === 0, tr: (w) => (read(w, '-d -s -c')?.a.length ?? 9) <= 2, jq: (w) => (read(w, '-r -c -s -e -M')?.a.length ?? 9) <= 1, 'select-object': (w) => cmdlet(w, 'unique', 'first last skip property expandproperty') !== null, 'measure-object': (w) => cmdlet(w, 'line word character sum average') !== null, 'out-string': (w) => !w.length, 'out-null': (w) => !w.length, 'format-table': (w) => cmdlet(w, 'autosize wrap', 'property') !== null, 'format-list': (w) => cmdlet(w, '', 'property') !== null, 'convertto-json': (w) => cmdlet(w, 'compress', 'depth') !== null,
}
const SHORT: Record<string, string> = { select: 'select-object', measure: 'measure-object', 'sort-object': 'sort', ft: 'format-table', fl: 'format-list' }
const SHELLS = set('bash sh zsh dash ksh fish cmd powershell pwsh iex invoke-expression'), LANGUAGES = set('python node perl ruby php lua deno bun tsx osascript rscript')
/** Whether a program after a pipe runs what comes in. Only where another program is surely named, it doesn't. */
function blind(name: string, w: string[]): boolean {
  const named = (x: string | undefined): boolean => !!x && !x.startsWith('-') && !/^\/(dev|proc)\//.test(x), a = LANGUAGES.has(name) && w[0] === 'run' ? w.slice(1) : w, next = (i: number): boolean => i >= 0 && a[i + 1] !== undefined && a[i + 1] !== '-'
  if (SHELLS.has(name)) return /^(iex|invoke-expression|cmd)$/.test(name) || (!named(a[0]) && !next(a.findIndex((x) => (/^(powershell|pwsh)$/.test(name) ? /^-(file|command)$/i : /^-c$/).test(x))))
  return LANGUAGES.has(name) && !named(a[0]) && !next(a.findIndex((x) => /^-(e|c|m|p|ne|pe|nle)$/.test(x)))
}
const CANT = '!Runs something the app can’t put into words'
const UNSURE = ', in a way the app can’t put into words'
const ADMIN = ', with the rights of an administrator'
const BLIND = '!Runs whatever comes out of that, without anybody having seen it'

/** Words that only a shell can follow. */
const STEERS = set('for while until if then else elif fi do done case esac select foreach function coproc [ [[ ! time in { }')
/** They run something else that stands in their words. */
const WRAPS = set('xargs env nohup nice timeout watch exec command eval invoke-expression iex start-job invoke-command start-process start parallel setsid stdbuf winpty wsl cmd busybox ssh')
/** After these a name can mean anything. */
const TURNS = set('alias set-alias sal nal new-alias hash source . eval export setx shopt trap enable import-module ipmo declare typeset readonly read mapfile readarray unset unalias set-item si set-variable sv new-psdrive')
/** Settings in front of a command that only change how it talks. Any other can make it start something else. */
const QUIET = /^(NODE_ENV|CI|PORT|HOST|DEBUG|FORCE_COLOR|NO_COLOR|COLOR|COLUMNS|TERM|TZ|LANG|LC_\w+|PYTHONUNBUFFERED|PYTHONIOENCODING|PYTHONUTF8|PYTHONDONTWRITEBYTECODE|RUST_LOG|RUST_BACKTRACE|NEXT_TELEMETRY_DISABLED|DO_NOT_TRACK|GIT_TERMINAL_PROMPT|CGO_ENABLED|GOOS|GOARCH|VITE_\w+)$/

/** A drive of PowerShell that is no disk, such as env: or alias:. Writing there can change what a name means, reading there shows keys. */
const onDrive = (w: string): boolean => /(^|,)[a-z]{2,}:/i.test(w)
const DRIVES = set('new-item set-content add-content out-file rm ls cat cp mv mkdir')

/** Bash opens a connection when something is written into such a path. null: it is a file like any other. */
const wire = (w: string): string | null => { const m = /^\/dev\/(?:tcp|udp)\/([^/]*)/.exec(w); return m ? host(m[1]!) : null }

interface Part { words: string[]; into: string[]; /** Those of "into" where something is only added. */ adds: Set<string>; piped: boolean }
/** Signs that look like others, are read in a way of their own by one of the shells, or that nobody sees. */
const STRANGE = /[\u0000-\u0008\u000b-\u001f\u007f-\u00a0\u1680\u2000-\u200f\u201f\u2028-\u202f\u205f-\u206f\u3000\ufeff]|(^|\s)[\u2010-\u2015\u2212]/
/** Parts of a command with their words. null when there is something in it that the two shells read differently, or that only they can read. */
function apart(command: string): Part[] | null {
  const t = command.trim().replace(/\r\n/g, '\n'), parts: Part[] = []
  if (STRANGE.test(t)) return null
  let words: string[] = [], into: string[] = [], adds = new Set<string>(), word = '', open = false, file = false, add = false, piped = false
  const end = (): void => { if (open) { if (file) { into.push(word); if (add) adds.add(word); file = false } else words.push(word) } word = ''; open = false }
  /** A line that breaks right after a pipe goes on in the next one. */
  const close = (pipe: boolean, line = false): boolean => { end(); if (file) return false; if (words.length || into.length) { parts.push({ words, into, adds, piped }); words = []; into = []; adds = new Set(); piped = pipe } else if (!line) piped = pipe; return true }
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!, after = t[i + 1] ?? ''
    if (c === '\'' || c === '"') {
      const to = t.indexOf(c, i + 1), inner = t.slice(i + 1, to)
      // PowerShell takes round quotation marks for straight ones, and in Bash a stroke in front of the last one keeps the text open.
      if (to < 0 || (c === '"' ? /[`\u201c-\u201e]|\$[({]|\\$/ : /[\u2018-\u201b]/).test(inner)) return null
      word += inner; open = true; i = to; continue
    }
    if (/[`{}()<\u2018-\u201e]/.test(c) || (c === '$' && /['"]/.test(after))) return null
    // The rest of the line is a remark.
    if (c === '#' && !open) { while (i + 1 < t.length && t[i + 1] !== '\n') i++; continue }
    if (c === '\\') { if (!after || /[\s"'$`\\|&;>#*?!~]/.test(after)) return null; word += c; open = true; continue }
    // "2>&1" only says where mistakes are shown.
    const quiet = open ? null : /^(?:[1-6*]?>&[12]|[1-6*&]?>{1,2}[ \t]*(?:\/dev\/null|\$null|nul)(?=$|[\s;|&]))/i.exec(t.slice(i))
    if (quiet) { i += quiet[0].length - 1; continue }
    if (c === '>' || (c === '&' && after === '>')) {
      if (c === '&') i++
      if (/^[1-6*]$/.test(word)) { word = ''; open = false }
      end(); if (file) return null
      file = true; add = t[i + 1] === '>'; if (add) i++
      if (/[&|]/.test(t[i + 1] ?? '')) return null
      continue
    }
    if ((c === '&' || c === '|') && after === c) { if (!close(false)) return null; i++; continue }
    if (c === ';' || c === '\n') { if (!close(false, c === '\n')) return null; continue }
    if (c === '|') { if (!close(true)) return null; continue }
    // In front of everything it only means "run this", as PowerShell has it.
    if (c === '&') { if (words.length || open) { if (!close(false)) return null } continue }
    if (/\s/.test(c)) { end(); continue }
    word += c; open = true
  }
  return close(false) ? parts : null
}

interface Line { text: string; light: boolean; keep: boolean }
/** One sentence for each thing it does. null when there is nothing that the app could say for sure. */
export function toldCommand(command: string): string[] | null {
  if (command.length > 4_000) return null
  const parts = apart(command), base = (w: string | undefined): string => (w ?? '').toLowerCase().replace(/\.(exe|cmd)$/, '')
  if (!parts?.length || parts.some((p) => STEERS.has(base(p.words[0])))) return null
  const out: Line[] = []; let known = 0
  const line = (says: string, light = false): void => {
    const text = bare(says)
    if (!light || out.at(-1)?.text !== text) out.push({ text, light, keep: says.startsWith('!') })
  }
  for (const [n, p] of parts.entries()) {
    let words = p.words, admin = false, turned = false
    const odd: string[] = [], settings = (): void => { while (/^[A-Za-z_]\w*\+?=/.test(words[0] ?? '')) { const name = words[0]!.split(/\+?=/)[0]!; if (!QUIET.test(name)) odd.push(name); words = words.slice(1) } }
    settings()
    if (/^(sudo|doas)$/.test(base(words[0]))) {
      const s = read(words.slice(1), '-n -E -H', '-u --user', true); admin = true
      if (!s?.a.length) { known += p.piped ? 1 : 0; line((p.piped ? BLIND : CANT) + ADMIN); continue }
      words = [s.a[0]!, ...s.rest]; settings()
    }
    const raw = base(words[0]), name = Object.hasOwn(SAME, raw) ? SAME[raw]! : Object.hasOwn(SHORT, raw) ? SHORT[raw]! : raw, rest = words.slice(1), start = one(words[0] ?? ''), files = p.into.filter((x) => wire(x) === null), far = p.into.flatMap((x) => wire(x) ?? []), into = files.length ? names(files, 6) : '', over = files.filter((x) => !p.adds.has(x)), more = files.filter((x) => p.adds.has(x))
    let says: string | null, sure = true
    const pipedSend = p.piped && !odd.length && (name === 'curl' || name === 'wget') ? SAYS[name]!(rest, name, true) : null
    const drive = (DRIVES.has(name) && rest.some(onDrive)) || p.into.some(onDrive)
    if (!words.length) { says = odd.length ? `Sets ${names(odd, 6)}, which can change what the rest does` : ''; turned = odd.length > 0 || drive; sure = turned || !!into || !!far.length }
    else if (p.piped && !odd.length && Object.hasOwn(FILTERS, name) && FILTERS[name]!(rest)) { if (!into && !far.length && !admin) continue; says = into || far.length ? '' : null }
    else if (p.piped && blind(name, rest)) says = BLIND
    else if (pipedSend) says = pipedSend
    else if (name === 'set' && rest.every((x) => /^-[euxo]+$|^pipefail$/.test(x))) says = '~Stops at the first mistake'
    else if (TURNS.has(name) || words[0]!.startsWith('$') || (raw === 'printf' && !!rest[0]?.startsWith('-') && rest[0] !== '--') || drive) { const quiet = name === 'export' && rest.length > 0 && rest.every((x) => QUIET.test(x.split('=')[0]!)); says = quiet ? `~Sets ${names(rest.map((x) => x.split('=')[0]!), 6)}` : drive && Object.hasOwn(AT_LEAST, name) ? AT_LEAST[name]! + UNSURE : `!Runs ${start} in a way the app can’t put into words`; turned = !quiet; sure = quiet }
    else if (WRAPS.has(name)) { says = CANT; sure = p.piped }
    else if (p.piped && name === 'tee' && rest.some((x) => wire(x) !== null) && rest.every((x) => x === '-a' || !x.startsWith('-'))) { const also = rest.filter((x) => x !== '-a' && wire(x) === null); says = `!Sends that to ${names(rest.flatMap((x) => wire(x) ?? []))}` + (also.length ? `, and writes it into ${names(also, 6)} too` : '') }
    else if (p.piped && (name === 'set-content' || name === 'add-content' || name === 'out-file')) {
      const r = cmdlet(rest, 'nonewline force append noclobber', 'path literalpath filepath encoding'), to = r ? [...some(r, 'path', 'literalpath', 'filepath'), ...r.a][0] : undefined
      says = to === undefined ? 'Writes that into a file' : name === 'add-content' || r!.o.has('append') ? `Adds that to ${one(to)}` : `Writes that into ${one(to)}, in place of what was there`
    }
    else if (p.piped) says = name === 'rm' ? (rest.every((x) => x.startsWith('-')) ? '!Deletes all of that' : odd.length ? null : SAYS.rm!(rest, name)) : name === 'tee' && rest.length && !rest.some((x) => x.startsWith('-') && x !== '-a') ? rest.includes('-a') ? `Adds that to ${names(rest.filter((x) => x !== '-a'), 6)} too` : `Writes that into ${names(rest, 6)} too, in place of what was there` : `!Gives that to ${start}, and the app can’t say what happens with it`
    else says = odd.length || !Object.hasOwn(SAYS, name) ? null : SAYS[name]!(rest, name)
    if (says === null) {
      const least = Object.hasOwn(AT_LEAST, name) && !odd.length ? AT_LEAST[name]! : null
      sure = least !== null
      says = odd.length ? `!Runs ${start} with ${names(odd, 6)} set, and the app can’t say what that changes` : least ? least + UNSURE : Object.hasOwn(SAYS, name) ? `!Runs ${start} in a way the app can’t put into words` : `!Runs ${start}, which the app doesn’t know`
    }
    const light = says.startsWith('~') && !admin && !into && !far.length
    if (sure) known++
    let full = admin ? ordinary(says) + ADMIN : says
    if (into) {
      const replaced = over.length ? names(over, 6) : '', added = more.length ? names(more, 6) : ''
      if (name === 'echo' && !admin) {
        full = over.length ? `Writes some words into ${replaced}, in place of what was there` : `Adds some words to ${added}`
        if (over.length && more.length) full += `, and adds some words to ${added}`
      } else if (!words.length && !says) {
        full = more.length ? `Adds nothing to ${into}` : `!Empties ${into}`
      } else {
        const writes = !!says
        if (over.length) full += writes ? `, and writes the result into ${replaced}, in place of what was there` : `Writes the result into ${replaced}, in place of what was there`
        if (more.length) full += writes || over.length ? `, and adds the result to ${added}` : `Adds the result to ${added}`
      }
    }
    if (full) line(full, light)
    if (far.length) line(`!Sends the result to ${names(far)}`)
    // From here on every name could be another program.
    if (turned) { if (n < parts.length - 1) line('!After that the app can’t say what the rest does'); break }
  }
  if (!known || !out.length) return null
  if (out.length <= 6) return out.map((l) => `${l.text}.`)
  // What deletes, sends or isn't known is never among those that are left out without a word.
  const room = Math.max(0, 5 - out.filter((l) => !l.light).length)
  let light = 0, heavy = 0
  const seen = out.filter((l) => (l.light ? light++ < room : l.keep || heavy++ < 12)), left = out.length - seen.length
  return [...seen.map((l) => `${l.text}.`), ...(left ? [heavy > 12 ? `And ${left} more things, and some of them change something.` : `And ${left} more things.`] : [])]
}
