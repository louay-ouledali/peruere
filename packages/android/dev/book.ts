/**
 * The picture book: every walk of the window and of the phone, one after the other, and one page with all their pictures.
 *
 *   node packages/android/dev/book.ts                  build, walk, make the page (source/map/pictures/index.html)
 *   node packages/android/dev/book.ts --only memory    only walks whose name holds this word; the others keep their pictures
 *   node packages/android/dev/book.ts --page           only make the page again from the pictures that are there
 *
 * One process at a time. It stops before the next walk when a game or a model runs. Never start two.
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values: a } = parseArgs({ options: { only: { type: 'string' }, page: { type: 'boolean' }, out: { type: 'string' } } })
const root = join(import.meta.dirname, '../../..'), BOOK = a.out ?? join(root, '../source/map/pictures'), FULL = join(BOOK, 'full'), SMALL = join(BOOK, 'small')
const BUILD = join(tmpdir(), 'app-book-build')

/** In the order one comes to the places in the app. [the walk's word, what it is in plain words] */
const WINDOW: [string, string][] = [
  ['begin', 'The very first start'], ['every', 'Every page'], ['', 'Groups of cloud models'], ['types', 'Chat and work'], ['think', 'Thinking'], ['auto', 'On its own'], ['answers', 'Answers read aloud'], ['cards', 'What a search shows'],
  ['report', 'Looking back'], ['told', 'What was asked and told'], ['checked', 'Checked against what was asked'], ['remarks', 'Remarks on lines'], ['errors', 'When something goes wrong'], ['side', 'The side at the right'], ['menus', 'Menus'],
  ['hint', 'Hints'], ['finds', 'Finding'], ['glance', 'A glance'], ['words', 'Better words'], ['listen', 'A talk to listen to'], ['rehearse', 'Rehearsing a talk'], ['name', 'Called by its name'], ['bots', 'Bots'], ['crew', 'The bots together'],
  ['assistants', 'Assistants'], ['asked', 'Questions with choices'], ['steer', 'What the AI changed'], ['memory', 'What the AI keeps'], ['learn', 'What it learns'], ['store', 'Store of models'], ['gauge', 'Memory of the computer'],
  ['abilities', 'What it can use'], ['connectors', 'Connectors'], ['accounts', 'Accounts'], ['here', 'On this computer'], ['look', 'Look'], ['rings', 'Rings'], ['parts', 'Parts'], ['pages', 'Pages'], ['moments', 'Moments'],
  ['journey-new', 'One person, from the first start'], ['journey', 'A day of one person'], ['mail', 'A mail asks for something'], ['bug', 'A fault in a program'], ['report', 'A report from the web'], ['move-save', 'A new computer: saving'], ['move-bring', 'A new computer: bringing in'], ['elsewhere', 'A model elsewhere'], ['voice', 'Only by voice'], ['together', 'Two people on one project'], ['memfull', 'A large memory'], ['meeting', 'Around a meeting'], ['keys', 'With the keyboard alone'],
]
const PHONE: [string, string][] = [
  ['after', 'After a meeting and after work'], ['memfull', 'A large memory'],
  ['chats', 'Chats'], ['rest', 'Everything else'], ['duo', 'Two models in one chat'], ['types', 'Chat and work'], ['think', 'Thinking'], ['auto', 'On its own'], ['talk', 'Talking'], ['research', 'Research'], ['web', 'The web'], ['memory', 'What the AI keeps'],
  ['learn', 'What it learns'], ['groups', 'Groups of cloud models'], ['connect', 'Connecting'], ['improve', 'Better models'], ['day', 'A day with the phone'],
]
interface Walk { dir: string; where: 'Window' | 'Phone'; title: string; args: string[] }
const dev = (name: string): string => join(import.meta.dirname, name)
const WALKS: Walk[] = [
  ...WINDOW.map(([word, title]): Walk => ({ dir: `window-${word || 'groups'}`, where: 'Window', title, args: [dev('window.ts'), join(FULL, `window-${word || 'groups'}`), '1440x900', ...(word ? [word] : [])] })),
  ...PHONE.map(([word, title]): Walk => ({ dir: `phone-${word}`, where: 'Phone', title, args: [dev('look.ts'), join(FULL, `phone-${word}`), '360x800', word] })),
  { dir: 'phone-rare', where: 'Phone', title: 'Rare cases', args: [dev('narrow.ts'), join(FULL, 'phone-rare'), '320x640', 'empty,much,fails,rtl,large'] },
]

const busy = (): boolean => /llama-server|genshin/i.test(execFileSync('tasklist', { encoding: 'utf8' }))
let child: ReturnType<typeof spawn> | null = null
const stop = (): void => { if (child?.pid) try { execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' }) } catch { /* over already */ } }
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { stop(); process.exit(130) })
const run = (args: string[], env: Record<string, string>, minutes: number): Promise<string> => new Promise((done) => {
  let said = ''
  child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const out of [child.stdout!, child.stderr!]) out.on('data', (d) => { said = (said + d).slice(-4_000) })
  const clock = setTimeout(() => { said += '\nTook too long and was stopped.'; stop() }, minutes * 60_000)
  child.on('exit', (code) => { clearTimeout(clock); child = null; done(code ? said.trim().split('\n').slice(-3).join(' / ') || `ended with ${code}` : '') })
})

const failed: string[] = []
if (!a.page) {
  if (busy()) { console.error('Not now: a game or a model runs.'); process.exit(3) }
  console.log('building')
  const vite = join(root, 'node_modules/electron-vite/bin/electron-vite.js')
  execFileSync(process.execPath, [vite, 'build', '--outDir', BUILD], { cwd: join(root, 'packages/desktop'), env: { ...process.env, VITE_LOOK: '1' }, stdio: 'ignore' })
  execFileSync('npm run build -w packages/android', { cwd: root, shell: true, stdio: 'ignore' })
  for (const w of WALKS) {
    if (a.only && !w.dir.includes(a.only)) continue
    if (busy()) { console.log('A game or a model runs: stopped here.'); break }
    console.log(w.dir)
    rmSync(join(FULL, w.dir), { recursive: true, force: true })
    mkdirSync(join(FULL, w.dir), { recursive: true })
    const problem = await run(w.args, { LOOK_OUT: BUILD, KEYS_LIST: join(tmpdir(), 'app-book-keys.md'), RARE_LIST: join(tmpdir(), 'app-book-rare.md') }, 8)
    if (problem) { failed.push(`${w.where}, ${w.title}: ${problem}`); console.log(`  ${problem}`) }
  }
}

// Smaller copies, by Windows itself.
const shrink = `Add-Type -AssemblyName System.Drawing
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$q = New-Object System.Drawing.Imaging.EncoderParameters 1
$q.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 80L
Get-ChildItem -LiteralPath $env:BOOK_FULL -Recurse -Filter *.png | ForEach-Object {
  $to = Join-Path $env:BOOK_SMALL ($_.Directory.Name + '\\' + $_.BaseName + '.jpg')
  if ((Test-Path -LiteralPath $to) -and (Get-Item -LiteralPath $to).LastWriteTime -ge $_.LastWriteTime) { return }
  New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
  $i = [System.Drawing.Image]::FromFile($_.FullName)
  $w = [Math]::Min(900, $i.Width); $h = [int]($i.Height * $w / $i.Width)
  $b = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($i, 0, 0, $w, $h)
  $b.Save($to, $codec, $q); $g.Dispose(); $b.Dispose(); $i.Dispose()
}`
mkdirSync(SMALL, { recursive: true })
if (existsSync(FULL)) execFileSync('powershell', ['-NoProfile', '-Command', shrink], { env: { ...process.env, BOOK_FULL: FULL, BOOK_SMALL: SMALL }, stdio: 'inherit' })

const safe = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
let count = 0
const sections = WALKS.flatMap((w) => {
  const at = join(FULL, w.dir)
  if (!existsSync(at)) return []
  const names = readdirSync(at).filter((f) => f.endsWith('.png')).map((f) => ({ f, t: statSync(join(at, f)).mtimeMs })).sort((x, y) => x.t - y.t).map((x) => x.f.slice(0, -4))
  if (!names.length) return []
  count += names.length
  const figures = names.map((n) => {
    const words = n.replace(/[-_]+/g, ' ')
    return `<figure data-words="${safe(`${w.where} ${w.title} ${words}`.toLowerCase())}"><a href="full/${w.dir}/${encodeURIComponent(n)}.png" target="_blank"><img loading="lazy" src="small/${w.dir}/${encodeURIComponent(n)}.jpg" alt="${safe(words)}"></a><figcaption>${safe(words)}</figcaption></figure>`
  }).join('\n')
  return [`<section class="${w.where.toLowerCase()}"><h2>${w.where}: ${safe(w.title)}</h2><div>${figures}</div></section>`]
})
writeFileSync(join(BOOK, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Picture book</title>
<style>
:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;margin:0 auto;max-width:1500px;padding:0 20px 60px}
header{position:sticky;top:0;background:Canvas;padding:14px 0;z-index:1}input{font:inherit;padding:8px 12px;width:min(420px,100%)}
h2{font-size:17px;margin:34px 0 10px}section>div{display:grid;gap:18px;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));align-items:start}
.phone>div{grid-template-columns:repeat(auto-fill,minmax(180px,1fr))}figure{margin:0}img{width:100%;border:1px solid GrayText;border-radius:6px;display:block;min-height:120px}figcaption{opacity:.75;font-size:13px}
</style>
<header><input id="q" type="search" placeholder="Search a situation" autofocus> <span id="n">${count} pictures, ${new Date().toLocaleString('en-GB')}</span></header>
${failed.length ? `<details><summary>${failed.length} walks did not finish</summary><ul>${failed.map((f) => `<li>${safe(f)}</li>`).join('')}</ul></details>` : ''}
${sections.join('\n')}
<script>
const q=document.getElementById('q')
q.addEventListener('input',()=>{const w=q.value.toLowerCase().split(/\\s+/).filter(Boolean)
for(const s of document.querySelectorAll('section')){let any=false
for(const f of s.querySelectorAll('figure')){const hit=w.every(x=>f.dataset.words.includes(x));f.hidden=!hit;any||=hit}s.hidden=!any}})
</script>
`)
console.log(`${count} pictures in ${join(BOOK, 'index.html')}${failed.length ? `, ${failed.length} walks did not finish` : ''}`)
