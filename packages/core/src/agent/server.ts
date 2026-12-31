import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The TypeScript a project has installed itself. Up to version 6 it brings a server written in JavaScript, from 7 on a program that speaks the protocol of editors. */
export interface TypeScript { /** The folder that holds its node_modules. */ from: string; kind: 'old' | 'new'; program: string }
/** A place in a file. Lines and columns count from 1. */
export interface Spot { file: string; line: number; col: number }
export interface Named { name: string; kind: string; line: number; depth: number }
/** A part of one line that gets other words. */
export interface Fix extends Spot { /** The column after its last sign, in the same line. */ end: number; text: string }
export interface Trouble { line: number; text: string }

const isIn = (root: string, file: string): boolean => { const r = path.relative(root, file); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r) }
/** The one that belongs to this folder of the project. Never one from outside of it, also not by a link. */
export function typescriptFor(root: string, folder: string): TypeScript | null {
  for (let at = folder; ; at = path.dirname(at)) {
    const pack = path.join(at, 'node_modules', 'typescript', 'package.json')
    if (existsSync(pack)) return found(root, at, pack)
    if (at === root || path.dirname(at) === at || !isIn(root, at)) return null
  }
}
function found(root: string, from: string, pack: string): TypeScript | null {
  try {
    const real = realpathSync.native(pack), major = Number.parseInt(String((JSON.parse(readFileSync(real, 'utf8')) as { version?: unknown }).version), 10)
    let program: string
    if (major >= 7) program = path.join(path.dirname(createRequire(real).resolve(`@typescript/typescript-${process.platform}-${process.arch}/package.json`)), 'lib', process.platform === 'win32' ? 'tsc.exe' : 'tsc')
    else program = path.join(path.dirname(real), 'lib', 'tsserver.js')
    program = realpathSync.native(program)
    return isIn(realpathSync.native(root), program) ? { from, kind: major >= 7 ? 'new' : 'old', program } : null
  } catch { return null }
}

/** Messages with their length in front, as both kinds send them. */
export class Frames {
  #left = Buffer.alloc(0)
  take(data: Buffer): unknown[] {
    this.#left = Buffer.concat([this.#left, data])
    const out: unknown[] = []
    for (;;) {
      const end = this.#left.indexOf('\r\n\r\n')
      if (end < 0) return out
      const size = Number(/content-length: *(\d+)/i.exec(this.#left.toString('latin1', 0, end))?.[1])
      if (!Number.isInteger(size) || size > 200e6) throw new Error('This answer can\'t be read.')
      if (this.#left.length < end + 4 + size) return out
      const body = this.#left.toString('utf8', end + 4, end + 4 + size)
      this.#left = this.#left.subarray(end + 4 + size)
      out.push(JSON.parse(body))
    }
  }
}

const DEAD = 'The TypeScript of this project gave no answer. Use search_files instead.'
type Got = Record<string, unknown>
/** The process, and which answer belongs to which question. */
class Wire {
  #child: ChildProcess
  #frames = new Frames()
  #waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>()
  #n = 0
  #over: Error | null = null
  #lsp: boolean
  constructor({ kind, program }: TypeScript, root: string) {
    this.#lsp = kind === 'new'
    const { SystemRoot, TEMP } = process.env, env: NodeJS.ProcessEnv = { ...(SystemRoot ? { SystemRoot } : {}), ...(TEMP ? { TEMP, TMP: TEMP } : {}), npm_config_offline: 'true' }
    // It finds no npm without a PATH, so it can't fetch types. The older kind runs in a node that may only read.
    this.#child = this.#lsp ? spawn(program, ['--lsp', '--stdio'], { cwd: root, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
      : spawn(process.execPath, ['--max-old-space-size=2048', '--permission', '--allow-fs-read=*', program, '--disableAutomaticTypingAcquisition', '--suppressDiagnosticEvents', '--noGetErrOnBackgroundUpdate', '--locale', 'en'], { cwd: root, env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    this.#child.stdout!.on('data', (d: Buffer) => { try { for (const m of this.#frames.take(d)) this.#heard(m as Got) } catch { this.end() } })
    this.#child.stdin!.on('error', () => this.end()); this.#child.once('error', () => this.end()); this.#child.once('exit', () => this.end())
  }
  #heard(m: Got): void {
    if (this.#lsp && typeof m['method'] === 'string') {
      // It may ask for settings. There are none, and nothing else is granted.
      if (m['id'] !== undefined) this.#send({ jsonrpc: '2.0', id: m['id'], result: m['method'] === 'workspace/configuration' ? ((m['params'] as { items?: unknown[] })?.items ?? []).map(() => null) : null })
      return
    }
    if (!this.#lsp && m['type'] !== 'response') return
    const id = Number(this.#lsp ? m['id'] : m['request_seq']), w = this.#waiting.get(id)
    if (!w) return
    this.#waiting.delete(id)
    if (this.#lsp ? m['error'] : m['success'] === false) w.no(new Error(String(this.#lsp ? (m['error'] as Got)['message'] : m['message'] ?? DEAD).slice(0, 300)))
    else w.ok(this.#lsp ? m['result'] : m['body'])
  }
  #send(m: Got): void { const text = JSON.stringify(m); this.#child.stdin!.write(this.#lsp ? `Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}` : `${text}\n`) }
  tell(name: string, args: unknown): void { if (!this.#over) this.#send(this.#lsp ? { jsonrpc: '2.0', method: name, params: args } : { seq: ++this.#n, type: 'request', command: name, arguments: args }) }
  ask(name: string, args: unknown): Promise<unknown> {
    if (this.#over) return Promise.reject(this.#over)
    const id = ++this.#n
    return new Promise((ok, no) => { this.#waiting.set(id, { ok, no }); this.#send(this.#lsp ? { jsonrpc: '2.0', id, method: name, params: args } : { seq: id, type: 'request', command: name, arguments: args }) })
  }
  end(why = DEAD): void {
    if (this.#over) return
    this.#over = new Error(why)
    this.#child.kill('SIGKILL')
    for (const w of this.#waiting.values()) w.no(this.#over)
    this.#waiting.clear()
  }
}

const KINDS: Record<number, string> = { 2: 'module', 3: 'namespace', 5: 'class', 6: 'method', 7: 'property', 8: 'field', 9: 'constructor', 10: 'enum', 11: 'interface', 12: 'function', 13: 'variable', 14: 'const', 22: 'enum member', 26: 'type' }
/** What is asked, whichever kind is there. */
export interface Knows { open(file: string): void; definition(at: Spot): Promise<Spot[]>; uses(at: Spot): Promise<Spot[]>; /** What has to be written where, so that the same thing has another name. */ rename(at: Spot, to: string): Promise<Fix[]>; names(file: string): Promise<Named[]>; faults(file: string): Promise<Trouble[]> }
function older(w: Wire): Knows {
  const at = ({ file, line, col }: Spot): Got => ({ file, line, offset: col }), spot = (v: unknown): Spot => { const x = v as { file: string; start: { line: number; offset: number } }; return { file: path.normalize(x.file), line: x.start.line, col: x.start.offset } }
  return {
    open: (file) => w.tell('open', { file }),
    definition: async (s) => ((await w.ask('definition', at(s))) as unknown[] ?? []).map(spot),
    uses: async (s) => (((await w.ask('references', at(s))) as { refs?: unknown[] })?.refs ?? []).map(spot),
    rename: async (s, to) => {
      // A short `{ name }` becomes `{ name: other }`, so that the field itself keeps its name.
      w.tell('configure', { preferences: { providePrefixAndSuffixTextForRename: true } })
      interface Place { start: { line: number; offset: number }; end: { line: number; offset: number }; prefixText?: string; suffixText?: string }
      const got = (await w.ask('rename', { ...at(s), findInComments: false, findInStrings: false })) as { info?: { canRename?: boolean; localizedErrorMessage?: string }; locs?: { file: string; locs: Place[] }[] } | undefined
      if (!got?.info?.canRename) throw new Error(got?.info?.localizedErrorMessage?.slice(0, 300) || 'This can\'t be renamed.')
      return (got.locs ?? []).flatMap((f) => f.locs.map((l) => { if (l.start.line !== l.end.line) throw new Error('This can\'t be renamed.'); return { file: path.normalize(f.file), line: l.start.line, col: l.start.offset, end: l.end.offset, text: `${l.prefixText ?? ''}${to}${l.suffixText ?? ''}` } }))
    },
    names: async (file) => {
      interface Tree { text: string; kind: string; spans: { start: { line: number } }[]; childItems?: Tree[] }
      const out: Named[] = [], go = (t: Tree, depth: number): void => { for (const c of t.childItems ?? []) { if (c.kind === 'alias') continue; out.push({ name: c.text, kind: c.kind, line: c.spans[0]?.start.line ?? 1, depth }); if (depth < 1) go(c, depth + 1) } }
      const tree = (await w.ask('navtree', { file })) as Tree | undefined
      if (tree) go(tree, 0)
      return out
    },
    faults: async (file) => {
      const all = [...((await w.ask('syntacticDiagnosticsSync', { file })) as unknown[] ?? []), ...((await w.ask('semanticDiagnosticsSync', { file })) as unknown[] ?? [])] as { start?: { line: number }; text: string; code?: number; category: string }[]
      return all.filter((d) => d.category === 'error').map((d) => ({ line: d.start?.line ?? 1, text: `TS${d.code ?? ''}: ${d.text}` }))
    },
  }
}
async function newer(w: Wire, root: string): Promise<Knows> {
  const uri = (file: string): string => pathToFileURL(file).href, doc = (file: string): Got => ({ textDocument: { uri: uri(file) } }), at = (s: Spot): Got => ({ ...doc(s.file), position: { line: s.line - 1, character: s.col - 1 } })
  interface Range { start: { line: number; character: number }; end: { line: number; character: number } }
  /** What comes with TypeScript itself has no file of its own. */
  const spots = (v: unknown): Spot[] => (Array.isArray(v) ? v : v ? [v] : []).flatMap((x: { uri?: string; range?: Range; targetUri?: string; targetSelectionRange?: Range }) => { const r = x.range ?? x.targetSelectionRange, u = x.uri ?? x.targetUri; return r && u?.startsWith('file:') ? [{ file: fileURLToPath(u), line: r.start.line + 1, col: r.start.character + 1 }] : [] })
  await w.ask('initialize', { processId: process.pid, rootUri: uri(root), workspaceFolders: [{ uri: uri(root), name: 'project' }], capabilities: { textDocument: { documentSymbol: { hierarchicalDocumentSymbolSupport: true }, diagnostic: { dynamicRegistration: false }, definition: {}, references: {} }, workspace: { configuration: true } } })
  w.tell('initialized', {})
  return {
    open: (file) => w.tell('textDocument/didOpen', { textDocument: { uri: uri(file), languageId: /\.[cm]?ts$/i.test(file) ? 'typescript' : /\.tsx$/i.test(file) ? 'typescriptreact' : /\.jsx$/i.test(file) ? 'javascriptreact' : 'javascript', version: 1, text: readFileSync(file, 'utf8').replace(/^\ufeff/, '') } }),
    definition: async (s) => spots(await w.ask('textDocument/definition', at(s))),
    uses: async (s) => spots(await w.ask('textDocument/references', { ...at(s), context: { includeDeclaration: true } })),
    rename: async (s, to) => {
      interface Edit { range: Range; newText: string }
      const got = (await w.ask('textDocument/rename', { ...at(s), newName: to })) as { changes?: Record<string, Edit[]>; documentChanges?: { textDocument?: { uri: string }; edits?: Edit[] }[] } | null
      const files = got?.documentChanges ? got.documentChanges.map((d) => { if (!d.textDocument || !d.edits) throw new Error('This would also move a file.'); return [d.textDocument.uri, d.edits] as const }) : Object.entries(got?.changes ?? {})
      if (!files.length) throw new Error('This can\'t be renamed.')
      return files.flatMap(([u, edits]) => edits.map((e) => { if (e.range.start.line !== e.range.end.line || !u.startsWith('file:')) throw new Error('This can\'t be renamed.'); return { file: fileURLToPath(u), line: e.range.start.line + 1, col: e.range.start.character + 1, end: e.range.end.character + 1, text: e.newText } }))
    },
    names: async (file) => {
      interface Sign { name: string; kind: number; selectionRange?: Range; location?: { range: Range }; children?: Sign[] }
      const out: Named[] = [], go = (all: Sign[], depth: number): void => { for (const c of all) { out.push({ name: c.name, kind: KINDS[c.kind] ?? '', line: ((c.selectionRange ?? c.location?.range)?.start.line ?? 0) + 1, depth }); if (depth < 1) go(c.children ?? [], depth + 1) } }
      go((await w.ask('textDocument/documentSymbol', doc(file))) as Sign[] ?? [], 0)
      return out
    },
    faults: async (file) => (((await w.ask('textDocument/diagnostic', doc(file))) as { items?: { range: Range; severity?: number; code?: unknown; message: string }[] })?.items ?? []).filter((d) => (d.severity ?? 1) === 1).map((d) => ({ line: d.range.start.line + 1, text: `TS${String(d.code ?? '')}: ${d.message}` })),
  }
}
/** Starts it for one question and ends it again, so it always sees the files as they are, and nothing stays in memory. */
export async function asking<T>(ts: TypeScript, root: string, seconds: number, signal: AbortSignal, question: (k: Knows) => Promise<T>): Promise<T> {
  if (signal.aborted) throw new Error('Stopped.')
  const w = new Wire(ts, root), stop = (): void => w.end('Stopped.')
  signal.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(() => w.end(`The TypeScript of this project took longer than ${seconds} seconds. Use search_files instead.`), seconds * 1_000)
  try { return await question(ts.kind === 'new' ? await newer(w, root) : older(w)) } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); w.end() }
}
