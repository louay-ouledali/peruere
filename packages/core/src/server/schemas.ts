import { z } from 'zod'
import { CARD_AREAS, ACCENTS, ARTS, BOT_TOOLS, COLLECTION_LIMITS, DAY_LIMITS, MORE_LIMITS, FOLLOW_LIMITS, FILE_LIMITS, GROUNDS, KEPT_LIMITS, LABEL_LIMITS, LETTERS, LOOK_KINDS, LOOK_LIMITS, MOST_SERVICES, NIGHT_LIMITS, DRAW_LIMITS, NOTE_LIMITS, PROMPT_LIMITS, SCHEDULE_LIMITS, SIDE_LIMITS, LIVE_LIMITS, LIVE_VALUES, UNTIL_LIMITS, VOICE_LANGUAGES, WALL_LIMITS, WHOLE_PARTS, WORDS, type Method } from '@app/shared'
import { talkSchemas } from '../talk/schemas.ts'
import { setupSchemas } from '../setup.ts'
import { voiceSchemas } from '../voice/schemas.ts'

/** Every request is checked here before it reaches the service. Unknown fields are refused. */
const id = z.string().min(1).max(300)
const showLive = z.array(z.enum(LIVE_VALUES)).min(1).max(LIVE_LIMITS.values)
const liveValues = z.strictObject({ kind: z.literal('values'), show: showLive, warnAt: z.number().optional() })
const countdown = z.strictObject({ kind: z.literal('countdown'), scheduleId: id, from: z.iso.datetime(), until: z.iso.datetime() })
const sideFields = { id: z.string().min(1).max(100), fileId: z.string().max(100).optional(), text: z.string().max(SIDE_LIMITS.text).optional(), url: z.string().max(SIDE_LIMITS.url).optional() }
const sidePart = z.union([
  z.strictObject({ ...sideFields, kind: z.enum(['picture', 'file', 'note', 'text', 'link', 'plan']), name: z.string().max(SIDE_LIMITS.name) }),
  z.strictObject({ ...sideFields, kind: z.literal('live'), name: z.string().max(SIDE_LIMITS.name), live: liveValues.optional() }),
  z.strictObject({ ...sideFields, kind: z.literal('live'), name: z.string().max(LIVE_LIMITS.countdownName), live: countdown }),
])
const effort = z.enum(['off', 'short', 'low', 'high', 'max'])
const tokens = z.number().int().min(512).max(4_000_000)
const permission = z.enum(['read-only', 'ask-always', 'ask-risky', 'free-in-folder'])
const patience = z.enum(['fast', 'balanced', 'patient'])
const path = z.string().min(1).max(4_000)
const useAt = z.strictObject({ path, line: z.number().int().min(1), col: z.number().int().min(1) })
const name = z.string().max(100)
/** The whole name of a commit. */
const commit = z.string().regex(/^[0-9a-f]{40,64}$/)
/** Headers hold plain characters only, so a line break or a stray letter in a key is refused here. */
const key = z.string().max(1_000).regex(/^[\x20-\x7e]*$/, 'This key has characters in it that don\'t belong there. Copy it again.')
const usd = z.number().min(0).max(10_000)
const size = z.number().int().min(2).max(1_000)
/** Owner and name on Hugging Face. */
const repo = z.string().max(200).regex(/^[\w.-]+\/[\w.-]+$/, 'This is not a place on Hugging Face.')
export const files = z.array(z.uuid()).max(FILE_LIMITS.perMessage).optional()
/** A person or a card of a team. */
const hex = (n: number): z.ZodType<string> => z.string().regex(new RegExp(`^[0-9a-f]{${n}}$`))
const joining = { folder: path, name: name.min(1), place: name.min(1), code: z.boolean() }, guest = z.enum(['member', 'viewer'])
const nothing = z.undefined().or(z.null()).or(z.strictObject({}))
export const tuning = z.strictObject({
  contextTokens: tokens, gpuLayers: z.union([z.number().int().min(0).max(1_000), z.literal('auto')]), expertsInRam: z.union([z.number().int().min(0).max(1_000), z.literal('auto')]),
  ramLimitBytes: z.number().min(1e9).max(1e13).nullable(), kvPrecision: z.enum(['f16', 'q8', 'q4']), drafts: z.boolean(), batchTokens: z.number().int().min(32).max(16_384),
  threads: z.union([z.number().int().min(1).max(512), z.literal('auto')]), backend: z.enum(['auto', 'cuda', 'vulkan', 'metal', 'rocm', 'sycl', 'cpu']), engine: z.enum(['auto', 'llama.cpp', 'ik_llama.cpp']),
}).partial()

/** A task goes by its number, or in a plan by its title. */
const taskId = z.string().min(1).max(20_000), taskTitle = z.string().trim().min(1, 'Write a few words first.').max(2_000)
const lookWish = z.strictObject({ from: z.string().max(10), to: z.string().max(10), title: z.string().max(200).optional(), words: z.string().max(8_000).optional(), kinds: z.array(z.enum(LOOK_KINDS)).max(LOOK_KINDS.length), without: z.array(z.string().max(300)).max(2_000).optional() })
const day = z.string().max(10), time = z.string().max(5), times = z.array(time).max(SCHEDULE_LIMITS.times), whole = z.number().int().min(-1).max(1_440), until = day.optional()
const pictures = z.number().int().min(1).max(DRAW_LIMITS.count), drawWish = z.strictObject({
    text: z.string().trim().min(1).max(DRAW_LIMITS.text), not: z.string().max(DRAW_LIMITS.text).optional(), modelId: id, width: z.number().int().min(DRAW_LIMITS.side[0]).max(DRAW_LIMITS.side[1]).multipleOf(8), height: z.number().int().min(DRAW_LIMITS.side[0]).max(DRAW_LIMITS.side[1]).multipleOf(8),
    steps: z.number().int().min(DRAW_LIMITS.steps[0]).max(DRAW_LIMITS.steps[1]), guidance: z.number().min(1).max(20), finer: z.boolean().optional(), faces: z.boolean().optional(), seed: z.number().int().min(0).max(2 ** 31 - 1).optional(),
    loras: z.array(z.strictObject({ id: z.string().regex(/^[\w-]{1,60}$/), strength: z.number().min(-2).max(2) })).max(DRAW_LIMITS.loras), from: z.strictObject({ fileId: id, change: z.number().min(0.1).max(1) }).optional(),
  })
export const when = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('once'), day, time, second: z.number().int().min(1).max(59).optional(), until }),
  z.strictObject({ kind: z.literal('minutes'), every: whole, from: time, to: time, weekdays: z.array(whole).max(7).optional(), until }),
  z.strictObject({ kind: z.literal('days'), every: whole, start: day, times, until }),
  z.strictObject({ kind: z.literal('weeks'), every: whole, start: day, times, weekdays: z.array(whole).max(7), until }),
  z.strictObject({ kind: z.literal('months'), every: whole, start: day, times, days: z.array(whole).max(32), until }),
])
const kind = z.enum(['chat', 'work'])
const ollamaName = z.string().trim().regex(/^[a-zA-Z0-9][\w.\-/:]{0,199}$/, 'Write the name as Ollama does, for example qwen3.5:4b.')
const task = z.string().trim().min(1, 'Write what you want to know first.').max(20_000), reach = z.enum(['quick', 'normal', 'deep'])
const half = z.enum(['strong', 'light']).optional()
const pair = z.strictObject({ light: id, effort: effort.optional(), contextTokens: tokens.optional(), leaves: z.enum(['needed', 'words']).optional(), limitUsd: z.number().min(0.01, 'A limit has to be at least one cent.').max(10_000).nullable().optional() })
export const begins = z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('file'), folder: path, like: z.array(z.string().regex(/^[a-z0-9]{1,10}$/)).max(20).optional() }), z.strictObject({ kind: z.literal('after'), id }), z.strictObject({ kind: z.literal('start') }), z.strictObject({ kind: z.literal('page'), url: z.string().max(4_000), every: z.number().int().min(15).max(1_440) }), z.strictObject({ kind: z.literal('program'), name: z.string().regex(/^[^\\/:*?"<>|\x00-\x1f]{1,80}$/), does: z.enum(['starts', 'ends']) }), z.strictObject({ kind: z.literal('event'), before: z.number().int().min(0).max(1_440) }), z.strictObject({ kind: z.literal('back'), after: z.number().int().min(5).max(720) }), z.strictObject({ kind: z.literal('check'), command: z.string().trim().min(1).max(2_000), folder: path, every: z.number().int().min(5).max(1_440) }), z.strictObject({ kind: z.literal('comment') }), z.discriminatedUnion('what', [z.strictObject({ kind: z.literal('computer'), what: z.literal('disk'), below: z.number().int().min(1).max(2_000) }), z.strictObject({ kind: z.literal('computer'), what: z.literal('heat'), above: z.number().int().min(40).max(100) })]),z.strictObject({ kind: z.literal('service'), service: z.string().max(60), what: z.string().max(60), every: z.number().int().min(5).max(1_440) })])
const schedule = z.strictObject({
  title: z.string().trim().min(1, 'Give it a name.').max(SCHEDULE_LIMITS.title), task: z.string().trim().min(1, 'Write what it should do.').max(SCHEDULE_LIMITS.task), when, kind, folder: path.nullable(), modelId: id, effort, permission, web: z.boolean(), into: z.enum(['new', 'same']), missed: z.enum(['run', 'skip']), research: reach.nullable().optional(), pair: pair.nullable().optional(), botId: id.nullable().optional(), remind: z.literal(true).nullable().optional(), quietly: z.literal(true).nullable().optional(), rest: z.literal(true).nullable().optional(), phone: z.literal(true).nullable().optional(),
  prompt: z.strictObject({ id, fills: z.record(z.string().max(80), z.string().max(PROMPT_LIMITS.text)) }).nullable().optional(),
  most: z.strictObject({ runs: z.number().int().min(1).max(SCHEDULE_LIMITS.mostRuns).optional(), cost: z.number().positive().max(SCHEDULE_LIMITS.mostCost).optional() }).nullable().optional(),
  begins: begins.nullable().optional(), also: z.array(begins).max(SCHEDULE_LIMITS.also).nullable().optional(),
})
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'This time does not exist.')
/** What is too long is said in plain words by the bots themselves. */
const bot = z.strictObject({
  name: z.string().max(200), line: z.string().max(1_000), character: z.string().max(20_000), modelId: id.nullable(), effort: effort.nullable(), speed: z.number().min(0.7).max(1.4).nullable(),
  tools: z.array(z.enum(BOT_TOOLS)).max(BOT_TOOLS.length), memory: z.enum(['shared', 'own']), permission, quiet: z.strictObject({ from: clock, to: clock }).nullable(), reads: z.array(z.string().max(60)).max(MOST_SERVICES),
  screen: z.enum(['names', 'picture']).nullable().optional(), never: z.array(z.string().max(80)).max(100).optional(), voiceId: z.string().min(1).max(220).nullable().optional(),
})
const oneOf = <T extends object>(all: T): z.ZodType<Extract<keyof T, string>> => z.enum(Object.keys(all) as [Extract<keyof T, string>]) as never
const picture = z.string().regex(/^[0-9a-f]{32}$/)
const wall = z.strictObject({ art: oneOf(ARTS), clear: z.union([z.literal(1), z.literal(2), z.literal(3)]), picture: picture.optional(), soft: z.boolean().optional(), moves: z.boolean().optional(), calm: z.boolean().optional() })
const theme = z.strictObject({ accent: oneOf(ACCENTS).or(z.templateLiteral(['#', z.string().regex(/^[0-9a-f]{6}$/i)])), ground: oneOf(GROUNDS), day: oneOf(GROUNDS).nullable(), wall, everywhere: z.boolean(), words: oneOf(WORDS), letters: oneOf(LETTERS).default('usual'), fades: z.boolean().default(true) })
const look = theme.omit({ words: true, letters: true }).extend({ name: z.string().trim().min(1).max(LOOK_LIMITS.name) })
export const roles = z.strictObject({ chat: id.nullable(), work: id.nullable() })
/** The engine is read over: whoever sends all settings back may have it in there, but it changes only with a profile or a trial. */
/** The memory itself says in plain words when a sentence is too long. */
const factText = z.string().max(4_000), factId = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
export const settingsOf = z.strictObject({ level: z.enum(['vibe', 'between', 'advanced']).nullable(), patience, overload: z.boolean(), modelsFolder: path, downloadsFolder: path, mainModelId: id.nullable(), smallModelId: id.nullable(), engineId: id.nullable(), engineUpdates: z.enum(['ask', 'self', 'never']), tuning: z.record(id, tuning), unloadAfterMinutes: z.number().min(0).max(1_440), roles: roles, asks: z.strictObject({ work: permission.nullable() }), browserId: id.nullable(), monthlyBudgetUsd: z.number().min(0).max(1e6).nullable(), autoCloud: z.enum(['never', 'ask', 'own']), autoLimitUsd: z.number().min(0.01, 'A limit has to be at least one cent.').max(10_000), autoModels: z.array(id).max(20), learns: z.boolean(), tries: z.boolean(), checks: z.boolean(), web: z.boolean(), remembers: z.enum(['self', 'ask', 'off']), remembersElsewhere: z.boolean(), character: z.enum(['adviser', 'plain']), language: z.enum(['en', 'de', 'fr']), stayOpen: z.boolean(), beginWith: id, thinkSeconds: z.number().int().min(5).max(3_600).nullable().or(z.literal('usual')), screenOn: z.enum(['plugged', 'always', 'never']), theme, looks: z.array(look).max(LOOK_LIMITS.most), tips: z.boolean() }).partial()
/** What happens to the files that were changed after the place the user goes back to. */
const kept = z.enum(['keep', 'undo']).optional()
/** Nothing here can hold a command, a flag or an address. */
const change = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('setting'), modelId: id, tuning: tuning.refine((t) => Object.values(t).some((v) => v !== undefined), 'Choose what to change.') }), z.strictObject({ kind: z.literal('engine'), engineId: id }), z.strictObject({ kind: z.literal('model'), modelId: id, as: z.enum(['main', 'small']) }),
])
const profileName = z.string().trim().min(1, 'Give it a name.').max(60, 'This name is too long.')
/** A little more room than a note has, so that the message about it is the app's own. */
const note = z.uuid(), mark32 = z.string().regex(/^[\da-f]{32}$/), noteText = z.string().max(NOTE_LIMITS.letters * 2)
export const schemas: Record<Method, z.ZodType> = {
  'app.info': nothing,
  'settings.get': nothing,
  'settings.set': settingsOf,
  'hardware.get': nothing.or(z.strictObject({ fresh: z.boolean().optional() })),
  'catalog.list': nothing,
  'models.installed': nothing, 'models.library': nothing, 'models.tryChat': z.strictObject({ id }),
  'models.add': z.strictObject({ path }),
  'models.remove': z.strictObject({ id, deleteFiles: z.boolean() }),
  'engines.available': nothing, 'engines.updates': nothing, 'engines.update': z.strictObject({ id, version: z.string().regex(/^b\d{3,6}$/) }), 'engines.back': z.strictObject({ id }),
  'engines.races': nothing,
  'engines.race': z.strictObject({ modelId: id }),
  'engines.told': z.strictObject({ modelId: id }),
  'engines.add': z.union([
    z.strictObject({ folder: path }),
    z.strictObject({ address: path, page: z.number().int().min(1).max(100).optional() }),
    z.strictObject({ asset: z.uuid() }),
    z.strictObject({ confirm: z.uuid() }),
    z.strictObject({ use: id, modelId: id.optional() }),
  ]),
  'downloads.list': nothing,
  'shop.front': z.strictObject({ again: z.boolean().optional() }), 'shop.news': nothing, 'shop.page': z.strictObject({ repo }),
  'shop.find': z.strictObject({ text: z.string().max(200), next: z.string().max(4_000).optional(), filters: z.strictObject({
    work: z.enum(['talk', 'code', 'pictures', 'tools', 'small']).optional(), most: z.number().positive().max(1e13).optional(), card: z.boolean().optional(), well: z.boolean().optional(), free: z.boolean().optional(), maker: z.string().max(80).optional(), language: z.string().regex(/^[a-zA-Z]{2,3}$/).optional(),
    days: z.number().int().positive().max(10_000).optional(), quant: z.string().max(20).optional(), changed: z.boolean().optional(), order: z.enum(['right', 'new', 'used', 'small']).optional(),
  }).optional() }),
  'bring.look': z.strictObject({ program: z.enum(['ollama', 'lmstudio', 'jan', 'gpt4all', 'huggingface', 'llamacpp']) }), 'bring.take': z.strictObject({ id: name.min(1), way: z.enum(['there', 'link', 'copy']) }),
  'shop.search': z.strictObject({ text: z.string().max(200), sort: z.enum(['popular', 'new']).optional() }),
  'shop.look': z.strictObject({ repo }),
  'shop.locks': z.strictObject({ repo, option: id }),
  'downloads.start': z.strictObject({ modelId: id.optional(), engineId: id.optional(), shop: z.strictObject({ repo, option: id, engineId: id.optional(), revision: z.string().regex(/^[0-9a-f]{40}$/).optional() }).optional() }).refine((v) => [v.modelId, v.engineId, v.shop].filter(Boolean).length === 1, 'Choose one model or one engine.'),
  'downloads.pause': z.strictObject({ id }),
  'downloads.resume': z.strictObject({ id }),
  'downloads.cancel': z.strictObject({ id }),
  'cards.get': nothing,
  'cards.sections': z.strictObject({ modelId: id }),
  'cards.test': z.strictObject({ modelId: id, areas: z.array(z.enum(CARD_AREAS)).min(1).max(CARD_AREAS.length) }),
  'cards.stop': nothing,
  'cards.grade': z.strictObject({ sessionId: id, stars: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]) }),
  'cards.forget': z.strictObject({ modelId: id.optional() }),
  'strong.offer': z.strictObject({ explain: z.boolean().optional() }), 'strong.later': nothing,
  'tips.next': z.strictObject({ used: z.array(z.string().max(40)).max(100), keys: z.strictObject({ glance: z.boolean(), words: z.boolean() }), quiet: z.boolean(), news: z.array(z.strictObject({ id: z.string().max(300), name: z.string().max(300), text: z.string().max(1_000), repo: z.string().max(300) })).max(20).optional() }), 'tips.away': z.strictObject({ id: z.string().max(320) }),
  'learned.get': nothing, 'learned.forget': nothing, 'learned.again': nothing,
  'tuning.suggest': z.strictObject({ patience }),
  'tuning.fit': z.strictObject({ modelId: id, contextTokens: tokens.optional(), effort: effort.optional() }),
  'tuning.locks': z.strictObject({ modelId: id }),
  'engine.status': nothing,
  'engine.start': z.strictObject({ modelId: id, contextTokens: tokens.optional() }),
  'engine.stop': nothing,
  'engine.carryOn': z.strictObject({ modelId: id }),
  'engine.measure': z.strictObject({ modelId: id }),
  'phones.status': nothing,
  'phones.open': z.strictObject({ address: z.ipv4() }),
  'phones.close': nothing,
  'phones.pair': nothing,
  'phones.pair.cancel': nothing,
  'phones.admit': z.strictObject({ id, yes: z.boolean() }),
  'phones.remove': z.strictObject({ id }),
  'phones.waiting': nothing,
  'phones.go': z.strictObject({ id }),
  'phones.drop': z.strictObject({ id }),
  'sessions.list': nothing,
  'sessions.create': z.strictObject({ kind, folder: path.optional(), modelId: id.optional(), botId: id.optional(), unkept: z.literal(true).optional() }),
  'sessions.update': z.strictObject({ id, kind: z.literal('work').optional(), botId: id.optional(), title: z.string().max(400).optional(), modelId: id.optional(), effort: effort.optional(), contextTokens: tokens.optional(), permission: permission.optional(), folder: path.nullable().optional(), web: z.boolean().optional(), services: z.array(z.string().max(40)).max(MOST_SERVICES).optional(), planning: z.boolean().optional(), auto: z.strictObject({ model: z.boolean().optional(), effort: z.boolean().optional() }).optional(), pair: pair.nullable().optional(), wall: wall.nullable().optional() }),
  'sessions.delete': z.strictObject({ id }),
  'sessions.messages': z.strictObject({ id }),
  'chat.send': z.strictObject({ sessionId: id, text: z.string().max(4_000_000), files, to: half, until: z.strictObject({ check: z.string().trim().min(1, 'Write what has to pass first.').max(UNTIL_LIMITS.check).optional(), asked: z.literal(true).optional(), rounds: z.number().int().min(1).max(UNTIL_LIMITS.rounds), minutes: z.number().int().min(1).max(UNTIL_LIMITS.minutes) }).refine((u) => u.check || u.asked, 'Write what has to pass first.').optional() }),
  'project.checks': z.strictObject({ sessionId: id }), 'project.changes': z.strictObject({ sessionId: id }), 'project.change': z.strictObject({ sessionId: id, path }),   'tries.offer': z.strictObject({ sessionId: id }), 'tries.start': z.strictObject({ sessionId: id, text: z.string().trim().min(1).max(100_000), models: z.tuple([id, id]) }), 'tries.get': z.strictObject({ sessionId: id }), 'tries.go': z.strictObject({ id }), 'tries.stop': z.strictObject({ id }),
  'tries.take': z.strictObject({ id, sessionId: id }), 'tries.end': z.strictObject({ id, sure: z.array(z.strictObject({ files: z.number().int().min(0), commits: z.number().int().min(0) })).length(2) }),
  'sessions.mark': z.strictObject({ id, pinned: z.boolean().optional(), archived: z.boolean().optional(), labels: z.array(z.string().trim().min(1).max(LABEL_LIMITS.letters)).max(LABEL_LIMITS.each).optional() }),
  'whole.write': z.strictObject({ path, files: z.boolean() }), 'whole.read': z.strictObject({ path }), 'whole.take': z.strictObject({ token: z.uuid(), parts: z.array(z.enum(WHOLE_PARTS)).min(1).max(WHOLE_PARTS.length) }), 'whole.drop': z.strictObject({ token: z.uuid() }),
  'chats.read': z.strictObject({ path }), 'chats.take': z.strictObject({ token: z.uuid(), ids: z.array(id).max(20_000).optional() }), 'chats.write': z.strictObject({ path, as: z.enum(['text', 'file']), ids: z.array(id).min(1).max(20_000).optional() }), 'chats.translate': z.strictObject({ sessionId: id, messageId: id, to: z.string().max(8).refine((x) => Object.hasOwn(VOICE_LANGUAGES, x)), part: z.number().int().min(0).max(1_000) }), 'chats.paper': z.strictObject({ sessionId: id, messageId: id.optional(), as: z.enum(['docx', 'pdf']) }),
  'both.offer': z.strictObject({ sessionId: id }), 'both.ask': z.strictObject({ sessionId: id, text: z.string().trim().min(1).max(100_000), models: z.tuple([id, id]) }), 'both.get': z.strictObject({ sessionId: id }), 'both.stop': z.strictObject({ sessionId: id }), 'both.take': z.strictObject({ sessionId: id, side: z.union([z.literal(0), z.literal(1)]) }), 'both.drop': z.strictObject({ sessionId: id }),
  'draw.model.part': z.strictObject({ id, role: id, path: z.string().min(1).max(4_000) }),
  'draw.models.open': z.strictObject({ id, fileId: id.optional() }),
  'draw.models.look': z.strictObject({ id }),
  'draw.loras.open': z.strictObject({ id: z.string().max(300), fileId: id.optional() }),
  'draw.models.page': z.strictObject({ text: z.string().max(100), next: id.optional() }),
  'draw.loras.page': z.strictObject({ modelId: id, text: z.string().max(100), sort: z.enum(['downloads', 'createdAt', 'likes']).optional(), next: id.optional() }),
  'draw.model.needs': z.strictObject({ id, width: z.number().int().min(DRAW_LIMITS.side[0]).max(DRAW_LIMITS.side[1]), height: z.number().int().min(DRAW_LIMITS.side[0]).max(DRAW_LIMITS.side[1]) }),
  'draw.model.wording': z.strictObject({ id, asks: z.enum(['tags', 'sentences']).nullable() }),
  'draw.program.update': nothing,
  'shop.card': z.strictObject({ sessionId: id, callId: id, id: z.string().min(1).max(300) }),
  'shop.card.open': z.strictObject({ sessionId: id, callId: id, id: z.string().min(1).max(300) }),
  'shop.card.get': z.strictObject({ sessionId: id, callId: id, id: z.string().min(1).max(300) }),
  'shop.card.draw': z.strictObject({ sessionId: id, callId: id, id: z.string().min(1).max(300) }),
  'draw.get': nothing, 'draw.fetch': z.strictObject({ modelId: id, fileId: id.optional() }), 'draw.pause': z.strictObject({ on: z.boolean() }), 'draw.cancel': nothing, 'draw.update': nothing, 'draw.stop': nothing, 'draw.remove': z.strictObject({ id }), 'draw.give': z.strictObject({ fileId: id, sessionId: id }),
  'draw.lora': z.strictObject({ path: z.string().min(1).max(4_000) }), 'draw.loras.find': z.strictObject({ kind: id, text: z.string().max(100) }), 'draw.loras.look': z.strictObject({ id: z.string().max(300) }), 'draw.loras.get': z.strictObject({ id: z.string().max(300), fileId: id.optional() }), 'draw.lora.remove': z.strictObject({ id }), 'draw.model': z.strictObject({ path: z.string().min(1).max(4_000) }), 'draw.model.remove': z.strictObject({ id }),
  'draw.make': z.strictObject({ count: pictures, wish: drawWish }), 'draw.say': z.strictObject({ sessionId: id, count: pictures, wish: drawWish }),
  'notes.list': nothing, 'notes.models': nothing, 'notes.get': z.strictObject({ id: note }), 'notes.write': z.strictObject({ id: note.optional(), text: noteText, mark: mark32.optional() }).refine((n) => n.id === undefined || n.mark !== undefined, 'Look at the note again first.'), 'notes.pin': z.strictObject({ id: note, pinned: z.boolean() }), 'notes.find': z.strictObject({ text: z.string().trim().min(1).max(200) }),
  'notes.past': z.strictObject({ id: note }), 'notes.old': z.strictObject({ id: note, n: z.number().int().positive() }), 'notes.restore': z.strictObject({ id: note, n: z.number().int().positive(), mark: mark32 }), 'notes.remove': z.strictObject({ id: note }), 'notes.back': z.strictObject({ id: note }),
  'notes.from': z.strictObject({ sessionId: id, messageId: id, id: note.optional() }), 'notes.file': z.strictObject({ id: note, sessionId: id }), 'notes.stop': z.strictObject({ id: note }), 'notes.take': z.strictObject({ id: note, piece: z.string().max(40).optional() }), 'notes.leave': z.strictObject({ id: note, piece: z.string().max(40).optional() }),
  'notes.help': z.strictObject({ id: note, mark: mark32, ask: z.string().trim().min(1).max(NOTE_LIMITS.ask), modelId: id, part: z.strictObject({ from: z.number().int().min(0).max(NOTE_LIMITS.letters), to: z.number().int().min(0).max(NOTE_LIMITS.letters) }).optional() }),
  'collections.list': nothing, 'collections.save': z.strictObject({ id: id.optional(), name: z.string().trim().min(1).max(COLLECTION_LIMITS.name), words: z.string().max(COLLECTION_LIMITS.words) }), 'collections.remove': z.strictObject({ id }), 'collections.add': z.strictObject({ id, path }), 'collections.drop': z.strictObject({ id, fileId: id }), 'collections.begin': z.strictObject({ id }), 'collections.put': z.strictObject({ sessionId: id, id: id.nullable() }),
  'local.get': nothing, 'local.set': z.strictObject({ on: z.boolean().optional(), port: z.number().int().min(1_024, 'Choose a number from 1024 on.').max(65_535).optional() }), 'local.key': nothing,
  'day.get': z.strictObject({ fresh: z.boolean().optional() }), 'day.add': z.strictObject({ address: z.string().trim().min(1).max(4_000), name: z.string().trim().max(DAY_LIMITS.name).optional() }), 'day.remove': z.strictObject({ id }), 'day.place': z.strictObject({ place: z.string().trim().max(DAY_LIMITS.place).nullable() }), 'day.words': nothing,
  'more.get': z.strictObject({ sessionId: id }), 'more.add': z.strictObject({ sessionId: id, text: z.string().trim().min(1).max(MORE_LIMITS.letters) }), 'more.take': z.strictObject({ sessionId: id, id }), 'more.send': z.strictObject({ sessionId: id }),
  'kept.data': z.strictObject({ id }), 'kept.clear': z.strictObject({ id }), 'kept.list': nothing, 'kept.add': z.strictObject({ sessionId: id, id, version: z.number().int().min(0).max(100_000), name: z.string().trim().min(1).max(KEPT_LIMITS.name).optional() }), 'kept.open': z.strictObject({ id }), 'kept.rename': z.strictObject({ id, name: z.string().trim().min(1).max(KEPT_LIMITS.name) }), 'kept.remove': z.strictObject({ id }),
  'night.get': nothing, 'night.add': z.strictObject({ text: z.string().trim().min(1).max(NIGHT_LIMITS.text), kind, folder: path.optional(), modelId: id.optional() }), 'night.change': z.strictObject({ id, text: z.string().trim().min(1).max(NIGHT_LIMITS.text).optional(), to: z.number().int().min(0).max(NIGHT_LIMITS.jobs).optional() }), 'night.remove': z.strictObject({ id }),
  'night.start': z.strictObject({ quiet: z.boolean(), until: z.iso.datetime().optional() }), 'night.stop': z.strictObject({ now: z.boolean().optional() }),
  'made.list': z.strictObject({ sessionId: id }), 'made.get': z.strictObject({ sessionId: id, id, version: z.number().int().min(0).max(100_000) }), 'made.try': z.strictObject({ sessionId: id, id, version: z.number().int().min(0).max(100_000) }),
  'prompts.list': nothing, 'prompts.save': z.strictObject({ id: z.string().min(1).max(60).optional(), name: z.string().trim().min(1).max(PROMPT_LIMITS.name), text: z.string().trim().min(1).max(PROMPT_LIMITS.text) }), 'prompts.remove': z.strictObject({ id: z.string().min(1).max(60) }),
  'project.starts': z.strictObject({ sessionId: id }), 'project.start': z.strictObject({ sessionId: id, command: z.string().min(1).max(500) }),
  'project.folder': z.strictObject({ sessionId: id, path: z.string().max(4_000) }), 'project.read': z.strictObject({ sessionId: id, path }), 'project.write': z.strictObject({ sessionId: id, path, mark: z.string().max(64), text: z.string().max(1_000_000) }), 'project.where': z.strictObject({ sessionId: id, names: z.array(path).max(100) }),
  'project.prompts': z.strictObject({ sessionId: id }), 'project.names': z.strictObject({ sessionId: id, words: z.string().max(100) }), 'project.proven': z.strictObject({ sessionId: id }), 'project.look': z.strictObject({ sessionId: id }), 'project.name': z.strictObject({ sessionId: id }), 'project.branches': z.strictObject({ sessionId: id }),
  'project.save': z.strictObject({ sessionId: id, title: z.string().trim().min(1).max(2_000), also: z.array(path).max(200).optional(), person: z.strictObject({ name: z.string().trim().min(1).max(100), mail: z.string().trim().regex(/^[^\s@<>]+@[^\s@<>]+$/).max(200) }).optional() }),
  'project.branch': z.strictObject({ sessionId: id, name: z.string().min(1).max(200), make: z.boolean().optional() }), 'project.return': z.strictObject({ sessionId: id, taken: id }),
  'project.history': z.strictObject({ sessionId: id, after: z.string().regex(/^[0-9a-f]{40,64}\.\d{1,7}$/).optional() }), 'project.commit': z.strictObject({ sessionId: id, id: commit, path: path.optional() }), 'project.revert': z.strictObject({ sessionId: id, id: commit }), 'project.line': z.strictObject({ sessionId: id, path, line: z.number().int().min(1).max(10_000_000) }),
  'project.remote': z.strictObject({ sessionId: id }), 'project.fetch': z.strictObject({ sessionId: id }), 'project.take': z.strictObject({ sessionId: id }), 'project.send': z.strictObject({ sessionId: id, head: commit, anyway: z.boolean().optional() }),
  'project.todos': z.strictObject({ sessionId: id }), 'project.tests': z.strictObject({ sessionId: id }),
  'copy.left': z.strictObject({ sessionId: id }), 'copy.clear': z.strictObject({ sessionId: id, folder: path, sure: z.strictObject({ files: z.number().int().min(0), commits: z.number().int().min(0) }) }),
  'project.find': z.strictObject({ sessionId: id, words: z.string().max(200) }), 'project.replace': z.strictObject({ sessionId: id, words: z.string().min(1).max(200), to: z.string().max(2_000), only: z.array(z.strictObject({ path, mark: z.string().max(64), at: z.array(z.strictObject({ line: z.number().int().min(1), col: z.number().int().min(1) })).min(1).max(1_000).optional() })).min(1).max(1_000) }),
  'project.uses': z.strictObject({ sessionId: id, name: z.string().min(1).max(200), path: path.optional(), line: z.number().int().min(1).optional(), code: z.boolean().optional() }),
  'project.rename': z.strictObject({ sessionId: id, name: z.string().min(1).max(200), to: z.string().min(1).max(200), from: useAt.optional(), marks: z.record(path, z.string().max(64)), without: z.array(useAt).max(2_000).optional(), sure: z.boolean().optional() }), 'project.conflicts': z.strictObject({ sessionId: id }), 'project.settle': z.strictObject({ sessionId: id, path, mark: z.string().max(100), place: z.string().max(40).optional(), do: z.enum(['mine', 'theirs', 'both', 'done']) }), 'project.unsettle': z.strictObject({ sessionId: id, path }), 'project.finish': z.strictObject({ sessionId: id, do: z.enum(['go on', 'give up']) }),
  'project.piece': z.strictObject({ sessionId: id, path, mark: z.string().max(64), piece: z.string().max(40).optional(), do: z.enum(['back', 'keep', 'unkeep']) }),
  'sessions.search': z.strictObject({ text: z.string().max(400) }),
  'auto.choose': z.strictObject({ sessionId: id, modelId: id, stay: z.boolean().optional() }),
  'chat.again': z.strictObject({ sessionId: id, to: half }), 'chat.pick': z.strictObject({ sessionId: id, messageId: id, was: id }),
  'sessions.rewind': z.strictObject({ id, messageId: id, files: kept }),
  'sessions.return': z.strictObject({ id }),
  'sessions.fork': z.strictObject({ id, messageId: id }),
  'chat.edit': z.strictObject({ sessionId: id, messageId: id, text: z.string().max(4_000_000), keep: z.array(z.uuid()).max(FILE_LIMITS.perMessage).optional(), files: kept, to: half }),
  'sessions.shorten': z.strictObject({ id }),
  'sessions.fresh': z.strictObject({ id }),
  'files.begin': z.strictObject({ sessionId: id, name: z.string().min(1).max(500), bytes: z.number().int().min(1).max(FILE_LIMITS.bytes, 'This file is too large. 100 MB is the most.'), sha256: z.string().regex(/^[0-9a-f]{64}$/), smallOf: z.uuid().optional() }),
  'files.piece': z.strictObject({ id: z.uuid(), at: z.number().int().min(0), data: z.string().min(1).max(Math.ceil(FILE_LIMITS.piece / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/) }),
  'files.end': z.strictObject({ id: z.uuid() }),
  'files.drop': z.strictObject({ id: z.uuid() }), 'files.hold': z.strictObject({ id: z.uuid(), on: z.boolean() }),
  'files.read': z.strictObject({ id: z.uuid(), at: z.number().int().min(0), small: z.literal(true).optional() }),
  'files.look': z.strictObject({ id: z.uuid() }),
  'files.save': z.strictObject({ id: z.uuid(), path }),
  'files.open': z.strictObject({ id: z.uuid() }),
  'files.offer': z.strictObject({ id: z.uuid() }),
  'chat.stop': z.strictObject({ sessionId: id }),
  'chat.choose': z.strictObject({ sessionId: id, callId: id, answers: z.array(z.strictObject({ picks: z.array(z.number().int().min(0).max(9)).max(10), words: z.string().max(2_000).optional() })).max(4).nullable() }),
  'tools.answer': z.strictObject({ bot: bot.optional(), sessionId: id, callId: id, decision: z.enum(['once', 'always', 'no']), note: z.string().max(4_000).optional(), schedule: schedule.optional(), research: z.strictObject({ task, size: reach }).optional(), command: z.string().trim().min(1).max(20_000).optional(), hand: id.optional() }).refine((a) => !a.command || a.decision !== 'no', 'A changed command needs a yes.'),
  'exam.get': nothing, 'exam.start': z.strictObject({ modelId: id }), 'exam.stop': nothing,
  'accounts.get': nothing, 'accounts.exam': z.strictObject({ modelId: id }), 'accounts.stop': nothing, 'accounts.forget': z.strictObject({ key: z.string().min(1).max(600) }), 'programs.look': nothing, 'programs.turn': z.strictObject({ name: z.string().regex(/^[a-z0-9][\w-]{0,30}$/i), on: z.boolean() }),
  'accounts.back': z.strictObject({ sessionId: id, callId: id }),
  'github.login': z.union([z.strictObject({ way: z.enum(['none', 'gh']) }), z.strictObject({ way: z.literal('key'), key: z.string().min(1).max(400) }), z.strictObject({ way: z.literal('code'), publish: z.boolean() })]),
  'memory.list': nothing,
  'memory.add': z.strictObject({ text: factText, folder: path.nullable().optional(), bot: z.string().max(100).optional() }),
  'memory.change': z.strictObject({ id: factId, text: factText.optional(), folder: path.nullable().optional(), away: z.boolean().optional() }),
  'memory.keep': z.strictObject({ id: factId }),
  'memory.forget': z.strictObject({ ids: z.array(factId).min(1).max(1_000) }),
  'memory.back': z.strictObject({ ids: z.array(factId).min(1).max(1_000) }),
  'asked.check': z.strictObject({ sessionId: id, messageId: id.optional(), files: z.array(z.string().max(4_000)).max(10).optional(), text: z.string().max(100_000).optional() }), 'asked.list': z.strictObject({ sessionId: id }), 'asked.stop': z.strictObject({ id }),
  'steer.list': z.strictObject({ sessionId: id.optional() }), 'steer.back': z.strictObject({ id }),
  'did.list': z.strictObject({ before: z.string().max(40).optional(), most: z.number().int().min(1).max(200).optional(), sessionId: id.optional() }), 'did.back': z.strictObject({ id: z.string().max(200) }),
  'rewrite.begin': z.strictObject({ text: z.string().max(12_000, 'That is too much at once. Mark a shorter piece.'), way: z.enum(['better', 'shorter', 'friendlier', 'formal', 'translate', 'explain', 'own']), wish: z.string().max(500).optional(), to: z.string().max(60).optional() }), 'rewrite.stop': z.strictObject({ id }),
  'mine.find': z.strictObject({ words: z.string().max(400), kinds: z.array(z.enum(['chat', 'note', 'file', 'memory', 'followed'])).max(5).optional(), most: z.number().int().min(1).max(100).optional() }), 'mine.kinds': nothing,
  'listen.make': z.strictObject({ sessionId: id, messageId: id }), 'listen.list': z.strictObject({ sessionId: id }), 'listen.stop': z.strictObject({ sessionId: id, messageId: id }),
  'rehearse.begin': z.strictObject({ files: z.array(z.string().max(4_000)).max(5).optional(), text: z.string().max(100_000).optional(), minutes: z.number().min(1).max(600).optional(), sessionId: id.optional() }),
  'rehearse.again': z.strictObject({ id }),
  'rehearse.said': z.strictObject({ id, text: z.string().max(20_000), seconds: z.number().min(0).max(36_000) }), 'rehearse.end': z.strictObject({ id }), 'rehearse.list': nothing, 'rehearse.remove': z.strictObject({ id }), 'rehearse.stop': z.strictObject({ id }),
  'news.list': z.strictObject({ before: z.string().max(40).optional(), most: z.number().int().min(1).max(300).optional() }),
  'news.seen': z.strictObject({ ids: z.union([z.literal('all'), z.array(id).max(300)]) }), 'news.remove': z.strictObject({ ids: z.array(id).max(300) }),
  'news.open': z.strictObject({ sessionId: id.nullable(), on: z.enum(['window', 'phone']).optional() }),
  'quiet.get': nothing, 'quiet.set': z.strictObject({ until: z.string().max(40).nullable(), lets: z.enum(['nothing', 'asks']).optional() }),
  'lookback.facts': z.strictObject({ from: z.string().max(10), to: z.string().max(10) }), 'lookback.page': lookWish, 'lookback.paper': lookWish.extend({ as: z.enum(['pdf', 'docx']) }),
  'follow.list': z.strictObject({ botId: id.optional() }), 'follow.add': z.strictObject({ botId: id, title: z.string().max(400), due: z.string().max(40).nullable().optional(), state: z.enum(['asks', 'on', 'done']).optional() }),
  'follow.change': z.strictObject({ id, title: z.string().max(400).optional(), due: z.string().max(40).nullable().optional(), next: z.string().max(1_000).optional(), quiet: z.boolean().optional(), less: z.boolean().optional(), state: z.enum(['asks', 'on', 'done']).optional(), botId: id.optional() }), 'follow.remove': z.strictObject({ id }),
  'follow.source.add': z.strictObject({ id, kind: z.enum(['mail', 'event', 'chat', 'file', 'note', 'page', 'words']), ref: z.string().max(4_000), title: z.string().max(400).optional(), role: z.enum(['asks', 'work', 'about']).optional(), text: z.string().max(FOLLOW_LIMITS.words).optional() }), 'follow.source.remove': z.strictObject({ id, sourceId: id }),
  'follow.point.add': z.strictObject({ id, text: z.string().max(1_000), quote: z.string().max(2_000).optional(), source: id.nullable().optional() }), 'follow.point.set': z.strictObject({ id, pointId: id, state: z.enum(['open', 'there', 'missing', 'unsure', 'done']).optional(), text: z.string().max(1_000).optional() }), 'follow.point.remove': z.strictObject({ id, pointId: id }),
  'follow.tell': z.strictObject({ sessionId: id, botId: id, id: id.optional(), words: z.string().max(4_000).optional() }), 'follow.look': z.strictObject({ id }), 'follow.source.read': z.strictObject({ id, sourceId: id }), 'follow.heard': z.strictObject({ id, words: z.string().min(1).max(4_000), sessionId: id.optional() }), 'follow.stop': z.strictObject({ id }), 'follow.go': z.strictObject({ id }),
  'bots.list': nothing, 'bots.ready': z.strictObject({ botId: id }), 'bots.add': bot, 'bots.change': bot.partial().extend({ id }), 'bots.copy': z.strictObject({ id }), 'bots.turn': z.strictObject({ id, on: z.boolean(), mark: z.string().max(64) }), 'bots.remove': z.strictObject({ id }),
  'bots.screen.get': z.strictObject({ botId: id }), 'bots.screen.pause': z.strictObject({ minutes: z.number().int().min(0).max(525_600) }), 'bots.screen.forget': z.strictObject({ botId: id, id: id.optional() }),
  'bots.save': z.strictObject({ id, path, with: z.boolean().optional() }), 'bots.load': z.strictObject({ path, with: z.boolean().optional() }),
  'schedules.list': nothing,
  'schedules.add': schedule,
  'schedules.change': schedule.partial().extend({ id, on: z.boolean().optional() }),
  'schedules.remove': z.strictObject({ id }),
  'schedules.sheet': z.strictObject({ id, text: z.string().max(SCHEDULE_LIMITS.sheet) }),
  'schedules.run': z.strictObject({ id }),
  'schedules.did': z.strictObject({ since: z.iso.datetime() }),
  'schedules.log': z.strictObject({ id, before: z.string().max(40).optional() }),
  'schedules.advice': z.strictObject({ kind, folder: z.boolean().optional(), work: z.enum(['chat', 'code', 'reasoning', 'long-reading', 'small-jobs', 'pictures', 'tools', 'writing']).optional(), hard: z.boolean().optional(), beside: id.optional() }),
  'folders.look': z.strictObject({ folder: path }),
  'permissions.list': nothing,
  'permissions.forget': z.strictObject({ folder: path, key: z.string().min(1).max(4_000) }),
  'sessions.context': z.strictObject({ id }),
  'changes.list': z.strictObject({ sessionId: id, messageId: id }),
  'changes.undo': z.strictObject({ sessionId: id, messageId: id }),
  'changes.redo': z.strictObject({ sessionId: id, messageId: id }),
  'connections.providers': nothing,
  'connections.list': nothing,
  'connections.look': nothing,
  'connections.join': z.strictObject({ line: z.string().max(512) }),
  'connections.add': z.strictObject({ kind: z.enum(['ollama', 'ollama-cloud', 'openrouter', 'anthropic', 'openai', 'deepseek', 'mistral', 'custom', 'company']), name: name.optional(), address: path.optional(), key: key.optional(), free: z.boolean().optional() }),
  'connections.update': z.strictObject({ id, name: name.optional(), address: path.optional(), key: key.optional(), free: z.boolean().optional() }),
  'connections.remove': z.strictObject({ id }),
  'connections.refresh': z.strictObject({ id }),
  'groups.save': z.strictObject({ id: id.optional(), name, way: z.enum(['turns', 'order']), waits: z.boolean(), members: z.array(id).max(100) }),
  'groups.remove': z.strictObject({ id }),
  'groups.wake': z.strictObject({ id, modelId: id }),
  'connections.models': z.strictObject({ id }),
  'ollama.offers': z.strictObject({ id }),
  'ollama.get': z.strictObject({ id, name: ollamaName }),
  'ollama.stop': z.strictObject({ id, name: ollamaName }),
  'ollama.drop': z.strictObject({ id, name: ollamaName }),
  'connections.choose': z.strictObject({ modelId: id, shown: z.boolean().optional(), price: z.strictObject({ input: usd, cached: usd, output: usd }).nullable().optional(), contextMax: tokens.nullable().optional() }),
  'spending.month': nothing,
  'plan.files': z.strictObject({ sessionId: id }),
  'plan.read': z.strictObject({ sessionId: id, path, known: z.string().max(64).optional() }),
  'plan.tick': z.strictObject({ sessionId: id, path, mark: z.string().max(64), line: z.number().int().min(1).max(1_000_000), done: z.boolean() }),
  'plan.save': z.strictObject({ sessionId: id, path, mark: z.string().max(64), text: z.string().max(1_000_000) }),
  'project.offer': z.strictObject({ sessionId: id }), 'project.notes': z.strictObject({ sessionId: id, write: z.boolean() }), 'review.start': z.strictObject({ sessionId: id }),
  'skills.list': z.strictObject({ sessionId: id.optional() }), 'skills.read': z.strictObject({ sessionId: id.optional(), id, from: z.enum(['project', 'app']) }), 'skills.set': z.strictObject({ sessionId: id.optional(), id, from: z.enum(['project', 'app']), on: z.boolean(), mark: z.string().max(64) }),
  'copy.offer': z.strictObject({ sessionId: id }), 'copy.make': z.strictObject({ sessionId: id, path: path.optional() }), 'copy.get': z.strictObject({ sessionId: id }), 'copy.take': z.strictObject({ sessionId: id }),
  'copy.drop': z.strictObject({ sessionId: id, sure: z.strictObject({ files: z.number().int().min(0), commits: z.number().int().min(0) }) }),
  'work.get': z.strictObject({ sessionId: id }),
  'work.change': z.discriminatedUnion('do', [
    z.strictObject({ sessionId: id, do: z.literal('add'), title: taskTitle }), z.strictObject({ sessionId: id, do: z.literal('words'), id: taskId, title: taskTitle }), z.strictObject({ sessionId: id, do: z.literal('move'), id: taskId, to: z.number().int().min(1).max(10_000) }),
    z.strictObject({ sessionId: id, do: z.literal('skip'), id: taskId }), z.strictObject({ sessionId: id, do: z.literal('back'), id: taskId }), z.strictObject({ sessionId: id, do: z.literal('stop'), on: z.boolean() }), z.strictObject({ sessionId: id, do: z.literal('close') }),
  ]),
  'plan.run': z.strictObject({ sessionId: id }), 'plan.go': z.strictObject({ sessionId: id }), 'plan.pause': z.strictObject({ sessionId: id }),
  'plan.start': z.strictObject({ sessionId: id, path, mark: z.string().max(64), light: id.nullable().optional(), haste: z.enum(['gentle', 'normal', 'fast']).optional() }),
  'plan.how': z.strictObject({ sessionId: id, light: id.nullable().optional(), haste: z.enum(['gentle', 'normal', 'fast']).optional() }), 'plan.helpers': z.strictObject({ sessionId: id }),
  'plan.task': z.strictObject({ sessionId: id, key: z.string().min(1).max(20_000), do: z.enum(['skip', 'redo', 'right']), note: z.string().max(2_000).optional() }),
  'plan.insert': z.strictObject({ sessionId: id, name: z.string().max(400), text: z.string().max(1_000_000) }),
  'plan.gaps': z.strictObject({ sessionId: id, path, mark: z.string().max(64) }),
  'plan.field': z.strictObject({ sessionId: id, path, mark: z.string().max(64), line: z.number().int().min(1).max(1_000_000), field: z.enum(['files', 'check', 'who']), value: z.string().trim().min(1).max(2_000) }),
  'runs.list': z.strictObject({ sessionId: id }),
  'runs.answer': z.strictObject({ sessionId: id, id, text: z.string().max(10_000) }),
  'runs.stop': z.strictObject({ sessionId: id, id }),
  'terminals.list': nothing,
  'terminals.open': z.strictObject({ folder: path.optional(), columns: size, rows: size }),
  'terminals.write': z.strictObject({ id, data: z.string().max(1_000_000) }),
  'terminals.resize': z.strictObject({ id, columns: size, rows: size }),
  'terminals.read': z.strictObject({ id }),
  'terminals.close': z.strictObject({ id }),
  ...voiceSchemas, ...talkSchemas, ...setupSchemas,
  'control.status': nothing,
  'control.resume': nothing,
  'control.browser.open': nothing,
  'control.browser.outside': z.strictObject({ url: z.string().max(4_000).regex(/^https?:\/\//i).optional() }),
  'control.browser.choose': z.strictObject({ id }),
  'control.browser.forget': nothing,
  'team.look': z.strictObject({ folder: path }),
  'team.start': z.strictObject({ ...joining, team: name.min(1) }),
  'team.join': z.strictObject({ ...joining, link: z.string().min(1).max(4_000) }),
  'team.read': z.strictObject({ link: z.string().min(1).max(4_000) }),
  'team.invite': z.strictObject({ folder: path, role: guest }),
  'team.leave': z.strictObject({ folder: path, anyway: z.boolean().optional() }),
  'team.role': z.strictObject({ folder: path, person: hex(32), role: guest.nullable() }),
  'team.sync': z.strictObject({ folder: path }),
  'team.set': z.strictObject({ folder: path, code: z.boolean().optional(), command: z.string().max(2_000).optional() }),
  'team.agree': z.strictObject({ sessionId: id, proposal: hex(32) }),
  'team.goOn': z.strictObject({ sessionId: id, key: hex(32) }),
  'team.test': z.strictObject({ folder: path, card: hex(16), sessionId: id, command: z.string().min(1).max(2_000) }),
  'team.test.stop': z.strictObject({ folder: path }),
  'team.finish': z.strictObject({ sessionId: id }),
  'team.share': z.strictObject({ sessionId: id, on: z.boolean() }),
  'team.chat': z.strictObject({ folder: path, person: hex(32), card: hex(16) }),
  'team.branch': z.strictObject({ folder: path, name: z.string().min(1).max(200) }),
  'web.picture': z.strictObject({ id: z.uuid() }),
  'web.tile': z.strictObject({ z: z.number().int().min(0).max(19), x: z.number().int().min(0), y: z.number().int().min(0), load: z.literal(true).optional() }).refine((t) => t.x < 2 ** t.z && t.y < 2 ** t.z, 'There is no such piece of the map.'),
  'web.status': nothing,
  'web.set': z.strictObject({ service: name.min(1), on: z.boolean().optional(), key: key.optional(), address: path.optional() }),
  'web.try': z.strictObject({ service: name.min(1), key: key.optional(), address: path.optional(), bare: z.literal(true).optional() }),
  'services.add': z.strictObject({ name: z.string().max(100), address: path, key: z.string().max(4_000).optional() }), 'services.pick': z.strictObject({ service: name.min(1), actions: z.array(z.strictObject({ name: z.string().min(1).max(128), reads: z.boolean() })).max(8) }),
  'live.want': z.strictObject({ parts: z.array(z.strictObject({ id: sideFields.id, name: z.string().max(SIDE_LIMITS.name), show: showLive, warnAt: z.number().optional() })).max(SIDE_LIMITS.parts) }),
  'side.tell': z.strictObject({ sessionId: name.min(1), parts: z.array(sidePart).max(SIDE_LIMITS.parts) }),
  'work.here': z.strictObject({ sessionId: name.min(1) }),
  'work.watch': z.strictObject({ sessionId: name.min(1).nullable() }),
  'services.list': nothing, 'services.glance': nothing, 'services.key': z.strictObject({ service: name.min(1), key: z.string().min(1).max(2_000), address: z.string().max(500).optional(), user: z.string().max(100).optional(), client: z.string().max(500).optional(), secret: z.string().max(500).optional() }), 'services.signIn': z.strictObject({ service: name.min(1), client: z.string().max(300).optional(), secret: z.string().max(300).optional() }), 'services.stop': nothing, 'services.draft': z.strictObject({ to: z.string().max(2_000).optional(), subject: z.string().max(900), text: z.string().min(1).max(200_000), answers: z.strictObject({ service: z.string().max(40), item: z.string().min(1).max(1_100) }).optional() }), 'services.keep': z.strictObject({ service: z.enum(['google-calendar', 'outlook-calendar', 'google-files', 'notion']), title: z.string().trim().min(1).max(900), text: z.string().max(200_000), start: z.string().max(40).optional(), end: z.string().max(40).optional() }), 'services.leave': z.strictObject({ service: name.min(1) }), 'services.test': z.strictObject({ service: name.min(1) }),
  'web.signIn': z.strictObject({ service: name.min(1) }), 'web.signIn.stop': nothing,
  'web.empty': nothing,
  'research.estimate': z.strictObject({ sessionId: id.optional(), modelId: id.optional(), effort: effort.optional() }),
  'research.start': z.strictObject({ sessionId: id, task, size: reach, alone: z.boolean().optional() }),
  'research.answer': z.strictObject({ sessionId: id, answers: z.array(z.string().max(4_000)).max(3) }),
  'research.plan': z.strictObject({ sessionId: id, questions: z.array(z.string().trim().min(1).max(500)).min(1).max(10) }),
  'research.say': z.strictObject({ sessionId: id, text: z.string().trim().min(1).max(4_000) }),
  'research.goOn': z.strictObject({ sessionId: id }),
  'research.finish': z.strictObject({ sessionId: id }),
  'research.save': z.strictObject({ sessionId: id, messageId: id, as: z.enum(['pdf', 'docx', 'html', 'md']) }),
  'pair.offers': z.strictObject({ modelId: id }),
  'pair.spent': z.strictObject({ sessionId: id }),
  'profiles.list': nothing,
  'profiles.copy': z.strictObject({ id: id.optional(), name: profileName }),
  'profiles.rename': z.strictObject({ id, name: profileName }),
  'profiles.use': z.strictObject({ id }), 'profiles.picture': z.strictObject({ id }),
  'profiles.remove': z.strictObject({ id }),
  'profiles.compare': z.strictObject({ a: id, b: id }),
  'profiles.save': z.strictObject({ id, path }),
  'profiles.read': z.strictObject({ path }),
  'profiles.back': nothing,
  'better.get': nothing,
  'better.stop': nothing,
  'measure.start': z.strictObject({ modelId: id, profileId: id.optional(), against: id.optional() }),
  'trial.start': z.strictObject({ change }),
  'trial.keep': nothing,
  'trial.drop': nothing,
  'look.start': z.strictObject({ modelId: id, effort }),
  'look.plan': z.strictObject({ plan: z.strictObject({ when, modelId: id, effort }).nullable() }),
  'look.drop': z.strictObject({ id }),
  'engines.remove': z.strictObject({ id }),
  'pictures.get': z.strictObject({ id: z.uuid() }),
  'wall.list': nothing,
  'wall.read': z.strictObject({ id: picture }),
  'wall.add': z.strictObject({ data: z.string().min(1).max(Math.ceil(WALL_LIMITS.bytes / 3) * 4) }),
  'wall.remove': z.strictObject({ id: picture }),
}
