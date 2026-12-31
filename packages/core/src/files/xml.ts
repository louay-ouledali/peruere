type Attrs = Record<string, string>
export interface Reader { open?(name: string, attrs: Attrs): void; close?(name: string): void; text?(text: string): void }

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
/** Only the five names every XML has, and numbers. A file can't define its own, so none can grow without end or reach for another file. */
export const plain = (s: string): string => (s.includes('&') ? s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{1,8}));/gi, (all, d: string | undefined, h: string | undefined, n: string | undefined) => {
  if (n) return ENTITY[n] ?? all
  const c = d ? Number(d) : parseInt(h!, 16)
  return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : ''
}) : s)

/** Walks through XML from start to end. Names come without what stands before the colon, because every program chooses that itself. */
export function walk(xml: string, r: Reader): void {
  const bare = (n: string): string => n.slice(n.indexOf(':') + 1)
  for (let at = 0; at < xml.length;) {
    const lt = xml.indexOf('<', at)
    if (lt < 0) { r.text?.(plain(xml.slice(at))); return }
    if (lt > at) r.text?.(plain(xml.slice(at, lt)))
    if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt + 4); if (e < 0) return; at = e + 3; continue }
    if (xml.startsWith('<![CDATA[', lt)) { const e = xml.indexOf(']]>', lt + 9); if (e < 0) return; r.text?.(xml.slice(lt + 9, e)); at = e + 3; continue }
    const gt = xml.indexOf('>', lt)
    if (gt < 0) return
    at = gt + 1
    const c = xml[lt + 1]
    if (c === '?' || c === '!') continue
    if (c === '/') { r.close?.(bare(xml.slice(lt + 2, gt).trim())); continue }
    const alone = xml[gt - 1] === '/', body = xml.slice(lt + 1, alone ? gt - 1 : gt), space = body.search(/\s/), name = bare(space < 0 ? body : body.slice(0, space))
    const attrs: Attrs = {}
    if (space >= 0) for (const m of body.slice(space).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[bare(m[1]!)] = plain(m[2] ?? m[3] ?? '')
    r.open?.(name, attrs)
    if (alone) r.close?.(name)
  }
}
