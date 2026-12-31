import type { WebContents } from 'electron'
import type { Pointed } from '@app/shared'

/** A world of its own: the page can't see or change what runs here, and only the page itself is shared. */
const WORLD = 1_204, MARK = 'data-pointed-at'

/**
 * Waits until the user clicks on something in the page, and says what it is. Nothing of the click reaches the page. Escape ends it.
 * It is a text because it runs over there. The walk in packages/android/dev runs it too.
 */
export const PICK = `new Promise((done) => {
  window.__stopPointing?.()
  const box = document.createElement('div'), put = (k, v) => box.style.setProperty(k, v, 'important')
  for (const [k, v] of [['all', 'initial'], ['position', 'fixed'], ['z-index', '2147483647'], ['pointer-events', 'none'], ['box-sizing', 'border-box'], ['border', '2px solid #fff'], ['outline', '2px solid #000'], ['border-radius', '4px'], ['display', 'none']]) put(k, v)
  document.documentElement.append(box)
  const clip = (t, most) => { const s = String(t ?? '').replace(/\\s+/g, ' ').trim(); return s.length > most ? s.slice(0, most) + '\\u2026' : s }
  // A line of a drawing says nothing. The whole drawing does, or the button it stands in.
  const whole = (x) => { const s = x.closest('svg'); return s ? s.closest('button, a, [role="button"]') ?? s : x }
  const step = (x) => {
    if (/^[a-z][\\w-]*$/i.test(x.id)) return x.localName + '#' + x.id
    const name = x.localName + [...x.classList].filter((c) => /^[a-z_][\\w-]*$/i.test(c)).slice(0, 2).map((c) => '.' + c).join(''), all = x.parentElement ? [...x.parentElement.children] : []
    return name + (all.filter((y) => y.matches(name)).length > 1 ? ':nth-child(' + (all.indexOf(x) + 1) + ')' : '')
  }
  const way = (x) => { let s = step(x), up = x.parentElement; for (let i = 0; i < 6 && up && up !== document.documentElement && document.querySelectorAll(s).length !== 1; i++, up = up.parentElement) s = step(up) + ' > ' + s; return s }
  const tell = (x) => {
    const r = x.getBoundingClientRect(), bare = x.cloneNode(false).outerHTML, end = '</' + x.localName + '>', words = clip(x.innerText ?? x.textContent, 200)
    let path = x.localName; try { path = way(x) } catch { /* a name that no rule can hold */ }
    x.setAttribute('${MARK}', '')
    return { path: clip(path, 300), html: bare.endsWith(end) ? clip(bare.slice(0, -end.length), 400) + words + end : clip(bare, 400), x: r.x, y: r.y, width: r.width, height: r.height }
  }
  let on = null, got
  const lay = () => { if (!on) return; const r = on.getBoundingClientRect(); put('display', 'block'); put('left', r.left - 3 + 'px'); put('top', r.top - 3 + 'px'); put('width', r.width + 6 + 'px'); put('height', r.height + 6 + 'px') }
  const over = (e) => { const x = e.composedPath()[0]; if (!(x instanceof Element)) return; on = whole(x); lay() }
  const end = (v) => { for (const [k, f] of all) removeEventListener(k, f, true); box.remove(); delete window.__stopPointing; done(v) }
  const hold = (e) => { e.preventDefault(); e.stopImmediatePropagation() }
  const hit = (e) => { hold(e); if (e.button !== 0 || got || !e.isTrusted) return; over(e); if (!on) return; got = tell(on); box.remove(); /* The click comes right after, and is held back too. */ setTimeout(() => end(got), 80) }
  const key = (e) => { hold(e); if (e.key === 'Escape') end(null) }
  const all = [['pointermove', over], ['scroll', lay], ['pointerup', hit], ['keydown', key], ...['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'submit', 'keyup', 'keypress'].map((k) => [k, hold])]
  for (const [k, f] of all) addEventListener(k, f, { capture: true, passive: false })
  window.__stopPointing = () => end(null)
})`
/** Tools for building pages keep there which part of the code made something. Only the page's own world can see it. */
export const FROM = `(() => {
  const x = document.querySelector('[${MARK}]'); if (!x) return null
  const parts = [], add = (n) => { if (typeof n === 'string' && n && !parts.includes(n)) parts.push(n) }; let file
  const key = Object.keys(x).find((k) => k.startsWith('__reactFiber$'))
  for (let f = key && x[key], i = 0; f && i < 40 && parts.length < 3; f = f.return, i++) { const t = f.type; add(typeof t === 'function' ? t.displayName || t.name : t && typeof t === 'object' ? t.displayName || t.render?.name : ''); if (!file && f._debugSource) file = f._debugSource.fileName + ':' + f._debugSource.lineNumber }
  for (let e = x, i = 0; e && i < 40; e = e.parentElement, i++) { const v = e.__vueParentComponent?.type, s = e.__svelte_meta?.loc; if (v) { add(v.__name || v.name); file ??= v.__file; break } if (s) { file ??= s.file + ':' + (s.line + 1); break } }
  return { parts, file }
})()`
export const FORGET = `document.querySelector('[${MARK}]')?.removeAttribute('${MARK}')`

const words = (x: unknown, most: number): string => (typeof x === 'string' ? x.slice(0, most) : ''), number = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
const within = <T>(ms: number, work: Promise<T>): Promise<T | null> => Promise.race([work.catch(() => null), new Promise<null>((r) => { setTimeout(() => r(null), ms).unref?.() })])

/** The page can say what it likes about itself, so nothing but short texts and numbers comes out of here. */
export async function pointIn(w: WebContents, o: { picture: boolean; quiet?: boolean | undefined; ended: Promise<null> }): Promise<Pointed | null> {
  if (!o.quiet) w.focus()
  const got = await Promise.race([w.executeJavaScriptInIsolatedWorld(WORLD, [{ code: PICK }], true).catch(() => null) as Promise<Record<string, unknown> | null>, o.ended])
  if (!got || typeof got !== 'object' || w.isDestroyed()) return null
  const from = await within(1_000, w.executeJavaScript(FROM) as Promise<{ parts?: unknown; file?: unknown } | null>)
  await within(1_000, w.executeJavaScriptInIsolatedWorld(WORLD, [{ code: FORGET }]))
  // A finished page has only shortened names such as "l9", and those help nobody.
  const parts = Array.isArray(from?.parts) ? from.parts.filter((p): p is string => typeof p === 'string' && /^[A-Z][\w.$]{2,60}$/.test(p)).slice(0, 3) : [], file = words(from?.file, 400).replace(/\s+/g, ' ')
  const all: Pointed = { url: words(w.getURL(), 500), path: words(got.path, 320), html: words(got.html, 700), width: Math.round(number(got.width)), height: Math.round(number(got.height)), parts, ...(file ? { file } : {}) }
  if (!o.picture) return all
  // With a little of what is around it, and nothing that isn't in sight.
  const zoom = w.getZoomFactor(), x = Math.max(0, number(got.x) - 12), y = Math.max(0, number(got.y) - 12), box = { x: Math.round(x * zoom), y: Math.round(y * zoom), width: Math.round((number(got.x) - x + number(got.width) + 12) * zoom), height: Math.round((number(got.y) - y + number(got.height) + 12) * zoom) }
  const image = box.width > 0 && box.height > 0 ? await within(2_000, w.capturePage(box)) : null
  return image && !image.isEmpty() ? { ...all, picture: image.toPNG().toString('base64') } : all
}
/** Ends it from outside, such as when the user changed their mind. */
export const stopIn = (w: WebContents): void => { if (!w.isDestroyed()) void w.executeJavaScriptInIsolatedWorld(WORLD, [{ code: 'window.__stopPointing?.()' }]).catch(() => {}) }
