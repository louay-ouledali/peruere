import { ourPage, pageName } from '@app/shared'
import { z } from 'zod'
import type { Verdict } from '../agent/command.ts'
import type { Doing, Judged, Tool } from '../agent/tool.ts'
import { Page, siteOf } from './browser/page.ts'
import { bytes } from '../util/text.ts'
import type { Desk } from './control.ts'
import { ProgramWindow } from './programs/windows-list.ts'
import { freeName, keepFile, namesFile } from './files.ts'
import { clicking, keyOf, longAddress, lookAt, newPlace, newPlaces, pressing, pressingKeys, saving, typing } from './risk.ts'
import { Trouble, type Spot, type Thing } from './types.ts'

type With = { desk: Desk; always: ReadonlySet<string>; app?: Doing['app'] }
type Control<S extends z.ZodType> = { about: string; input: S; judge(i: z.infer<S>, d: With): Promise<Judged>; before?(i: z.infer<S>, d: With): Promise<void>; run(i: z.infer<S>, d: Doing & With): Promise<string> }
const define = <S extends z.ZodType>(t: Control<S>): Tool => ({ ...t, wish: () => ({}), line: () => '' }) as unknown as Tool

const where = z.string().max(20).optional().describe('t1 or w1. Default: the last one')
const number = z.number().int().min(1).describe('The number in brackets')
const place = z.number().min(0).max(1_000)
const READ: Verdict = lookAt
const short = (s: string, n = 80): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const named = (t: Thing): string => (t.name ? `"${short(t.name)}"` : `the ${t.kind} without a name`)

/** Looking at something is free once the user agreed to the site or the program. */
function looking(s: Spot, d: With, line: string): Judged {
  const o = s.owner()
  if (o.closed) return { line, verdict: READ, no: `${o.name} is off limits. ${o.closed}` }
  return { line, verdict: d.desk.has(keyOf(o), d.always) ? READ : newPlace(o) }
}
/** Before anything is used, it has to be a place the model has looked at, and still the same one. */
function using(s: Spot, d: With): string | undefined {
  const o = s.owner()
  if (o.closed) return `${o.name} is off limits. ${o.closed}`
  if (!d.desk.has(keyOf(o), d.always) || !d.desk.looked(s)) return `${s.id} is on ${o.name} now, and you haven't looked at it there. Use look first.`
  return undefined
}
function thing(s: Spot, n: number): Thing {
  const t = s.thing(n)
  if (!t) throw new Trouble(`There is no number ${n} in ${s.id}. Look again: numbers go away when the page or window changes.`)
  return t
}
/** A program of the start menu, an address, or the way back. */
function address(what: string): string | null {
  const t = what.trim()
  if (/^https?:\/\//i.test(t)) return URL.canParse(t) ? new URL(t).href : null
  if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/.*)?$/i.test(t)) return `http://${t}`
  if (/^[\p{L}\d-]+(\.[\p{L}\d-]+)*\.[a-z]{2,24}(:\d+)?([/?#]\S*)?$/iu.test(t) && !/\.(exe|lnk|bat|cmd|com|msi|txt|pdf|docx?|xlsx?)$/i.test(t)) return URL.canParse(`https://${t}`) ? new URL(`https://${t}`).href : null
  return null
}
/** The file behind a number or an address. `shown`: the page has it already, so nobody new hears of the visit. */
async function wanted(i: { where?: string; number?: number; address?: string }, d: With): Promise<{ page: Page; url: string; shown: boolean; small: boolean } | { no: string }> {
  if (i.address !== undefined) {
    const url = address(i.address)
    if (!url) return { no: 'This is not a web address. Give the number of a link or picture, or an address that begins with http.' }
    await d.desk.control.browser.start()
    const page = d.desk.control.browser.pages().at(-1)
    return page ? { page, url, shown: false, small: false } : { no: 'Open a page first.' }
  }
  if (!i.number) return { no: 'Say what to save: the number of a link or picture, or an address.' }
  const s = await d.desk.spot(i.where)
  if (!(s instanceof Page)) return { no: 'Only files and pictures of web pages can be saved.' }
  const no = using(s, d)
  if (no) return { no }
  const t = thing(s, i.number)
  await s.sure(t)
  // A link to a file means that file. A link to another page means the picture on it.
  if (t.link && (namesFile(t.link) || !t.source)) return { page: s, url: t.link, shown: false, small: false }
  if (t.source) return { page: s, url: t.source, shown: true, small: !!t.link }
  return { no: `${named(t)} is neither a picture nor a link to a file. If a button starts the download, press it: you then get the address.` }
}
/** An address deep in a site that is open right now, which nobody has seen there. Models put names together to such addresses, and get pages that don't exist. */
function guessed(url: string, d: With): boolean {
  const u = new URL(url)
  return u.pathname !== '/' && !u.search && !d.desk.links.has(url) && d.desk.control.browser.pages().some((p) => URL.canParse(p.url) && new URL(p.url).host === u.host && p.url !== url)
}
/** What several tabs should show, each address once. */
async function tabs(i: { where?: string; numbers?: number[]; addresses?: string[] }, d: With): Promise<{ urls: string[] } | { no: string }> {
  const urls: string[] = []
  if (i.numbers?.length) {
    const s = await d.desk.spot(i.where), no = using(s, d)
    if (no) return { no }
    for (const n of i.numbers) { const t = thing(s, n); if (!t.link) return { no: `${named(t)} is not a link to another page.` }; urls.push(t.link) }
  }
  for (const a of i.addresses ?? []) { const u = address(a); if (!u) return { no: `"${short(a)}" is not a web address.` }; if (guessed(u, d)) return { no: `No page showed the address ${short(u, 200)}, and the user didn't write it, so it looks guessed. Look at the page with the links, and give their numbers.` }; urls.push(u) }
  const all = [...new Set(urls)]
  if (all.length > 10) return { no: 'That is more than 10 pages. Open them in two steps.' }
  return all.length ? { urls: all } : { no: 'Say which pages: numbers of links, or addresses.' }
}
const steps = async (s: Spot, note: string | void, d: With): Promise<string> => d.desk.after(s, note, d.always)
const size = (n: number): string => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e7 ? `${(n / 1e6).toFixed(1)} MB` : bytes(n))
const own = (w: ProgramWindow): string[] => (w.owner().closed ? [] : [keyOf(w.owner())])

export const CONTROL_TOOLS: Record<string, Tool> = {
  look: define({
    about: 'Lists your tabs and the windows of programs, or with where shows what is in one. What can be used has a number in brackets.',
    input: z.object({ where: z.string().max(20).optional().describe('t1 for a tab, w1 for a window'), part: z.number().int().min(1).optional().describe('Long pages come in parts'), find: z.string().max(200).optional().describe('Only lines with this text') }),
    judge: async (i, d) => {
      if (!i.where) return { line: 'Look which pages and windows are open', verdict: READ }
      const s = await d.desk.spot(i.where)
      return looking(s, d, i.find ? `Look for "${short(i.find)}" on ${s.owner().name}` : `Look at ${s.owner().name}`)
    },
    run: async (i, d) => (i.where ? d.desk.look(await d.desk.spot(i.where), { part: i.part, find: i.find }) : d.desk.overview(d.always)),
  }),
  open: define({
    about: 'Opens a web address in your own browser, a page of this app, or a program by its name. "back" goes back one page.',
    input: z.object({ what: z.string().min(1).max(4_000).describe('For example en.wikipedia.org, or store, or Calculator, or back'), where: z.string().max(20).optional().describe('In this tab. Default: a new one') }),
    judge: async (i, d) => {
      if (/^back$/i.test(i.what.trim())) { const s = await d.desk.spot(i.where); const no = s instanceof Page ? undefined : 'Only tabs can go back.'; return { line: `Go back on ${s.owner().name}`, verdict: READ, ...(no ? { no } : {}) } }
      // "The store" is ours. Three times in a row a model opened the one of Windows instead.
      const page = d.app && !i.where?.trim().startsWith('t') ? ourPage(i.what) : null
      if (page) return { line: `Open ${pageName(page)}`, verdict: READ }
      const url = address(i.what)
      if (url) {
        const o = siteOf(url), line = `Open ${short(url, 400)}`
        if (o.closed) return { line, verdict: READ, no: o.closed }
        return { line, verdict: longAddress(url, (u) => d.desk.links.has(u)) ?? (d.desk.has(keyOf(o), d.always) ? READ : newPlace(o)) }
      }
      const { windows } = d.desk.control
      if (!windows) return { line: `Start ${short(i.what)}`, verdict: READ, no: 'This is not a web address, and programs can\'t be used on this system.' }
      if (/[\\/]|:\/\//.test(i.what)) return { line: `Open ${short(i.what)}`, verdict: READ, no: 'Only web addresses that begin with http, and programs of the start menu can be opened. Files are opened from inside a program.' }
      const f = await windows.find(i.what)
      if ('like' in f) return { line: `Start ${short(i.what)}`, verdict: READ, no: f.like.length ? `There is no single program with this name. Close to it: ${f.like.join(', ')}.` : 'There is no such program in the start menu, and it is not a web address.' }
      if (f.closed) return { line: `Start ${f.app.name}`, verdict: READ, no: `${f.app.name} is off limits. ${f.closed}` }
      const key = `start:${f.app.name.toLowerCase()}`
      return { line: `Start ${f.app.name}`, verdict: { risk: d.desk.has(key, d.always) ? 'change' : 'risky', runs: true, why: `The AI would start ${f.app.name} and could then read what it shows.`, keys: [key] } }
    },
    run: async (i, d) => {
      const { browser, windows } = d.desk.control
      if (/^back$/i.test(i.what.trim())) { const s = await d.desk.spot(i.where) as Page; await s.back(); return steps(s, undefined, d) }
      const page = d.app && !i.where?.trim().startsWith('t') ? ourPage(i.what) : null
      if (page) return `${d.app!.show(page)} The user sees it now. Say so in a few words.`
      const url = address(i.what)
      if (url) {
        // Small models count on: they ask for t3 when there are two tabs, and mean a new one.
        const missing = !!i.where && /^t\d+$/i.test(i.where.trim()) && !browser.page(i.where.trim().toLowerCase())
        const tab = i.where && !missing ? await d.desk.spot(i.where) : undefined
        if (tab && !(tab instanceof Page)) throw new Trouble('An address can only be opened in a tab, not in a window of a program.')
        return steps(await browser.go(url, tab), missing ? `There is no ${i.where}, so this is a new tab.` : undefined, d)
      }
      const f = await windows!.find(i.what)
      if (!('app' in f) || f.closed) throw new Trouble('This program can\'t be started.')
      const w = await windows!.start(f.app, d.signal)
      if (!w) return `${f.app.name} was started, but no new window came. It may already have been open: use look to see all windows.`
      // The user has just agreed to this program, so its window needs no second question.
      d.desk.allow(own(w))
      return steps(w, undefined, d)
    },
  }),
  open_tabs: define({
    about: 'Opens up to 10 pages in new tabs. Give links by their numbers, or addresses you know for certain.',
    input: z.object({ where, numbers: z.array(z.number().int().min(1)).max(10).optional(), addresses: z.array(z.string().min(1).max(4_000)).max(10).optional().describe('Instead of numbers') }),
    judge: async (i, d) => {
      const t = await tabs(i, d)
      if ('no' in t) return { line: 'Open several tabs', verdict: READ, no: `${t.no} No tab was opened.` }
      const line = `Open ${t.urls.length} ${t.urls.length === 1 ? 'tab' : 'tabs'}: ${t.urls.map((u) => short(u, 300)).join(', ')}`
      const owners = t.urls.map((u) => siteOf(u)), closed = owners.find((o) => o.closed)
      if (closed) return { line, verdict: READ, no: `${closed.name} is off limits, so no tab was opened. ${closed.closed}` }
      const long = t.urls.map((u) => longAddress(u, (x) => d.desk.links.has(x))).find(Boolean)
      const fresh = [...new Map(owners.filter((o) => !d.desk.has(keyOf(o), d.always)).map((o) => [keyOf(o), o])).values()]
      return { line, verdict: long ?? (fresh.length ? newPlaces(fresh) : READ) }
    },
    run: async (i, d) => {
      const t = await tabs(i, d)
      if ('no' in t) throw new Trouble(t.no)
      const all = await d.desk.control.browser.many(t.urls)
      return `${all.map(({ page, url, error }) => `${page.id}  ${error ? `${short(url, 200)} didn't open: ${error}` : d.desk.named(page, d.always)}`).join('\n')}\nLook at a tab before you use something in it.`
    },
  }),
  close_tab: define({
    about: 'Closes one of your browser tabs.',
    input: z.object({ where: z.string().max(20).describe('For example t1') }),
    judge: async (i, d) => { const s = await d.desk.spot(i.where); return { line: `Close the tab of ${s.owner().name}`, verdict: { ...READ, risk: 'change' }, ...(s instanceof Page ? {} : { no: 'Only tabs of your own browser can be closed.' }) } },
    run: async (i, d) => { const s = await d.desk.spot(i.where) as Page; await d.desk.control.browser.shut(s); return `${s.id} is closed.` },
  }),
  download: define({
    about: 'Saves one picture or file from a web page to the user\'s folder, by its number or address.',
    input: z.object({ where, number: number.optional(), address: z.string().max(4_000).optional().describe('Instead of a number') }),
    judge: async (i, d) => {
      const f = await wanted(i, d)
      if ('no' in f) return { line: 'Save a file', verdict: READ, no: f.no }
      const inside = /^data:/i.test(f.url), o = inside ? f.page.owner() : siteOf(f.url), { folder } = d.desk
      if (o.closed) return { line: `Save a file from ${o.name}`, verdict: READ, no: `${o.name} is off limits. ${o.closed}` }
      const long = longAddress(inside ? 'http://x' : f.url, (u) => f.shown || d.desk.links.has(u))
      // Fetching is a visit. Where the user hasn't agreed to one, they are asked before, and the size is known only afterwards.
      if (long || (!f.shown && !d.desk.has(keyOf(o), d.always))) return { line: `Download ${short(f.url, 600)} into ${folder}`, verdict: long ? { ...long, why: `${long.why} ${saving().why}` } : saving(o) }
      const h = await d.desk.hold(f.page, f.url)
      if ('no' in h) return { line: `Save a file from ${o.name}`, verdict: READ, no: h.no }
      return { line: `Save "${freeName(folder, h.name)}" (${size(h.bytes)}${h.picture ? `, ${h.picture.width} × ${h.picture.height}` : ''}) from ${o.name} into ${folder}`, verdict: saving() }
    },
    run: async (i, d) => {
      const f = await wanted(i, d)
      if ('no' in f) throw new Trouble(f.no)
      const h = await d.desk.hold(f.page, f.url)
      try {
        if ('no' in h) throw new Trouble(h.no)
        const name = freeName(d.desk.folder, h.name)
        keepFile(h.file, d.desk.folder, name)
        return `Saved as "${name}" (${size(h.bytes)}${h.picture ? `, ${h.picture.width} × ${h.picture.height} dots` : ''}) in ${d.desk.folder}.${f.small ? ' This is the picture as this page shows it. Its link leads to another page, where a larger one may be.' : ''}`
      } finally { d.desk.drop(f.url) }
    },
  }),
  press: define({
    about: 'Presses a button, link, checkbox, tab, menu or list entry by its number.',
    input: z.object({ where, number, double: z.boolean().optional().describe('Twice, for programs that need it') }),
    judge: async (i, d) => {
      const s = await d.desk.spot(i.where), no = using(s, d), o = s.owner()
      if (no) return { line: `Press number ${i.number} on ${o.name}`, verdict: READ, no }
      const t = thing(s, i.number), line = `Press ${named(t)} on ${o.name}`
      const v = pressing(t, o)
      // The site on the other side gets to know that somebody came. So the question comes before, not after.
      if (v.risk === 'read' && t.link) { const to = siteOf(t.link); if (!to.closed && !d.desk.has(keyOf(to), d.always)) return { line: `${line}, which leads to ${to.name}`, verdict: newPlace(to) } }
      return { line, verdict: v }
    },
    run: async (i, d) => { const s = await d.desk.spot(i.where); return steps(s, await s.press(thing(s, i.number), i.double), d) },
  }),
  type: define({
    about: 'Fills a field, replacing what is in it. For a choice give the name of the entry. Never passwords, card numbers or codes: use hand_over.',
    input: z.object({ where, number, text: z.string().max(50_000), enter: z.boolean().optional().describe('Press Enter after it') }),
    judge: async (i, d) => {
      const s = await d.desk.spot(i.where), no = using(s, d), o = s.owner()
      if (no) return { line: `Type on ${o.name}`, verdict: READ, no }
      const t = thing(s, i.number)
      if (t.secret) return { line: `Fill in ${named(t)} on ${o.name}`, verdict: READ, no: 'Passwords, card numbers and codes are only filled in by the user. Use hand_over.' }
      return { line: `Type "${short(i.text, 200)}" into ${named(t)} on ${o.name}${i.enter ? ' and press Enter' : ''}`, verdict: typing(t, !!i.enter) }
    },
    run: async (i, d) => { const s = await d.desk.spot(i.where); return steps(s, await s.type(thing(s, i.number), i.text, !!i.enter), d) },
  }),
  scroll: define({
    about: 'Scrolls. Pages are read as a whole, so it is for lists that load more, and for programs.',
    input: z.object({ where, direction: z.enum(['down', 'up']), number: number.optional().describe('The list this is in') }),
    judge: async (i, d) => { const s = await d.desk.spot(i.where), no = using(s, d); return { line: `Scroll ${i.direction} on ${s.owner().name}`, verdict: READ, ...(no ? { no } : {}) } },
    run: async (i, d) => { const s = await d.desk.spot(i.where); return steps(s, await s.scroll(i.direction, i.number ? thing(s, i.number) : undefined), d) },
  }),
  keys: define({
    about: 'Presses keys, for example Escape, PageDown, ctrl+f or ctrl+s. For text use type.',
    input: z.object({ where, keys: z.string().min(1).max(40) }),
    judge: async (i, d) => {
      const s = await d.desk.spot(i.where), o = s.owner(), line = `Press ${i.keys} on ${o.name}`, no = using(s, d)
      if (no) return { line, verdict: READ, no }
      const v = pressingKeys(i.keys, o)
      return 'no' in v ? { line, verdict: READ, no: v.no } : { line, verdict: v }
    },
    run: async (i, d) => { const s = await d.desk.spot(i.where); if (/esc/i.test(i.keys)) d.desk.control.deaf(); return steps(s, await s.keys(i.keys), d) },
  }),
  wait: define({
    about: 'Waits for something slow, then shows what changed.',
    input: z.object({ where, seconds: z.number().min(1).max(60) }),
    judge: async (i, d) => { const s = await d.desk.spot(i.where), no = using(s, d); return { line: `Wait ${i.seconds} ${i.seconds === 1 ? 'second' : 'seconds'}`, verdict: READ, ...(no ? { no } : {}) } },
    run: async (i, d) => {
      const s = await d.desk.spot(i.where)
      await new Promise<void>((go) => { const t = setTimeout(end, i.seconds * 1_000); function end(): void { clearTimeout(t); d.signal.removeEventListener('abort', end); go() } d.signal.addEventListener('abort', end) })
      d.signal.throwIfAborted()
      return steps(s, undefined, d)
    },
  }),
  hand_over: define({
    about: 'Asks the user to do something there themselves, and waits: sign in, a password, a card, a code, a test for humans, choosing a file.',
    input: z.object({ where, what: z.string().min(1).max(600).describe('What they should do') }),
    judge: async (i, d) => {
      const s = await d.desk.spot(i.where), o = s.owner(), line = `${short(i.what, 600)}`
      const no = o.closed ? `${o.name} is off limits. ${o.closed}` : undefined
      return { line, verdict: { risk: 'risky', runs: false, why: `The AI asks you to do this on ${o.name}. It doesn't see what you type into a password field.`, keys: null, looks: true }, ...(no ? { no } : {}) }
    },
    before: async (i, d) => { const s = await d.desk.spot(i.where); if (s instanceof Page) await d.desk.control.browser.show(s); else if (s instanceof ProgramWindow) await s.front().catch(() => {}) },
    run: async (i, d) => { const s = await d.desk.spot(i.where); return steps(s, 'The user says it is done.', d) },
  }),
  picture: define({
    about: 'Takes a picture of a tab or window and shows it to you. Only when look doesn\'t tell enough, for example for a drawing, a map or a game.',
    input: z.object({ where }),
    judge: async (i, d) => { const s = await d.desk.spot(i.where); return looking(s, d, `Take a picture of ${s.owner().name}`) },
    run: async (i, d) => {
      const s = await d.desk.spot(i.where)
      // Whoever clicks into a picture has to know first what is there by name.
      const text = d.desk.looked(s) ? '' : `${await d.desk.look(s)}\n`
      d.picture?.(await s.picture())
      return `${text}The picture of ${s.id} follows. For click_at, count from 0 at the left to 1000 at the right, and from 0 at the top to 1000 at the bottom.`
    },
  }),
  click_at: define({
    about: 'Clicks at a place in the picture of a page or window. Only for things that have no number. Take a picture first.',
    input: z.object({ where, x: place.describe('From 0 at the left to 1000 at the right'), y: place.describe('From 0 at the top to 1000 at the bottom'), double: z.boolean().optional() }),
    judge: async (i, d) => {
      const s = await d.desk.spot(i.where), o = s.owner(), no = using(s, d)
      if (no) return { line: `Click on ${o.name}`, verdict: READ, no }
      const t = await s.at(i.x, i.y)
      return { line: t ? `Click on ${named(t)} on ${o.name}` : `Click at a place in the picture of ${o.name}`, verdict: clicking(t, o) }
    },
    run: async (i, d) => { const s = await d.desk.spot(i.where); return steps(s, await s.pressAt(i.x, i.y, i.double), d) },
  }),
}
/** Only for models that see pictures. */
export const BY_SIGHT = ['picture', 'click_at']
/** What every model gets. */
export const BY_NAME = Object.keys(CONTROL_TOOLS).filter((n) => !BY_SIGHT.includes(n))
