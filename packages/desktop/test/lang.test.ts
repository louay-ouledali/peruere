import { afterEach, describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseAst } from 'vite'
import { parts, put, said, speak, t } from '../src/renderer/src/lib/lang.ts'
import { beginsText, momentText, sameDayText, soonText, spanText, whenText } from '../src/renderer/src/lib/times.ts'
import { check } from '../words/check.ts'
import { find, shownText } from '../words/find.ts'
import { ownIn } from '../../android/web/words.ts'
import { kotlin, resources, sayings } from '../words/said.ts'

/** The code as the plugin would leave it. */
const after = (code: string, file = 'screens/A.tsx'): string => find(code, file).edits.reduceRight((s, e) => s.slice(0, e.start) + e.put + s.slice(e.end), code)
const keys = (code: string, file = 'screens/A.tsx'): string[] => find(code, file).found.map((f) => f.key)

describe('what counts', () => {
  it.each<[string, string, string]>([
    ['text between tags', 'const a = <p>Hello <b>you</b></p>', 'const a = <p>{_p("Hello {0}", <b>{_t("you")}</b>)}</p>'],
    ['a sentence with a link and a value in it', 'const a = <p>Open <a href={x}>the page</a> and type in <b>{code}</b>. Then wait.</p>', 'const a = <p>{_p("Open {0} and type in {1}. Then wait.", <a href={x}>{_t("the page")}</a>, <b>{code}</b>)}</p>'],
    ['what stands before and after a sentence', 'const a = <p>{icon} Saved here.{more && <b>More</b>}</p>', 'const a = <p>{icon}{" " + _t("Saved here.")}{more && <b>{_t("More")}</b>}</p>'],
    ['a part of the app beside words', 'const a = <p><Icon name="x" /> Open {name}</p>', 'const a = <p><Icon name="x" />{" "}{_p("Open {0}", name)}</p>'],
    ['one or many', "const a = <i title={`${n.length} ${n.length === 1 ? 'file' : 'files'} kept`} />", 'const a = <i title={_t("{0} {0|file|files} kept", n.length)} />'],
    ['only an ending', "const a = <p>{n} file{n === 1 ? '' : 's'} kept</p>", 'const a = <p>{_p("{0} {0|file|files} kept", n)}</p>'],
    ['many before one, with the number inside', "const a = <i title={`${n > 1 ? `${n} files are` : 'One file is'} left`} />", 'const a = <i title={_t("{0|One file is|{0} files are} left", n)} />'],
    ['words only, where no part of the page may stand', 'const a = <option value={v}>Up to {v} pages</option>', 'const a = <option value={v}>{_t("Up to {0} pages", v)}</option>'],
    ['a seen attribute', 'const a = <input placeholder="Search all chats" />', 'const a = <input placeholder={_t("Search all chats")} />'],
    ['a seen field', "const a = { label: 'Install', tip: 'Gets it' }", 'const a = { label: _t("Install"), tip: _t("Gets it") }'],
    ['a template', 'const a = <i title={`Version ${v}.`} />', 'const a = <i title={_t("Version {0}.", v)} />'],
    ['both sides of a condition', "const a = <p>{x ? 'Yes please' : y ?? 'No thanks'}</p>", 'const a = <p>{x ? _t("Yes please") : y ?? _t("No thanks")}</p>'],
    ['a notice', "notify('Saved.')", 'notify(_t("Saved."))'],
    ['words inside a value of a template', "const a = <i title={`State: ${on ? 'Turned on' : 'Turned off'}`} />", 'const a = <i title={_t("State: {0}", on ? _t("Turned on") : _t("Turned off"))} />'],
  ])('%s', (_, code, expected) => { expect(after(code)).toBe(expected) })
  it.each<[string, string]>([
    ['imports', "import a from './Some Thing.ts'"], ['types', "type A = 'Some words' | 'Other words'"], ['object keys', "const a = { 'Some key': 1 }"],
    ['comparisons', "if (x === 'Some words') go()"], ['a case', "switch (x) { case 'Some words': break }"], ['class names', 'const a = <p className="Big one" />'], ['ids', 'const a = <p id="Main part" />'],
    ['requests', "client.call('chat.send', { text: 'Make this shorter' })"], ['what is kept in the window', "localStorage.setItem('Last seen', 'Some words')"],
    ['regular expressions', 'const a = /Some words/'], ['lower case ids in seen places', "const a = { what: 'window' }"],
  ])('never %s', (_, code) => { expect(keys(code)).toEqual([]) })
  it('takes a field of a lib file only when it is a sentence', () => {
    expect(keys("export const a = { text: 'Please fix this', kind: 'files' }", 'x/lib/a.ts')).toEqual(['Please fix this'])
  })
  it('takes a sentence that is handed around before it is shown', () => {
    expect(keys("export const say = (n: number) => (n ? 'Nothing there yet' : `Saved ${n} times`)", 'x/lib/a.ts')).toEqual(['Nothing there yet', 'Saved {0} times'])
    expect(keys("const tabs = [{ id: 'files', name: 'Your files' }]")).toEqual(['Your files'])
  })
  it('takes what a part of the app is handed, whatever it is called, but not so a tag of the browser', () => {
    expect(keys('const a = <Sure yes="Remove for good" />')).toEqual(['Remove for good']); expect(keys('const a = <input form="Main one" />')).toEqual([])
  })
  it('leaves what the file compares with, what is kept, a key of the keyboard and a whole file', () => {
    expect(keys("const a = 'Waits here'; if (b === 'Waits here') go()")).toEqual([]); expect(keys("const day = 'Today'")).toEqual(['Today']); expect(keys("const day = 'Today'", 'x/lib/days.ts')).toEqual([]); expect(keys("const at = ['Files', 'text/plain']", 'x/lib/shelf.ts')).toEqual([])
    expect(keys("const RANK = { 'Needs you': 0 }, a = 'Needs you'")).toEqual([]); expect(keys("const k = 'Enter'")).toEqual([])
    // There a sign can stand in front, and the pieces put behind a sentence count too. The tables of options don't.
    expect(keys("const a = '!Deletes something', b = ', and replaces it', c = '-n -E -H', d = 'for while until'", 'x/lib/told.ts')).toEqual(['!Deletes something', ', and replaces it'])
    expect(keys("const b = ', and replaces it'", 'x/lib/a.ts')).toEqual([])
  })
  it('takes small words only where nothing but words can stand', () => {
    expect(keys("const a = <p>The last command {ok ? 'worked' : 'failed'}: <b>{x}</b></p>")).toEqual(['The last command {0}: {1}', 'worked', 'failed'])
    expect(keys("const a = { note: on ? 'waits' : undefined, what: 'window' }")).toEqual(['waits'])
    expect(keys("const say = (n: number) => `${n} minutes`", 'x/lib/a.ts')).toEqual(['{0} minutes'])
    for (const code of ['const a = `2px solid ${c}`', 'const a = `${c} 0.45s ease`', 'const a = `auto ${n}px`', 'const a = `service ${id}`']) expect(keys(code), code).toEqual([])
  })
  it('trims as React does', () => { expect(shownText('\n    Hello\n    there ')).toBe('Hello there '); expect(shownText(' a ')).toBe(' a ') })
})

describe('looking up', () => {
  it('gives English itself, with values and numbers', () => {
    expect(t('Install')).toBe('Install'); expect(t('Version {0}.', 3)).toBe('Version 3.')
    expect(put('{0} {0|file|files}', [1])).toBe('1 file'); expect(put('{0} {0|file|files}', [3])).toBe('3 files')
    expect(t('Type {0} here')).toBe('Type {0} here')
    expect(put('{0|One file is|{0} files are} left', [1])).toBe('One file is left'); expect(put('{0|One file is|{0} files are} left', [3])).toBe('3 files are left')
  })
  it('puts parts of the page into a sentence', () => {
    expect(renderToStaticMarkup(createElement('p', null, parts('Open {0} and type in {1}.', createElement('a', null, 'it'), 'ab12')))).toBe('<p>Open <a>it</a> and type in ab12.</p>')
    expect(renderToStaticMarkup(createElement('p', null, parts('{0} {0|file|files}{1}', 2, false)))).toBe('<p>2 files</p>')
  })
  it('tells what a language lacks, has too much, or has wrong', () => {
    expect(check(['A {0}', 'B'], { 'A {0}': 'Ein', Old: 'Alt' })).toEqual({ missing: ['B'], left: ['Old'], wrong: ['A {0}'] })
    expect(check(['{0} {0|file|files}'], { '{0} {0|file|files}': '{0} {0|Datei|Dateien}' })).toEqual({ missing: [], left: [], wrong: [] })
    expect(check(['!Deletes {0}', '~Shows {0}', '~Waits'], { '!Deletes {0}': 'Löscht {0}', '~Shows {0}': '!Zeigt {0}', '~Waits': '~Wartet' }).wrong).toEqual(['!Deletes {0}', '~Shows {0}'])
    expect(check(['A {0}'], { 'A {0}': 'Ein {0|b}' }).wrong).toEqual(['A {0}'])
    // Only a model reads it, so it stays English.
    expect(check(['A {0}'], { 'A {0}': '' })).toEqual({ missing: [], left: [], wrong: [] })
  })
})

it('leaves every file of the window as code that can be read', () => {
  const root = fileURLToPath(new URL('../src/renderer/src/', import.meta.url))
  for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(name) || name.endsWith('.d.ts')) continue
    const code = readFileSync(root + name, 'utf8')
    expect(() => parseAst(after(code, root + name), { lang: name.endsWith('.tsx') ? 'tsx' : 'ts' }, name), name).not.toThrow()
  }
})

describe('what the core says', () => {
  afterEach(() => speak('en'))
  it('is looked up where it is shown, also inside a sentence', () => {
    expect(after('const a = <p className={s.problem ? "failed" : ""}>{s.problem}</p>')).toContain('>{_s(s.problem)}</p>')
    expect(after('const a = <Row title={x.name} text={r?.why ?? "Nothing yet"} />')).toContain('text={_s(r?.why) ?? _t("Nothing yet")}')
    expect(after('const a = <p>It ended with {x.error} today.</p>')).toContain('{_p("It ended with {0} today.", _s(x.error))}')
    expect(after('const a = <p>It ended with {all[0]!.error} today.</p>')).toContain('{_p("It ended with {0} today.", _s(all[0]!.error))}')
    // What a person or a model wrote is left alone.
    expect(after('const a = <p>{m.text}</p>')).toBe('const a = <p>{m.text}</p>')
    expect(after('const a = <input value={x.title} />')).toBe('const a = <input value={x.title} />')
  })
  it('gives numbers and dates the language of the window, and leaves one that is meant', () => {
    expect(after('const a = n.toLocaleString()')).toBe('const a = n.toLocaleString(_l())')
    expect(after("const a = d.toLocaleDateString([], { day: 'numeric' }), b = n.toLocaleString('en')")).toBe("const a = d.toLocaleDateString(_l([]), { day: 'numeric' }), b = n.toLocaleString(_l('en'))")
    expect(after("const a = d.toLocaleDateString('sv')")).toBe("const a = d.toLocaleDateString('sv')")
  })
  it('is collected whole, once for each way it can come out', () => {
    const of = (code: string, file = 'core/src/a/a.ts'): string[] => sayings(code, file).map((s) => s.key)
    expect(of("throw new Refused(`The file ${name} is ${big ? 'too long' : 'empty'}.`)")).toEqual(['The file {0} is too long.', 'The file {0} is empty.'])
    expect(of("const a = { problem: on ? 'It is off.' : `Port ${port} is taken.`, id: 'Not this one' }")).toEqual(['It is off.', 'Port {0} is taken.'])
    expect(of("throw new Error('This is not here. Tell the user.')")).toEqual([])
    expect(of('throw new Error(`${a}: ${b}`)')).toEqual([])
    expect(of("throw new Error('Nothing here.')", 'core/src/app/tools.ts')).toEqual([])
    expect(kotlin('val a = "Remove a phone"; val b = "Content-Type"; error("This phone can’t do it. ${e.message.orEmpty()}")').map((s) => s.key)).toEqual(['Remove a phone', 'This phone can’t do it. {0}'])
  })
  it('takes what the phone says itself, and gives the phone only that', () => {
    expect(resources('<resources><string name="a">You’re here &amp; there</string>\n<string name="b">It\\\'s off</string></resources>').map((s) => s.key)).toEqual(['You’re here & there', "It's off"])
    expect(ownIn({ 'Delete a chat for good': 'Einen Chat endgültig löschen', Locked: 'Gesperrt', 'Allow: {0}': 'Erlauben: {0}', 'Remove a phone': '', 'Only the computer says this.': 'x' })).toEqual({ 'Delete a chat for good': 'Einen Chat endgültig löschen', Locked: 'Gesperrt', 'Allow: {0}': 'Erlauben: {0}' })
  })
  it('is found by its words, with what stands in its places', () => {
    speak('de', { 'There is no such file.': 'Diese Datei gibt es nicht.', 'It could not begin: {0}': 'Start nicht möglich: {0}', '{0} is always there.': '{0} ist immer da.', '{0} of {1} are gone.': 'Von {1} fehlen {0}.', 'Try again later.': 'Versuch es später noch einmal.', 'Nobody did this yet.': '' })
    expect(said('There is no such file.')).toBe('Diese Datei gibt es nicht.')
    expect(said('3 of 9 are gone.')).toBe('Von 9 fehlen 3.')
    expect(said('It could not begin: There is no such file.')).toBe('Start nicht möglich: Diese Datei gibt es nicht.')
    expect(said('It could not begin: spawn ENOENT (x86)')).toBe('Start nicht möglich: spawn ENOENT (x86)')
    expect(said('There is no such file. Try again later.')).toBe('Diese Datei gibt es nicht. Versuch es später noch einmal.')
    // Half a translation is worse than none.
    expect(said('There is no such file. Something new.')).toBe('There is no such file. Something new.')
    expect(said('Nobody did this yet.')).toBe('Nobody did this yet.')
    expect(said(undefined)).toBe(undefined); expect(said(7)).toBe(7)
    speak('en'); expect(said('There is no such file.')).toBe('There is no such file.')
  })
})

describe('times in words', () => {
  afterEach(() => speak('en'))
  // A Monday.
  const now = new Date(2026, 11, 28, 9, 30), at = (day: number, hour: number): Date => new Date(2026, 11, day, hour, 0), start = '2026-01-05'
  it('says them in German', () => {
    speak('de')
    expect([momentText(at(28, 14), now), momentText(at(29, 8), now), momentText(at(27, 8), now), momentText(at(31, 8), now)]).toEqual(['heute um 14:00', 'morgen um 08:00', 'gestern um 08:00', 'Donnerstag, 31. Dezember um 08:00'])
    expect([sameDayText(at(29, 8), now), soonText(at(28, 14), now), soonText(at(29, 8), now)]).toEqual(['morgen', '14:00', 'morgen um 08:00'])
    expect(whenText({ kind: 'weeks', every: 1, start, times: ['08:00'], weekdays: [1, 2, 3, 4, 5] }, now)).toBe('Von Montag bis Freitag um 08:00')
    expect(whenText({ kind: 'weeks', every: 2, start, times: ['12:00', '08:00'], weekdays: [3, 1] }, now)).toBe('Alle 2 Wochen am Montag und Mittwoch um 08:00 und 12:00')
    expect(whenText({ kind: 'months', every: 1, start, times: ['08:00'], days: [-1, 1] }, now)).toBe('Jeden Monat am 1. und letzten Tag um 08:00')
    expect(whenText({ kind: 'minutes', every: 60, from: '08:00', to: '18:00' }, now)).toBe('Jede Stunde von 08:00 bis 18:00')
    expect(whenText({ kind: 'once', day: '2027-01-04', time: '08:00' }, now)).toBe('Einmal am Montag, 4. Januar 2027 um 08:00')
    expect([spanText(60), spanText(2_880), beginsText({ kind: 'back', after: 60 }), beginsText({ kind: 'event', before: 15 })]).toEqual(['1 Stunde', '2 Tage', 'Wenn du nach einer Stunde zurück bist', '15 Minuten vor einem Termin'])
    expect(beginsText({ kind: 'file', folder: 'C:\\a\\Rechnungen', like: ['pdf', 'docx'] })).toBe('Bei einer neuen PDF-Datei oder DOCX-Datei in Rechnungen')
  })
  it('says them in French', () => {
    speak('fr')
    expect([momentText(at(28, 14), now), momentText(at(31, 8), now)]).toEqual(['aujourd’hui à 14:00', 'jeudi 31 décembre à 08:00'])
    expect(whenText({ kind: 'weeks', every: 1, start, times: ['08:00'], weekdays: [1, 5] }, now)).toBe('Chaque lundi et vendredi à 08:00')
    expect(whenText({ kind: 'weeks', every: 2, start, times: ['08:00'], weekdays: [1, 5] }, now)).toBe('Toutes les 2 semaines, le lundi et le vendredi à 08:00')
    expect(whenText({ kind: 'months', every: 3, start, times: ['08:00'], days: [1, 15] }, now)).toBe('Tous les 3 mois, le 1er et le 15 à 08:00')
    expect([spanText(1_440), beginsText({ kind: 'event', before: 60 }), beginsText({ kind: 'start' })]).toEqual(['un jour', 'Une heure avant un rendez-vous', 'Au démarrage de l’application'])
  })
  it('says in English what the core says', () => {
    expect(momentText(at(29, 8), now)).toBe('tomorrow at 08:00'); expect(sameDayText(at(29, 8), now)).toBe('tomorrow'); expect(soonText(at(28, 14), now)).toBe('14:00')
    expect(whenText({ kind: 'days', every: 1, start, times: ['08:00'] }, now)).toBe('Every day at 08:00')
  })
})
