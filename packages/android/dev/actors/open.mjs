// The model of the app that stays open (open.ts). The words of the newest message choose what it does, so every state can be seen.
export const GUIDE = `This app runs on made-up data. Write one of these words in any chat:

| Write | What you see |
|---|---|
| hello | an ordinary answer |
| essay | a long answer |
| think | thinking first, then the answer |
| slowly | a slow answer you can stop |
| question | a question with choices for you |
| table | a table |
| code | a block of code |
| crash | an answer that fails |
| publish | in the chat "A project to try things in": a step that asks for your yes |

Anything else gets a short ordinary answer.`

const PARAGRAPH = 'A trip is easier to enjoy when the big things are settled early and the small ones are left open. Book the train and the bed first, look at the opening days of what you care about most, and leave one afternoon without a plan. '
const has = (body, name) => body.tools?.some((t) => t.function.name === name)

export function play(body) {
  const at = body.messages.findLastIndex((m) => m.role === 'user'), all = String(body.messages[at]?.content ?? '').toLowerCase(), said = all.trim().split('\n').at(-1), did = body.messages.slice(at).some((m) => m.tool_calls)
  // What the app asks on its own, and scripts written out, are left to the made-up engine.
  // Only the last line counts: after a failed answer the earlier message stands in front of the new one.
  if (!body.tools || all.includes('do [') || /\bcrash\b/.test(said)) return null
  if (/what can i try/.test(said)) return GUIDE
  // The app holds such a step for one more look first, and the same call once more brings the question to you.
  const held = String(body.messages.at(-1).content ?? '').includes('on hold for one more look')
  if (/\bpublish\b/.test(said)) return did && !held ? 'That step is done. Nothing really left this computer: commands only pretend here.' : has(body, 'run_command') ? [['run_command', { command: 'npm publish --access public' }]] : 'Write that in the chat "A project to try things in". Only work in a folder can run commands.'
  if (/\bquestion\b/.test(said) && has(body, 'ask_user')) return did ? 'Good, I go on with that.' : [['ask_user', { questions: [{ question: 'Which day suits you for the trip?', options: [{ label: 'Saturday', says: 'The market is open' }, { label: 'Sunday', says: 'Quieter' }, { label: 'Both days' }] }] }]]
  if (/\btable\b/.test(said)) return 'Here they are side by side.\n\n| Way | Time | Price |\n|---|---|---|\n| Train | 2 h 10 min | 24 € |\n| Bus | 3 h 30 min | 11 € |\n| Car | 2 h | 38 € |\n\nThe train is the best middle.'
  if (/\bcode\b/.test(said)) return 'This adds up what two people pay:\n\n```js\nconst total = (prices) => prices.reduce((sum, p) => sum + p, 0) * 2\nconsole.log(total([8, 15]))\n```\n\nIt prints 46.'
  if (/\bessay\b/.test(said)) return Array.from({ length: 5 }, (_, i) => `## Part ${i + 1}\n\n${PARAGRAPH.repeat(3)}`).join('\n\n')
  if (/\bslowly\b/.test(said)) return { text: PARAGRAPH.repeat(5), every: 120 }
  if (/\bthink\b/.test(said)) return { think: 'Two people, two days, not much money. The train is simpler than the car. ', text: 'Take the train and stay near the old town. You walk everywhere from there.', every: 40 }
  if (/\bhello\b/.test(said)) return 'Hello. What shall we look at today?'
  return 'Here is a first version. Tell me what to change, and I will write it again.'
}
