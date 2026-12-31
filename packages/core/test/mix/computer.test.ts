import { describe, expect, it } from 'vitest'
import { findBrowsers } from '../../src/control/browser/find.ts'
import { practiceSite } from '../control/practice.ts'
import { give, reports, world } from './helpers.ts'

describe.skipIf(!findBrowsers().length)('on the computer', () => {
  it('the light one uses the pages, one piece after the other, with the same questions, and no page goes out', async () => {
    const site = await practiceSite(), w = await world({ control: { headless: true, line: null } }), pages: string[] = []
    try {
      const s = await w.session('work', { leaves: 'words' }, false); await w.service.handlers['sessions.update']({ id: s.id, permission: 'ask-risky' })
      w.strong = (b) => (reports(b).length ? 'Looked at both.' : give({ title: 'Shop', what: 'Open the shop and tell its name' }, { title: 'Again', what: 'Look at the shop once more' }))
      w.light = async (x) => { pages.push(...x.results); return x.results.length ? `DONE\n${x.results.at(-1)!}` : [['open', { what: site.address }]] }
      await w.service.handlers['chat.send']({ sessionId: s.id, text: 'Have a look at the shop' })
      const asking = () => w.last(s.id).steps?.flatMap((x) => x.calls).find((c) => c.state === 'asking')
      await w.until(() => !!asking()); expect(asking()).toMatchObject({ tool: 'open', risk: 'risky' })
      await w.service.handlers['tools.answer']({ sessionId: s.id, callId: asking()!.id, decision: 'always' }); await w.idle(s.id)
      expect(w.last(s.id), JSON.stringify(w.last(s.id).mix)).toMatchObject({ text: 'Looked at both.', mix: { pieces: [{ state: 'done' }, { state: 'done' }] } })
      expect(pages.join()).toContain('Search the shop'); expect(w.sent()).not.toContain('Search the shop'); expect(w.asks()[0]!.tools!.map((t) => t.function.name)).toEqual(['give_work', 'ask_user', 'about_this_app', 'compact_memory', 'remember', 'forget', 'change_chat', 'open_page', 'get_model', 'change_app', 'make_bot', 'start_work', 'start_chat'])
    } finally { await w.close(); await site.close() }
  }, 40_000)
})
