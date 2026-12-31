/** What a word of a command is: a place on the disk, or only text such as a pattern or a number. */
export type Kind = 'path' | 'text'
export interface Given { text: string; kind: Kind; wild: boolean }
export interface Parsed { words: Given[]; /** Names of the options that were given, without dashes. */ options: Set<string> }

/** The options of a program that the app knows to be harmless. Any other option makes the whole command unknown. */
export interface Options {
  /** Letters without a value. */
  on?: string
  /** Letters that may have something glued to them, such as -U3. */
  glued?: string
  /** Letters and long names that take a value, and what it is. */
  takes?: Record<string, Kind>
  /** Long names, bare or with =text. */
  long?: string
  /** What the other words are, in order. The last kind counts for the rest. None: it takes no words. */
  words?: Kind[]
  /** -20 is a number of lines. */
  numbers?: boolean
}
const own = <T>(o: Record<string, T> | undefined, k: string): T | undefined => (o && Object.hasOwn(o, k) ? o[k] : undefined)
const longs = new WeakMap<Options, Set<string>>()

/** Reads the words the way the usual programs do. null: something in it is not known. Short forms of long names are never accepted. */
export function parse(args: string[], wild: boolean[], o: Options): Parsed | null {
  let long = longs.get(o)
  if (!long) longs.set(o, long = new Set((o.long ?? '').split(' ').filter(Boolean)))
  const words: Given[] = [], rest: { text: string; wild: boolean }[] = [], options = new Set<string>()
  let ended = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    const next = (kind: Kind): boolean => { if (++i >= args.length) return false; words.push({ text: args[i]!, kind, wild: wild[i]! }); return true }
    if (ended || a === '-' || !a.startsWith('-')) { rest.push({ text: a, wild: wild[i]! }); continue }
    if (wild[i]) return null
    if (a === '--') { ended = true; continue }
    if (a.startsWith('--')) {
      const cut = a.indexOf('=')
      const name = cut < 0 ? a.slice(2) : a.slice(2, cut)
      const kind = name.length > 1 ? own(o.takes, name) : undefined
      options.add(name)
      if (kind) { if (cut >= 0) words.push({ text: a.slice(cut + 1), kind, wild: false }); else if (!next(kind)) return null } else if (!long.has(name)) return null
      continue
    }
    if (o.numbers && /^-\d+$/.test(a)) continue
    for (let k = 1; k < a.length; k++) {
      const c = a[k]!
      options.add(c)
      const kind = own(o.takes, c)
      if (kind) { if (k + 1 < a.length) words.push({ text: a.slice(k + 1), kind, wild: false }); else if (!next(kind)) return null; break }
      if (o.glued?.includes(c)) break
      if (!o.on?.includes(c)) return null
    }
  }
  const kinds = o.words ?? []
  if (!kinds.length && rest.length) return null
  for (const [i, r] of rest.entries()) words.push({ ...r, kind: kinds[Math.min(i, kinds.length - 1)]! })
  return { words, options }
}

const text: Kind[] = ['text'], paths: Kind[] = ['path']
const GREP: Options = {
  on: 'nHhilLcoqsvwxEFGPzabyrRTUZ', takes: { A: 'text', B: 'text', C: 'text', m: 'text', e: 'text', f: 'path', regexp: 'text', file: 'path', include: 'text', exclude: 'text', 'exclude-dir': 'text', context: 'text', 'after-context': 'text', 'before-context': 'text', 'max-count': 'text' },
  long: 'line-number ignore-case recursive dereference-recursive files-with-matches files-without-match count only-matching quiet silent no-messages invert-match word-regexp line-regexp extended-regexp fixed-strings perl-regexp basic-regexp with-filename no-filename text byte-offset null color colour', words: ['text', 'path'], numbers: true,
}
export const RG: Options = {
  on: 'nNiSswxlcovFUHIPpaq0V', takes: { e: 'text', f: 'path', g: 'text', t: 'text', T: 'text', A: 'text', B: 'text', C: 'text', m: 'text', M: 'text', j: 'text', r: 'text', E: 'text', d: 'text', regexp: 'text', file: 'path', glob: 'text', iglob: 'text', type: 'text', 'type-not': 'text', 'after-context': 'text', 'before-context': 'text', context: 'text', 'max-count': 'text', 'max-depth': 'text', 'max-columns': 'text', sort: 'text', sortr: 'text', replace: 'text', color: 'text' },
  long: 'files files-with-matches files-without-match count count-matches line-number no-line-number ignore-case smart-case case-sensitive word-regexp line-regexp fixed-strings multiline multiline-dotall only-matching invert-match heading no-heading column json stats trim vimgrep with-filename no-filename pcre2 type-list text quiet null hidden', words: ['text', 'path'], numbers: false,
}
/** Programs of Bash that only show something, with the options for which that is true. */
export const SHOWS: Record<string, Options> = {
  ls: { on: 'laAhRSt1rdFGpiscnmxoghkQbBCNv', takes: { I: 'text', ignore: 'text' }, long: 'all almost-all human-readable recursive reverse size directory classify color group-directories-first time-style sort time full-time inode', words: paths },
  cat: { on: 'nAbEsTvet', long: 'number show-all number-nonblank squeeze-blank show-ends show-tabs', words: paths },
  head: { on: 'qvz', takes: { n: 'text', c: 'text', lines: 'text', bytes: 'text' }, long: 'quiet silent verbose', words: paths, numbers: true },
  tail: { on: 'qvz', takes: { n: 'text', c: 'text', lines: 'text', bytes: 'text' }, long: 'quiet silent verbose', words: paths, numbers: true },
  wc: { on: 'lwcmL', long: 'lines words bytes chars max-line-length', words: paths },
  pwd: { on: 'LPW' }, whoami: {}, sleep: { words: text }, true: { words: text }, false: { words: text }, type: { on: 'apt', words: text }, which: { on: 'a', words: text },
  uname: { on: 'asrnmvpio' }, basename: { on: 'az', takes: { s: 'text' }, words: text }, dirname: { on: 'z', words: text }, realpath: { on: 'emsz', words: paths },
  grep: GREP, egrep: GREP, fgrep: GREP, rg: RG,
  stat: { on: 'Lt', takes: { c: 'text', format: 'text', printf: 'text' }, words: paths }, file: { on: 'bi', long: 'brief mime mime-type', words: paths },
  du: { on: 'hsackxbm', takes: { d: 'text', 'max-depth': 'text' }, long: 'human-readable summarize all total bytes apparent-size', words: paths }, df: { on: 'hTk', words: paths },
  cut: { on: 'sz', takes: { d: 'text', f: 'text', c: 'text', b: 'text', delimiter: 'text', fields: 'text', characters: 'text' }, long: 'only-delimited complement', words: paths }, tr: { on: 'dscCt', words: text },
  diff: { on: 'uNrqbBwiyEZastdpc', takes: { U: 'text', C: 'text', W: 'text', x: 'text' }, long: 'brief recursive unified new-file ignore-all-space ignore-space-change ignore-blank-lines ignore-case side-by-side color strip-trailing-cr report-identical-files text minimal', words: paths },
  cmp: { on: 'slb', takes: { n: 'text' }, words: paths }, nl: { takes: { b: 'text', n: 'text', s: 'text', w: 'text', v: 'text' }, words: paths },
  sort: { on: 'nrufbdghiMRVszcC', takes: { k: 'text', t: 'text', key: 'text', 'field-separator': 'text' }, long: 'reverse numeric-sort unique ignore-case human-numeric-sort version-sort general-numeric-sort stable check', words: paths },
  tree: { on: 'adfpshDCiFQ', takes: { L: 'text', I: 'text', P: 'text' }, long: 'dirsfirst noreport gitignore prune', words: paths },
  test: { on: 'aoefdrwxsznqlgthLpS', words: paths }, hostname: {},
  sha256sum: { on: 'bt', words: paths }, sha1sum: { on: 'bt', words: paths }, md5sum: { on: 'bt', words: paths }, jq: { on: 'rcMSnejCs', long: 'raw-output compact-output slurp null-input exit-status sort-keys tab', words: ['text', 'path'] },
}
export const UNIQ: Options = { on: 'cdiuz', takes: { f: 'text', s: 'text', w: 'text' }, long: 'count repeated unique ignore-case', words: paths }
export const DATE: Options = { on: 'uR', glued: 'I', takes: { d: 'text', date: 'text' }, long: 'utc iso-8601 rfc-3339', words: text }
/** Programs of Bash that make or change files. */
export const WRITES: Record<string, Options> = {
  mkdir: { on: 'pv', takes: { m: 'text' }, long: 'parents verbose', words: paths }, touch: { on: 'acm', takes: { d: 'text', t: 'text', r: 'path' }, long: 'no-create', words: paths },
  cp: { on: 'rRafnvpuTi', long: 'recursive archive force no-clobber verbose update preserve', words: paths }, mv: { on: 'fnvuTi', long: 'force no-clobber verbose update', words: paths }, tee: { on: 'a', long: 'append', words: paths },
}
export const RM: Options = { on: 'fvi', long: 'force verbose interactive', words: paths }

/** How many words follow each test of `find`, and what they are. */
const FIND: Record<string, Kind | null> = { ...Object.fromEntries('name iname path ipath wholename iwholename regex iregex type xtype size mtime mmin atime amin ctime cmin maxdepth mindepth perm user group links regextype printf'.split(' ').map((n) => [n, 'text' as const])), newer: 'path', anewer: 'path', cnewer: 'path', samefile: 'path', ...Object.fromEntries('not a o and or print print0 ls empty prune true false depth mount xdev readable writable executable daystart noleaf'.split(' ').map((n) => [n, null])) }
export function parseFind(args: string[], wild: boolean[]): Parsed | null {
  const words: Given[] = []
  let i = 0
  for (; i < args.length && !/^[-!(]/.test(args[i]!); i++) words.push({ text: args[i]!, kind: 'path', wild: wild[i]! })
  for (; i < args.length; i++) {
    if (/^[!()]$/.test(args[i]!)) continue
    const kind = args[i]!.startsWith('-') && !wild[i] ? own(FIND, args[i]!.slice(1)) : undefined
    if (kind === undefined) return null
    if (kind) { if (++i >= args.length) return null; words.push({ text: args[i]!, kind, wild: wild[i]! }) }
  }
  return { words, options: new Set() }
}

const DIFF = 'stat shortstat numstat name-only name-status summary patch no-patch color no-color word-diff ignore-all-space ignore-space-change ignore-blank-lines check exit-code quiet minimal patience histogram raw full-index abbrev no-prefix dirstat function-context unified diff-filter find-renames find-copies no-renames relative text'
const LOG: Options = {
  on: 'pbwszRagiEFPm', glued: 'UMCB', numbers: true, takes: { n: 'text', S: 'text', G: 'text', 'max-count': 'text', since: 'text', until: 'text', after: 'text', before: 'text', author: 'text', committer: 'text', grep: 'text', skip: 'text', date: 'text' },
  long: `${DIFF} oneline graph decorate no-decorate all branches tags remotes merges no-merges first-parent reverse follow abbrev-commit no-abbrev-commit parents children left-right cherry-pick full-history simplify-by-decoration pretty format invert-grep regexp-ignore-case source boundary topo-order date-order notes no-notes`, words: paths,
}
/** What git only shows, with the options for which that is true. */
export const GIT_SHOWS: Record<string, Options> = {
  status: { on: 'sbvz', glued: 'u', long: 'short branch porcelain long verbose ignored untracked-files ahead-behind show-stash', words: paths },
  log: LOG, show: LOG, diff: { on: 'pbwszRaW', glued: 'UMCB', takes: { S: 'text', G: 'text' }, long: `${DIFF} cached staged merge-base`, words: paths },
  blame: { on: 'wlsefct', glued: 'MC', takes: { L: 'text', date: 'text' }, long: 'porcelain show-name show-number show-email', words: paths },
  'ls-files': { on: 'modcsktuvz', long: 'others exclude-standard modified deleted cached stage error-unmatch unmerged full-name', words: paths }, 'ls-tree': { on: 'rtdlz', long: 'name-only full-name', words: paths },
  'rev-parse': { on: 'q', long: 'show-toplevel abbrev-ref short verify is-inside-work-tree git-dir show-prefix symbolic-full-name quiet git-common-dir all', words: paths }, 'merge-base': { words: paths }, 'check-ignore': { on: 'vqn', words: paths },
  describe: { long: 'tags always dirty abbrev all long contains exact-match match', words: paths }, shortlog: { on: 'snec', long: 'summary numbered email since until all no-merges', words: paths },
  grep: { on: 'niwlLchHvEFGPpWaIq', takes: { e: 'text', f: 'path', A: 'text', B: 'text', C: 'text', m: 'text' }, long: 'line-number ignore-case word-regexp name-only files-with-matches files-without-match count show-function perl-regexp fixed-strings extended-regexp heading break color no-color cached text all-match and or not', words: ['text', 'path'], numbers: true },
  branch: { on: 'avrl', long: 'all list show-current remotes verbose sort merged no-merged contains format column no-color color', words: text },
  tag: { on: 'l', glued: 'n', long: 'list sort format contains merged column', words: text }, remote: { on: 'v', long: 'verbose' },
}
export const GIT_WRITES: Record<string, Options> = {
  add: { on: 'AuvnN', long: 'all update dry-run verbose intent-to-add', words: paths }, mv: { on: 'nvk', words: paths }, init: { on: 'q', takes: { b: 'text', 'initial-branch': 'text' }, long: 'quiet', words: paths },
  branch: { words: text }, tag: { words: text },
}
export const GIT_CONFIG = /^(user\.(name|email)|core\.\w+|init\.\w+|pull\.\w+|branch\.[\w./-]+)$/i
export const GIT_COMMIT: Options = { on: 'aqsvn', takes: { m: 'text', F: 'path', message: 'text', file: 'path', author: 'text', date: 'text' }, long: 'all amend no-edit signoff quiet verbose allow-empty no-verify', words: paths }
export const GIT_SWITCH: Options = { on: 'q', takes: { c: 'text', create: 'text' }, long: 'quiet detach no-guess guess', words: text }
export const NPM_LIST: Options = { on: 'al', takes: { depth: 'text' }, long: 'all json long parseable production prod dev', words: text }

/** A command of PowerShell. All names are lower case, with the short forms it takes. */
interface Cmdlet { on?: string; takes?: Record<string, Kind>; words?: Kind[]; does: 'shows' | 'names' | 'filters' | 'reads' | 'writes' | 'moves' | 'deletes' }
const place = { path: 'path', literalpath: 'path', erroraction: 'text', ea: 'text' } as const
const PS: [string, Cmdlet][] = [
  ['get-childitem gci ls dir', { on: 'recurse r rec s force name file directory hidden', takes: { ...place, filter: 'text', include: 'text', exclude: 'text', depth: 'text' }, words: ['path', 'text'], does: 'names' }],
  ['get-item gi', { on: 'force', takes: place, words: ['path'], does: 'names' }], ['resolve-path rvpa', { on: 'relative', takes: place, words: ['path'], does: 'names' }],
  ['get-content gc cat type', { on: 'raw', takes: { ...place, totalcount: 'text', head: 'text', first: 'text', tail: 'text', last: 'text', encoding: 'text', readcount: 'text' }, words: ['path'], does: 'reads' }],
  ['select-string sls', { on: 'casesensitive simplematch quiet list notmatch allmatches', takes: { ...place, pattern: 'text', context: 'text', include: 'text', exclude: 'text', encoding: 'text' }, words: ['text', 'path'], does: 'reads' }],
  ['get-filehash', { takes: { ...place, algorithm: 'text' }, words: ['path'], does: 'shows' }], ['test-path', { takes: { ...place, pathtype: 'text' }, words: ['path'], does: 'shows' }],
  ['get-location gl pwd', { does: 'shows' }], ['get-command gcm', { takes: { name: 'text', commandtype: 'text', erroraction: 'text', ea: 'text' }, words: ['text'], does: 'shows' }], ['get-date', { takes: { format: 'text' }, words: ['text'], does: 'shows' }],
  ['write-output echo write', { does: 'shows' }], ['start-sleep sleep', { takes: { seconds: 'text', s: 'text', milliseconds: 'text' }, words: ['text'], does: 'shows' }], ['compare-object diff', { on: 'includeequal', words: ['text', 'text'], does: 'shows' }],
  ['select-object select', { on: 'unique', takes: { first: 'text', last: 'text', skip: 'text', property: 'text', expandproperty: 'text', index: 'text' }, words: ['text'], does: 'filters' }], ['sort-object sort', { on: 'descending unique', takes: { property: 'text' }, words: ['text'], does: 'filters' }],
  ['measure-object measure', { on: 'line word character sum average maximum minimum', takes: { property: 'text' }, words: ['text'], does: 'filters' }], ['format-table ft', { on: 'autosize wrap hidetableheaders', takes: { property: 'text' }, words: ['text'], does: 'filters' }], ['format-list fl', { takes: { property: 'text' }, words: ['text'], does: 'filters' }], ['out-null', { does: 'filters' }], ['where-object where', { takes: Object.fromEntries('property value like notlike eq ne match notmatch gt ge lt le contains'.split(' ').map((n) => [n, 'text' as const])), words: ['text'], does: 'filters' }], ['get-process gps ps', { takes: { name: 'text', id: 'text' }, words: ['text'], does: 'shows' }], ['write-host', { does: 'shows' }], ['out-string', { on: 'stream', takes: { width: 'text' }, does: 'filters' }],
  ['mkdir md', { on: 'force', takes: { path: 'path' }, words: ['path'], does: 'moves' }], ['new-item ni', { on: 'force', takes: { path: 'path', name: 'path', itemtype: 'text', type: 'text', value: 'text' }, words: ['path'], does: 'moves' }],
  ['copy-item copy cp cpi', { on: 'recurse r force', takes: { ...place, destination: 'path', filter: 'text', include: 'text', exclude: 'text' }, words: ['path', 'path'], does: 'moves' }], ['move-item move mv mi', { on: 'force', takes: { ...place, destination: 'path' }, words: ['path', 'path'], does: 'moves' }], ['rename-item ren rni', { on: 'force', takes: { ...place, newname: 'path' }, words: ['path', 'path'], does: 'moves' }],
  ['set-content sc', { on: 'force nonewline', takes: { ...place, value: 'text', encoding: 'text' }, words: ['path', 'text'], does: 'writes' }], ['add-content ac', { on: 'force nonewline', takes: { ...place, value: 'text', encoding: 'text' }, words: ['path', 'text'], does: 'writes' }],
  ['out-file', { on: 'append force nonewline', takes: { filepath: 'path', literalpath: 'path', encoding: 'text', width: 'text' }, words: ['path'], does: 'writes' }], ['tee-object tee', { on: 'append', takes: { filepath: 'path', literalpath: 'path' }, words: ['path'], does: 'writes' }],
  ['remove-item ri rm del erase rd rmdir', { on: 'force fo', takes: place, words: ['path'], does: 'deletes' }],
]
export const CMDLETS: Record<string, Cmdlet> = Object.fromEntries(PS.flatMap(([names, c]) => names.split(' ').map((n) => [n, c])))

export function parseCmdlet(args: string[], c: Cmdlet): Parsed | null {
  const words: Given[] = [], options = new Set<string>()
  const add = (value: string, kind: Kind): void => { for (const t of kind === 'path' ? value.split(',') : [value]) words.push({ text: t, kind, wild: kind === 'path' && /[*?[]/.test(t) }) }
  let place = 0
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (!a.startsWith('-')) { const kind = c.words?.[place++]; if (!kind) return null; add(a, kind); continue }
    const cut = a.indexOf(':')
    const name = (cut < 0 ? a.slice(1) : a.slice(1, cut)).toLowerCase()
    const kind = own(c.takes, name)
    options.add(name)
    if (kind) { const value = cut >= 0 && cut + 1 < a.length ? a.slice(cut + 1) : args[++i]; if (value === undefined) return null; add(value, kind) } else if (cut >= 0 || !c.on?.split(' ').includes(name)) return null
  }
  return { words, options }
}
