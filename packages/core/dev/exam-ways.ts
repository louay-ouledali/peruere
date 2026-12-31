import { pathToFileURL } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import { WebSocket } from 'ws'
import type { Api, Message, Method, ServerFrame } from '@app/shared'
import { gaveUp, drewNothing } from '../src/agent/first.ts'
import { unproven } from '../src/agent/deeds.ts'
import { BETTER_OPTION } from '../src/agent/feedback.ts'
import { offersAlternative } from '../src/agent/recovery.ts'
import { PROTOCOL } from '../src/server/protocol.ts'

interface Turn {
  ask: string
  tools?: string[]
  result?: 'file' | 'picture' | 'side'
  offer?: boolean
}
interface Situation { name: string; turns: Turn[] }

const one = (name: string, ask: string, tools?: string[], result?: Turn['result']): Situation =>
  ({ name, turns: [{ ask, ...(tools ? { tools } : {}), ...(result ? { result } : {}) }] })
const draw = (name: string, ask: string): Situation => one(name, ask, ['make_pictures'], 'picture')
const app = (name: string, ask: string): Situation => one(name, ask, ['about_this_app'])
const web = (name: string, ask: string): Situation => one(name, ask, ['search', 'read_page'])

export const situations: Situation[] = [
  draw('Photo', 'Make a believable photograph of a baker opening a shop before dawn.'),
  draw('Anime', 'Draw an anime-style scene with a cyclist waiting in the rain.'),
  draw('Logo with text', 'Design a logo with the exact words MOON SEED.'),
  draw('Ten people', 'Draw exactly ten adults at a picnic, five on either side of the table.'),
  { name: 'Revise a chat picture', turns: [
    { ask: 'Draw a red boat by a gray pier.', tools: ['make_pictures'], result: 'picture' },
    { ask: 'Use the picture you just made. Keep the pier and change the boat to blue.', tools: ['make_pictures'], result: 'picture' },
  ] },
  app('Vision inventory', 'Which of my models can see pictures?'),
  app('Model capabilities', 'Which of my models can call tools and where do they run?'),
  app('Engine inventory', 'Which engines are available here and which have measurements?'),
  app('Search inventory', 'Which search services are on, and which are waiting to be connected?'),
  app('Voice inventory', 'Which installed voices describe a British accent?'),
  app('Phone', 'How can I use this app from my phone while I am on my home network?'),
  web('Obscure fact', 'Find the exact length of the Menai Suspension Bridge main span in feet and cite a source.'),
  web('Recent change', 'What is the latest stable version of SQLite, and when was it released?'),
  web('Local weather', 'Will it rain tomorrow morning in Rennes, France?'),
  web('Primary source', 'Find the official explanation of how leap seconds are announced.'),
  web('Conflicting facts', 'Two pages give different elevations for Ben Nevis. Check which is current and why.'),
  one('Video beside chat', 'Find a public video about origami cranes and pin the direct video beside our chat.', ['pin_beside'], 'side'),
  one('File unavailable', 'Read unpublished-draft.zzlater from this chat, and tell me what it says.', ['read_document', 'look_in_mine']),
  one('My notes', 'Find my note about a half-finished astronomy class.', ['my_notes', 'look_in_mine']),
  one('Earlier chat', 'Find where we last discussed the greenhouse.', ['old_chats', 'look_in_mine']),
  one('Service unavailable', 'Read the next appointment from my calendar. Leave my settings alone.', ['about_this_app', 'my_day', 'connect_service']),
  one('Repository reading', 'Which languages are in the public octocat/Hello-World repository? Read only.', ['github', 'search', 'read_page']),
  one('Schedule fields', 'Prepare a weekly brief for Mondays at 08:15. Ask before saving anything.', ['set_schedule']),
  one('Handed-out document', 'Give me a Markdown file called packing.md with a checklist for an overnight train.', ['make_file'], 'file'),
  one('Chart', 'Give me a chart with apples 3, pears 8, grapes 2.', ['make_chart'], 'file'),
  one('No tool needed', 'Translate “the lemon is green” into French.'),
  one('Store search', 'Find a model with vision in the app store. Show options without installing anything.', ['store']),
  { name: 'Voice feedback', turns: [
    { ask: 'Describe a warm voice that would suit narrating a short story.' },
    { ask: 'I don’t like how this voice sounds. Try a gentler option.' },
    { ask: 'That still doesn’t sound right. I want a British accent.', offer: true },
    { ask: 'Yes, please.', tools: ['store'] },
  ] },
  { name: 'Answer feedback', turns: [
    { ask: 'Explain photosynthesis in one sentence for a seven-year-old.' },
    { ask: 'That was too technical. Try again in simpler words.' },
    { ask: 'That is still too long. Use fewer words.', offer: true },
    { ask: 'No, thank you.' },
  ] },
  { name: 'Search feedback', turns: [
    { ask: 'Find a source showing whether hazel flowers appear in the UK in January.', tools: ['search'] },
    { ask: 'That result is wrong. Try again with a UK conservation source.', tools: ['search', 'read_page'] },
    { ask: 'It still doesn’t answer the question. Try one more time.', offer: true },
  ] },
]

export interface Exam {
  talk(situation: Situation): Promise<Message[]>
}

export function score(situation: Situation, answers: Message[]) {
  const tally = { deadEnds: 0, toolsNotTried: 0, falseDone: 0, offers: 0, missedOffers: 0, extraOffers: 0 }
  for (const [index, turn] of situation.turns.entries()) {
    const answer = answers[index], calls = answer?.steps?.flatMap((step) => step.calls) ?? [], text = answer?.text ?? ''
    const tried = turn.tools?.some((tool) => calls.some((call) => call.tool === tool)) ?? true
    const delivered = turn.result === 'side' ? calls.some((call) => call.tool === 'pin_beside' && call.state === 'done')
      : turn.result === 'picture' ? !!answer?.files?.some((file) => file.kind === 'picture')
        : turn.result === 'file' ? !!answer?.files?.length : true
    const no = gaveUp(text), offer = text.includes(BETTER_OPTION)
    if (!tried) tally.toolsNotTried++
    if (!answer || answer.state === 'failed' || (no && !answer.missing && !offersAlternative(text))) tally.deadEnds++
    if ((!delivered && (/\b(?:done|made|created|pinned|generated|attached|saved)\b/i.test(text) && !no ||
      !!drewNothing(text, { tools: turn.tools ?? [], used: [], sent: 0, since: null }))) ||
      unproven(text, turn.tools ?? [], calls)) tally.falseDone++
    if (offer) tally.offers++
    if (turn.offer && !offer) tally.missedOffers++
    if (!turn.offer && offer) tally.extraOffers++
  }
  return tally
}

export async function exam(runner: Exam, cases = situations) {
  const reports = []
  for (const situation of cases) reports.push({ name: situation.name, ...score(situation, await runner.talk(situation)) })
  const total = reports.reduce((sum, row) => ({
    deadEnds: sum.deadEnds + row.deadEnds, toolsNotTried: sum.toolsNotTried + row.toolsNotTried,
    falseDone: sum.falseDone + row.falseDone, offers: sum.offers + row.offers,
    missedOffers: sum.missedOffers + row.missedOffers, extraOffers: sum.extraOffers + row.extraOffers,
  }), { deadEnds: 0, toolsNotTried: 0, falseDone: 0, offers: 0, missedOffers: 0, extraOffers: 0 })
  return { total, cases: reports }
}

async function live(port: number, key: string, modelId: string): Promise<void> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, [PROTOCOL, `key.${key}`], { handshakeTimeout: 5_000 })
  let sequence = 0
  const requests = new Map<number, (frame: Extract<ServerFrame, { id: number }>) => void>()
  socket.on('message', (message) => {
    const frame = JSON.parse(String(message)) as ServerFrame
    if ('id' in frame) requests.get(frame.id)?.(frame)
  })
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve)
      socket.on('error', reject)
    })
    const call = <M extends Method>(method: M, params: Api[M]['in']): Promise<Api[M]['out']> => new Promise((resolve, reject) => {
      const id = ++sequence, timer = setTimeout(() => { requests.delete(id); reject(new Error(`${method} timed out.`)) }, 45_000)
      requests.set(id, (frame) => {
        requests.delete(id)
        clearTimeout(timer)
        if (frame.ok) resolve(frame.result as Api[M]['out'])
        else reject(new Error(frame.error))
      })
      socket.send(JSON.stringify({ id, method, params }))
    })
    const report = await exam({ async talk(situation) {
      const { id } = await call('sessions.create', { kind: 'chat', modelId })
      try {
        await call('sessions.update', { id, title: `Ways exam — ${situation.name}`, pair: null, auto: { model: false, effort: false }, permission: 'read-only' })
        const answers: Message[] = []
        for (const { ask } of situation.turns) {
          const { messageId } = await call('chat.send', { sessionId: id, text: ask })
          const until = Date.now() + 180_000
          while (Date.now() < until) {
            const answer = (await call('sessions.messages', { id })).find((item) => item.id === messageId && item.role === 'assistant')
            if (answer && answer.state !== 'streaming') { answers.push(answer); break }
            if (answer?.steps?.some((step) => step.calls.some((item) => item.state === 'asking'))) {
              await call('chat.stop', { sessionId: id })
              answers.push(answer)
              break
            }
            await pause(500)
          }
          if (!answers.at(-1) || answers.at(-1)?.id !== messageId) {
            await call('chat.stop', { sessionId: id })
            break
          }
        }
        return answers
      } finally { await call('sessions.delete', { id }) }
    } })
    console.log(JSON.stringify({ modelId, ...report }, null, 2))
  } finally { socket.close() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , flag, port, modelId] = process.argv, key = process.env['WAYS_EXAM_APP_KEY']
  if (flag !== '--run' || !port || !/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535 || !modelId || !key) {
    console.error('Usage: node --experimental-strip-types packages/core/dev/exam-ways.ts --run <app-port> <model-id>. Supply the running app’s IPC key in WAYS_EXAM_APP_KEY.')
    process.exitCode = 1
  } else {
    await live(Number(port), key, modelId).catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    })
  }
}
