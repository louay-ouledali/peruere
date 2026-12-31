// Reads the code of the window and writes words/en.json: every text a person reads, with where it stands.
// It also writes words/said.json: what the core says, which the window looks up when it shows it.
// `node words/collect.mjs` writes both and lists what it was not sure of with `--unsure`. `--check de` compares a language. Nothing of the app runs.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { find } from './find.ts'
import { check } from './check.ts'
import { ALSO, kotlin, resources, sayings } from './said.ts'

const here = fileURLToPath(new URL('.', import.meta.url)), root = join(here, '../src/renderer/src'), phone = join(here, '../../android/web/src')
const files = (dir, kind = /\.tsx?$/) => readdirSync(dir).sort().flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p, kind) : kind.test(f) && !f.endsWith('.d.ts') ? [p] : [] })

/** Places where a sentence is put together from pieces, so it can't be translated piece by piece: a short word or an ending picked by a condition. */
function writePieces() {
  const out = []
  for (const path of files(root)) {
    const at = relative(root, path).replaceAll('\\', '/')
    readFileSync(path, 'utf8').split('\n').forEach((line, i) => { if (/\? '(s|es|it|them|was|were|is|are|run|runs|thing|things|point|points|row|rows|page|pages|model|models|this|your|both|you|gone|turn|at|and)?' : '[a-z ]*'/.test(line)) out.push(`- ${at}:${i + 1}`) })
  }
  writeFileSync(join(here, 'pieces.md'), `# Sentences put together from pieces\n\nThey stay English until the code makes one whole sentence of each.\n\n${out.join('\n')}\n`)
}

/** Of the window, and of the phone's pages, which stand under `phone/`. */
export function collect(from = root, more = from === root ? phone : null) {
  const texts = new Map(), unsure = []
  for (const path of [...files(from), ...(more ? files(more) : [])]) {
    const at = more && path.startsWith(more) ? `phone/${relative(more, path).replaceAll('\\', '/')}` : relative(from, path).replaceAll('\\', '/'), code = readFileSync(path, 'utf8')
    if (at === 'lib/lang.ts') continue
    const all = find(code, path), line = (i) => `${at}:${code.slice(0, i).split('\n').length}`
    for (const f of all.found) { if (!texts.has(f.key)) texts.set(f.key, []); texts.get(f.key).push(line(f.start)) }
    for (const u of all.unsure) unsure.push(`${line(u.start)}  ${JSON.stringify(u.text)}`)
  }
  return { texts, unsure }
}

/** Of the core, of what it shares with the window, of the program around the window and of the phone app. The menus are in src/main/words.ts. */
export function collectSaid(packages = join(here, '../..')) {
  const texts = new Map(ALSO.map((t) => [t, ['words/said.ts']]))
  for (const path of [...files(join(packages, 'core/src')), ...files(join(packages, 'shared/src')), ...files(join(packages, 'desktop/src/main')), ...files(join(packages, 'android/app/src/main'), /\.kt$|^strings\.xml$/)]) {
    const code = readFileSync(path, 'utf8'), at = relative(packages, path).replaceAll('\\', '/')
    for (const s of path.endsWith('.kt') ? kotlin(code) : path.endsWith('.xml') ? resources(code) : sayings(code, path)) { if (!texts.has(s.key)) texts.set(s.key, []); texts.get(s.key).push(`${at}:${code.slice(0, s.start).split('\n').length}`) }
  }
  return texts
}
/** In the order of the files, so the texts of one page stand together. */
const inOrder = (texts) => `{\n${[...texts].sort((a, b) => a[1][0].localeCompare(b[1][0], 'en', { numeric: true })).map(([text, at]) => `  ${JSON.stringify(text)}: ${JSON.stringify(at)}`).join(',\n')}\n}\n`

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { texts, unsure } = collect(), language = process.argv[process.argv.indexOf('--check') + 1]
  if (process.argv.includes('--check')) {
    for (const [name, all] of [[`${language}.json`, texts], [`said.${language}.json`, collectSaid()]]) {
    const { missing, left, wrong } = check([...all.keys()], existsSync(join(here, name)) ? JSON.parse(readFileSync(join(here, name), 'utf8')) : {})
    console.log(name)
    for (const [what, all] of [['missing', missing], ['left over', left], ['with other places', wrong]]) console.log(`${all.length} ${what}${all.length && (what !== 'missing' || process.argv.includes('--all')) ? `:\n  ${all.join('\n  ')}` : ''}`)
    }
  } else {
    const core = collectSaid()
    writeFileSync(join(here, 'en.json'), inOrder(texts))
    writeFileSync(join(here, 'said.json'), inOrder(core))
    console.log(`${texts.size} texts, ${unsure.length} places not sure. The core says ${core.size}.`)
    if (process.argv.includes('--unsure')) console.log(unsure.join('\n'))
    if (process.argv.includes('--pieces')) writePieces()
  }
}
