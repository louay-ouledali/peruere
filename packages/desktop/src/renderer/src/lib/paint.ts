/** Tells the parts of code apart, so that they can have a tone of their own. Good enough for reading, for the languages most people write. What it doesn't know stays plain. */
export type Kind = 'remark' | 'text' | 'number' | 'word' | 'added' | 'removed'
export type Part = [kind: Kind | null, text: string]

const C = 'break case catch class const continue default do else enum extends false finally for if import in instanceof interface new null package private protected public return static super switch this throw throws true try typeof var void while'
const WORDS: Record<string, string> = {
  js: `${C} abstract any as asserts async await boolean debugger declare delete export from function get implements infer is keyof let namespace never number object of override readonly satisfies set string symbol type undefined unique unknown using with yield`,
  java: `${C} abstract assert boolean byte char double final float goto implements int long native non-sealed permits record sealed short strictfp synchronized transient volatile yield`,
  kotlin: 'abstract as break by catch class companion const constructor continue data do else enum false final finally for fun get if import in init inline interface internal is it lateinit null object open operator out override package private protected public return sealed set super suspend this throw true try typealias val var vararg when where while',
  c: `alignas alignof auto bool break case catch char class concept const constexpr const_cast continue decltype default delete do double dynamic_cast else enum explicit extern false final float for friend goto if inline int long mutable namespace new noexcept nullptr operator override private protected public register reinterpret_cast requires return short signed sizeof static static_cast struct switch template this throw true try typedef typename union unsigned using virtual void volatile while NULL`,
  csharp: `${C} abstract as async await base bool byte char checked decimal delegate double dynamic event explicit extern fixed float foreach get global goto implicit init int internal is lock long nameof namespace object operator out override params partial readonly record ref required sbyte sealed set short sizeof stackalloc string struct uint ulong unchecked unsafe ushort using virtual volatile when where with yield`,
  go: 'any break case chan const continue default defer else fallthrough false for func go goto if import interface iota map nil package range return select struct switch true type var bool byte error float32 float64 int int32 int64 rune string uint uint8 uint32 uint64',
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type union unsafe use where while bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize String Vec Option Result Some None Ok Err',
  swift: 'actor as associatedtype async await break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate final for func guard if import in init inout internal is lazy let mutating nil open operator override private protocol public repeat required rethrows return self Self some static struct subscript super switch throw throws true try typealias unowned var weak where while',
  php: `${C} abstract and array as callable declare echo elseif empty endif endfor endforeach endswitch endwhile exit fn foreach function global goto implements include include_once insteadof isset list match namespace or print readonly require require_once trait unset use xor yield`,
  dart: `${C} abstract as async await bool covariant deferred double dynamic export external factory Function get hide implements int is late library mixin num on operator part required rethrow sealed set show String sync typedef with yield`,
  python: 'and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield',
  ruby: 'alias and attr_accessor attr_reader begin break case class def defined do else elsif end ensure false for if in include module next nil not or private protected public raise redo require require_relative rescue retry return self super then true undef unless until when while yield',
  shell: 'break case continue do done elif else esac exit export fi for function if in local read return select set shift source then trap unset until while alias cd echo eval exec printf sudo',
  powershell: 'begin break catch class continue data do dynamicparam else elseif end enum exit filter finally for foreach from function if in param process return switch throw trap try until using while',
  sql: 'add all alter and any as asc autoincrement begin between bigint blob boolean by cascade case char check column commit constraint create cross database date default delete desc distinct drop else end exists false foreign from full function group having if in index inner insert int integer into is join key left like limit not null numeric offset on or order outer over partition primary procedure real references replace returning right rollback select set table text then timestamp transaction trigger true truncate union unique update using values varchar view when where with',
  data: 'true false null yes no on off none nan inf True False None',
  docker: 'ADD ARG AS CMD COPY ENTRYPOINT ENV EXPOSE FROM HEALTHCHECK LABEL MAINTAINER ONBUILD RUN SHELL STOPSIGNAL USER VOLUME WORKDIR',
  lua: 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while',
}
const NUMBER = '(?<number>(?<![\\w$])(?:0[xX][\\da-fA-F_]+|0[bB][01_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?)(?:[a-zA-Z%]{0,4}(?![\\w])))', NAME = '(?<name>[\\p{L}_$][\\p{L}\\p{N}_$]*)', QUOTED = '"(?:\\\\[^]|[^"\\\\\\n])*"?|\'(?:\\\\[^]|[^\'\\\\\\n])*\'?'
/** `(?![^])` is the end of everything: with several lines `$` would be the end of the first one. A line that begins with a star is part of a remark whose beginning isn't shown. */
const SLASHES = '(?<remark>\\/\\/[^\\n]*|\\/\\*[^]*?(?:\\*\\/|(?![^]))|(?<=^[ \\t]*)\\*(?:[ \\t/][^\\n]*)?$)', HASH = '(?<remark>(?<![^\\s;])#[^\\n]*)'
const make = (remark: string, text: string, name = NAME): RegExp => new RegExp(`${remark}|(?<text>${text})|${NUMBER}|${name}`, 'gmu')
const LIKE_C = make(SLASHES, QUOTED), LIKE_JS = make(SLASHES, `${QUOTED}|\`(?:\\\\[^]|[^\`\\\\])*\`?`), LIKE_SH = make(HASH, QUOTED)
interface Way { read: RegExp; words: string; /** Capitals don't matter. */ any?: true }
const WAYS: Record<string, Way> = {
  js: { read: LIKE_JS, words: 'js' }, java: { read: LIKE_C, words: 'java' }, kotlin: { read: make(SLASHES, `"""[^]*?(?:"""|(?![^]))|${QUOTED}`), words: 'kotlin' }, c: { read: make(`${SLASHES}|(?<word>^[ \\t]*#[ \\t]*[a-z]+)`, QUOTED), words: 'c' }, csharp: { read: LIKE_C, words: 'csharp' }, go: { read: LIKE_JS, words: 'go' },
  // A single quote in Rust is a letter or the name of a lifetime.
  rust: { read: make(SLASHES, '"(?:\\\\[^]|[^"\\\\])*"?|\'(?:\\\\[^\\n]+?|[^\'\\\\\\n])\''), words: 'rust' }, swift: { read: LIKE_C, words: 'swift' }, dart: { read: LIKE_C, words: 'dart' }, php: { read: make(`(?<remark>\\/\\/[^\\n]*|\\/\\*[^]*?(?:\\*\\/|(?![^]))|(?<![^\\s;])#(?!\\[)[^\\n]*)`, QUOTED), words: 'php' },
  python: { read: make(HASH, `[rbfuRBFU]{0,2}(?:"""[^]*?(?:"""|(?![^]))|'''[^]*?(?:'''|(?![^]))|${QUOTED})`), words: 'python' }, ruby: { read: LIKE_SH, words: 'ruby' }, shell: { read: LIKE_SH, words: 'shell' }, powershell: { read: make('(?<remark><#[^]*?(?:#>|(?![^]))|(?<![^\\s;])#[^\\n]*)', '"(?:`[^]|[^"`])*"?|\'[^\']*\'?'), words: 'powershell', any: true },
  sql: { read: make('(?<remark>--[^\\n]*|\\/\\*[^]*?(?:\\*\\/|(?![^])))', "'(?:''|[^'])*'?|\"[^\"\\n]*\"?"), words: 'sql', any: true }, lua: { read: make('(?<remark>--(?:\\[\\[[^]*?(?:\\]\\]|(?![^]))|[^\\n]*))', QUOTED), words: 'lua' }, docker: { read: LIKE_SH, words: 'docker' },
  json: { read: new RegExp(`(?<remark>\\/\\/[^\\n]*)|(?<key>"(?:\\\\[^]|[^"\\\\\\n])*"(?=\\s*:))|(?<text>"(?:\\\\[^]|[^"\\\\\\n])*"?)|${NUMBER}|${NAME}`, 'gmu'), words: 'data' },
  yaml: { read: new RegExp(`${HASH}|(?<key>^[ \\t]*(?:- )?[\\w./-]+(?=[ \\t]*[:=]))|(?<word>^[ \\t]*\\[[^\\n]*\\])|(?<text>${QUOTED})|${NUMBER}|${NAME}`, 'gmu'), words: 'data' },
  css: { read: new RegExp(`(?<remark>\\/\\*[^]*?(?:\\*\\/|(?![^])))|(?<text>${QUOTED})|(?<word>@[\\w-]+|!important)|(?<number>#[\\da-fA-F]{3,8}\\b|(?<![\\w-])-?\\d*\\.?\\d+(?:[a-z%]+)?)|(?<key>[\\w-]+)`, 'gmu'), words: 'data' },
  html: { read: /(?<remark><!--[^]*?(?:-->|(?![^])))|(?<word><\/?[A-Za-z][\w:.-]*|<!\w+|\/?>)|(?<text>(?<==)\s*(?:"[^"]*"?|'[^']*'?))|(?<key>[^<>"'=]+|[^])/gmu, words: 'data' },
}
const NAMES: Record<string, string> = {
  javascript: 'js', typescript: 'js', js: 'js', ts: 'js', jsx: 'js', tsx: 'js', mjs: 'js', cjs: 'js', mts: 'js', cts: 'js', java: 'java', groovy: 'java', gradle: 'java', kotlin: 'kotlin', kt: 'kotlin', kts: 'kotlin', scala: 'kotlin', c: 'c', h: 'c', cpp: 'c', 'c++': 'c', cc: 'c', hpp: 'c', ino: 'c', objc: 'c', m: 'c', csharp: 'csharp', 'c#': 'csharp', cs: 'csharp', go: 'go', golang: 'go', rust: 'rust', rs: 'rust', swift: 'swift', dart: 'dart', php: 'php',
  python: 'python', py: 'python', pyi: 'python', ruby: 'ruby', rb: 'ruby', bash: 'shell', sh: 'shell', shell: 'shell', zsh: 'shell', console: 'shell', fish: 'shell', powershell: 'powershell', ps1: 'powershell', psm1: 'powershell', pwsh: 'powershell', sql: 'sql', lua: 'lua', dockerfile: 'docker', docker: 'docker', makefile: 'shell', make: 'shell',
  json: 'json', jsonc: 'json', json5: 'json', yaml: 'yaml', yml: 'yaml', toml: 'yaml', ini: 'yaml', cfg: 'yaml', conf: 'yaml', properties: 'yaml', css: 'css', scss: 'css', less: 'css', html: 'html', htm: 'html', xml: 'html', svg: 'html', vue: 'html', svelte: 'html', astro: 'html', xaml: 'html', csproj: 'html',
}
const SETS = new Map(Object.entries(WORDS).map(([k, all]) => [k, new Set(all.split(' '))]))
/** Longer than this it stays plain: nobody reads it for its colours, and it would hold the window up. */
const LONGEST = 80_000

const TITLES: Record<string, string> = { js: 'JavaScript', javascript: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TypeScript', py: 'Python', rb: 'Ruby', rs: 'Rust', kt: 'Kotlin', cs: 'C#', csharp: 'C#', cpp: 'C++', golang: 'Go', sh: 'Shell', bash: 'Shell', zsh: 'Shell', console: 'Shell', ps1: 'PowerShell', powershell: 'PowerShell', pwsh: 'PowerShell', yml: 'YAML', md: 'Markdown', php: 'PHP', html: 'HTML', css: 'CSS', scss: 'SCSS', sql: 'SQL', json: 'JSON', jsonc: 'JSON', yaml: 'YAML', toml: 'TOML', xml: 'XML', svg: 'SVG', csv: 'CSV', ini: 'INI', txt: 'Text' }
/** How a language is written above its code. */
export const titleOf = (language: string): string => { const l = language.toLowerCase(); return Object.hasOwn(TITLES, l) ? TITLES[l]! : language[0]!.toUpperCase() + language.slice(1) }
/** The language of a file by its name. */
export const languageOf = (file: string): string => { const name = file.split(/[/\\]/).at(-1)!.toLowerCase(); return name === 'dockerfile' || name === 'makefile' ? name : name.includes('.') ? name.split('.').at(-1)! : '' }

/** Endings that need no colours but are files all the same. */
const PLAIN = new Set('md markdown txt csv tsv log lock env gitignore dockerignore editorconfig example pdf docx xlsx pptx png jpg jpeg gif webp ico bat cmd mdx rst tex graphql proto prisma sql ipynb r jl ex exs erl hs clj tf hcl nix zig'.split(' '))
/** Whether a word can be the name of a file. Things like example.com or list.sort have no ending that is known. */
export const isFileName = (name: string): boolean => { const l = languageOf(name); return !/^(?:https?:|www\.|@)/i.test(name) && (Object.hasOwn(NAMES, l) || PLAIN.has(l)) }
/** The same as `paint`, line by line, so that a remark over many lines keeps its tone. */
export function paintLines(code: string, language: string): Part[][] {
  const out: Part[][] = [[]]
  for (const [kind, words] of paint(code, language)) words.split('\n').forEach((t, i) => { if (i) out.push([]); if (t) out.at(-1)!.push([kind, t]) })
  return out
}
/** The parts of a piece of code one after the other. Together they are always exactly the code itself. */
export function paint(code: string, language: string): Part[] {
  const name = language.toLowerCase()
  if (code.length > LONGEST) return [[null, code]]
  if (name === 'diff' || name === 'patch') return code.split(/(?<=\n)/).map((l): Part => [/^\+(?!\+\+)/.test(l) ? 'added' : /^-(?!--)/.test(l) ? 'removed' : /^(?:@@|\+\+\+|---|diff |index )/.test(l) ? 'remark' : null, l])
  const way = Object.hasOwn(NAMES, name) ? WAYS[NAMES[name]!]! : null
  if (!way) return [[null, code]]
  const words = SETS.get(way.words)!, out: Part[] = []
  const put = (kind: Kind | null, text: string): void => { if (!text) return; const last = out.at(-1); if (last && last[0] === kind) last[1] += text; else out.push([kind, text]) }
  let at = 0
  for (const m of code.matchAll(way.read)) {
    const g = m.groups!
    put(null, code.slice(at, m.index)); at = m.index + m[0].length
    put(g['remark'] !== undefined ? 'remark' : g['text'] !== undefined ? 'text' : g['number'] !== undefined ? 'number' : g['word'] !== undefined || (g['name'] !== undefined && words.has(way.any ? g['name'].toLowerCase() : g['name'])) ? 'word' : null, m[0])
  }
  put(null, code.slice(at))
  return out
}
