// Plays the model of one story, for the walk `journey`: the slides for Thursday, the mail about them, and what is missing.
export const MAIL = 'Subject: Presentation on Thursday\n\nHi,\nplease explain the new prices. Please also explain the delivery times to the shops abroad. Keep it under ten slides.\nThank you, Maria'
const SLIDES = '# Our spring offer\n\n## The new prices\nEverything costs five percent more from May. Regular customers keep the old price until June.\n'
const MORE = '## Delivery times to the shops abroad\nThree days to France and Italy, five days to Spain. Orders before noon leave the same day.\n'

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  const [first] = body.messages, last = body.messages.at(-1).content, at = body.messages.findLastIndex((m) => m.role === 'user'), said = body.messages[at].content, did = body.messages.slice(at).filter((m) => m.role === 'tool').length
  if (first.content.startsWith('You find what')) return JSON.stringify({ points: [['The new prices', 'please explain the new prices'], ['Delivery times to the shops abroad', 'explain the delivery times to the shops abroad'], ['Under ten slides', 'Keep it under ten slides']].filter(([, q]) => last.includes(q)).map(([text, quote]) => ({ text, quote })) })
  if (first.content.startsWith('You check whether')) {
    const want = /What was asked for: (.*)/.exec(last)?.[1] ?? '', part = /<part>\n([\s\S]*)\n<\/part>/.exec(last)?.[1] ?? ''
    const words = /prices/.test(want) ? 'Everything costs five percent more from May.' : /Delivery/.test(want) ? 'Three days to France and Italy, five days to Spain.' : '# Our spring offer'
    return JSON.stringify(part.includes(words) ? { there: 'yes', words } : { there: 'no', words: '' })
  }
  if (!body.tools) return null
  if (/This is still missing|Still open/.test(said)) return did ? 'The slides now have a part about the delivery times to the shops abroad: three days to France and Italy, five to Spain. The numbers are from your list of April, so have a look at whether they still hold.' : [['write_file', { path: 'slides.md', text: `${SLIDES}\n${MORE}` }]]
  if (/tell dawn/i.test(said)) return did ? 'Dawn now follows the presentation and is looking at your slides. She writes to you when something is missing.' : [['tell_bot', { bot: 'Dawn', about: MAIL }]]
  if (/slides for thursday/i.test(said)) return did ? 'The slides are in `slides.md`: a title and one part about the new prices.' : [['write_file', { path: 'slides.md', text: SLIDES }]]
  return null
}
