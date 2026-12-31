import { z } from 'zod'
import type { Risk } from '@app/shared'
import { files, schemas } from '../server/schemas.ts'

const id = z.string().min(1).max(300), nothing = z.undefined().or(z.null())

/** Requests that only phones make. */
const POCKET: Record<string, z.ZodType> = {
  'pocket.waiting': nothing,
  'pocket.send': z.strictObject({ id: z.string().regex(/^[\w-]{16,64}$/), sessionId: id, text: z.string().trim().max(100_000), files, to: z.enum(['strong', 'light']).optional() }).refine((m) => m.text || m.files?.length, 'Write a message first.'),
  'pocket.offers': nothing, 'pocket.took': z.strictObject({ id: z.uuid() }),
  'pocket.go': z.strictObject({ id }), 'pocket.drop': z.strictObject({ id }),
  'pocket.new': z.strictObject({ from: id.nullable() }), 'pocket.leave': nothing,
  // Whether a bot looks at the screen is set at the computer only, so these two come without that field.
  'bots.add': (schemas['bots.add'] as z.ZodObject).omit({ screen: true, never: true }), 'bots.change': (schemas['bots.change'] as z.ZodObject).omit({ screen: true, never: true }),
  'pocket.knows': z.strictObject({ words: z.array(z.string().max(40)).max(50) }), 'pocket.number': nothing, 'pocket.folders': z.strictObject({ at: z.string().min(1).max(4_000).nullable() }),
}
/** What starts at the computer and nowhere else: letting phones in, and putting files into its folders. And the way messages go from the window, because phones have their own. */
/** The voice shop is at the computer only, like the LoRA shop. Choosing and trying one of the voices there are is as free as choosing a model. */
const SHOP_AT_THE_DESK = new Set(['talk.voices.add', 'talk.voices.list', 'talk.voices.open', 'talk.voices.search', 'talk.voices.get', 'talk.voices.stop', 'talk.voices.delete'])
const AT_THE_DESK = new Set(['shop.card.open', 'shop.card.get', 'cards.sections', 'cards.test', 'cards.stop', 'cards.grade', 'cards.forget', 'engines.race', 'engines.told', 'draw.models.look', 'draw.models.open', 'draw.models.page', 'draw.loras.page', 'draw.loras.open', 'draw.model.needs', 'draw.model.part', 'draw.model.wording', 'draw.program.update', 'draw.get', 'draw.fetch', 'draw.pause', 'draw.cancel', 'draw.make', 'draw.say', 'draw.stop', 'draw.remove', 'draw.give', 'draw.lora', 'draw.loras.find', 'draw.loras.look', 'draw.loras.get', 'draw.lora.remove', 'draw.model', 'draw.model.remove', 'side.tell', 'live.want', 'work.here', 'work.watch', 'project.starts', 'project.start', 'project.folder', 'project.read', 'project.write', 'project.where', 'project.uses', 'project.rename', 'project.find', 'project.replace', 'more.get', 'more.add', 'more.take', 'more.send', 'day.add', 'day.remove', 'day.place', 'local.get', 'local.set', 'local.key', 'collections.add', 'both.offer', 'both.ask', 'both.get', 'both.stop', 'both.take', 'both.drop', 'chats.read', 'chats.take', 'chats.write', 'whole.drop', 'whole.read', 'whole.take', 'whole.write', 'kept.add', 'kept.list', 'kept.open', 'kept.remove', 'kept.rename', 'night.add', 'night.change', 'night.remove', 'night.start', 'made.try', 'tries.offer', 'tries.start', 'tries.get', 'tries.go', 'tries.stop', 'tries.take', 'tries.end', 'talk.wait', 'talk.wait.sound', 'talk.wait.end', 'bring.look', 'bring.take', 'services.key', 'services.add', 'services.pick', 'services.signIn', 'services.stop', 'services.draft', 'services.keep', 'files.hold', 'services.leave', 'services.test', 'web.signIn', 'web.signIn.stop', 'wall.add', 'wall.remove', 'phones.status', 'phones.open', 'phones.pair', 'phones.pair.cancel', 'phones.admit', 'chat.send', 'files.save', 'files.open', 'files.offer', 'profiles.save', 'profiles.read', 'bots.save', 'bots.load', 'bots.screen.get', 'bots.screen.pause', 'bots.screen.forget', 'control.browser.outside', 'runs.answer', 'plan.tick', 'plan.save', 'plan.insert', 'plan.gaps', 'plan.field', 'plan.start', 'plan.go', 'plan.how', 'plan.helpers', 'plan.task', 'project.offer', 'project.notes', 'review.start', 'skills.list', 'skills.read', 'skills.set', 'copy.offer', 'copy.make', 'copy.get', 'copy.take', 'copy.drop', 'copy.left', 'copy.clear'])
/** The app may do all the rest. What is not named here needs the owner's fingerprint, so a request added later is on the safe side by itself. */
const FREE = new Set([
  ...Object.keys(POCKET).filter((m) => m !== 'pocket.folders' && !m.startsWith('bots.')),
  'sessions.mark', 'chats.paper', 'chats.translate', 'day.get', 'day.words', 'lookback.facts', 'lookback.page', 'lookback.paper', 'asked.list', 'asked.stop', 'steer.list', 'did.list', 'mine.find', 'mine.kinds', 'listen.make', 'listen.list', 'listen.stop', 'rehearse.again', 'rehearse.said', 'rehearse.end', 'rehearse.list', 'rehearse.stop', 'news.list', 'news.seen', 'news.open', 'quiet.get', 'quiet.set', 'follow.list', 'follow.add', 'follow.change', 'follow.tell', 'follow.heard', 'follow.source.read', 'follow.look', 'follow.stop', 'follow.point.set', 'notes.list', 'notes.get', 'notes.write', 'notes.pin', 'notes.find', 'notes.past', 'notes.old', 'notes.restore', 'notes.back', 'notes.from', 'notes.file', 'notes.models', 'notes.help', 'notes.stop', 'notes.take', 'notes.leave', 'collections.list', 'collections.begin', 'collections.put', 'sessions.list', 'sessions.messages', 'sessions.context', 'sessions.search', 'chat.stop',
  // They do no more than a message would: the same model, the same questions before anything risky.
  'chat.again', 'chat.pick', 'chat.choose', 'auto.choose', 'sessions.shorten', 'sessions.fresh', 'sessions.return', 'sessions.fork',
  'pictures.get', 'wall.list', 'wall.read', 'changes.list', 'files.begin', 'files.piece', 'files.end', 'files.drop', 'files.read', 'files.look',
  'app.info', 'settings.get', 'hardware.get', 'catalog.list', 'models.installed', 'models.library', 'engines.available', 'engines.updates', 'engines.races', 'downloads.list', 'shop.front', 'shop.news', 'shop.find', 'shop.page', 'shop.search', 'shop.look', 'shop.locks', 'strong.offer', 'strong.later', 'learned.get', 'cards.get', 'accounts.get', 'accounts.stop', 'exam.get', 'exam.stop', 'tuning.suggest', 'tuning.fit', 'tuning.locks',
  // Stopping never needs a finger. Looking at a connection again reaches only what the owner connected before.
  'engine.status', 'engine.stop', 'connections.providers', 'connections.list', 'connections.models', 'connections.look', 'connections.refresh', 'ollama.offers', 'ollama.stop', 'terminals.list', 'runs.list', 'runs.stop', 'plan.files', 'plan.read', 'plan.run', 'plan.pause', 'spending.month', 'permissions.list', 'control.status', 'phones.waiting', 'phones.go', 'phones.drop',
  // Reading what teammates shared, and stopping their code. Whatever leaves this computer or settles something for its owner needs the finger.
  'team.look', 'team.read', 'team.sync', 'team.chat', 'team.test.stop',
  // The list of tasks. Changing it does no more than a message would, and a plan that rests doesn't begin again by it.
  'work.get', 'work.change',
  // Reads the names of scripts, and runs none.
  'project.checks',
  // Looking at what is different. Taking lines back changes files, so that needs the finger.
  'project.changes', 'project.change', 'project.proven', 'project.names', 'project.prompts', 'prompts.list', 'made.list', 'made.get', 'night.get', 'night.stop', 'project.look', 'project.name', 'project.branches', 'project.history', 'project.commit', 'project.line', 'project.conflicts', 'project.todos', 'project.tests', 'project.remote',
  // Research does no more than a message would. Keys and addresses of services, and throwing away what was kept, need the finger.
  'web.picture', 'web.tile', 'web.status', 'services.list', 'services.glance', 'research.estimate', 'research.start', 'research.answer', 'research.plan', 'research.say', 'research.goOn', 'research.finish', 'research.save',
  // Which models go together, and what a session has spent. Setting up a pair changes what may leave the computer, so it needs the finger.
  'pair.offers', 'pair.spent',
  // Looking at schedules, and which model suits a task. A schedule works by itself later, so setting one up needs the finger.
  'schedules.list', 'schedules.log', 'schedules.did', 'schedules.advice', 'bots.list', 'bots.ready',
  // What the AI keeps. Whoever holds the phone could tell it the same in a chat. Whether models elsewhere get it is a setting and needs the finger.
  'memory.list', 'memory.add', 'memory.keep', 'memory.forget', 'memory.back',
  // Looking at the setting profiles and what was measured, and stopping it. Changing how the app is tuned needs the finger.
  'profiles.list', 'profiles.compare', 'better.get', 'better.stop',
  'shop.card', 'shop.card.draw', 'voice.status', 'voice.sounds', 'voice.start', 'voice.sound', 'voice.finish', 'voice.rewrite', 'voice.stop',
  // Talking does no more than messages would, with the phone's own microphone. Getting, setting and deleting the voice needs the finger.
  'talk.status', 'talk.start', 'talk.sound', 'talk.played', 'talk.hush', 'talk.mute', 'talk.end', 'talk.sample', 'talk.read',
  'talk.voices.choose', 'talk.voices.try',
])
export const FOR_APP: Record<string, z.ZodType> = {
  ...Object.fromEntries(Object.entries(schemas).filter(([m]) => !AT_THE_DESK.has(m) && !SHOP_AT_THE_DESK.has(m))), ...POCKET,
  'engines.add': z.strictObject({ folder: z.string().min(1).max(4_000) }),
}
/**
 * Whether the owner has to show that it is them. It depends on what is asked, not only on its name.
 * A yes to something risky needs it too. Otherwise whoever holds the unlocked phone could write "run this" and say yes, and would need no terminal.
 */
export function needsOwner(method: string, input: unknown, risk: () => Risk = () => 'risky'): boolean {
  if (method === 'tools.answer') { const { decision, command, hand } = input as { decision?: string; command?: string; hand?: string }; return command !== undefined || hand !== undefined || decision === 'always' || (decision === 'once' && risk() === 'risky') }
  if (method === 'sessions.create') return (input as { kind?: string; folder?: string }).kind !== 'chat' || (input as { folder?: string }).folder !== undefined
  if (method === 'sessions.update') return Object.keys(input as object).some((k) => !['id', 'title', 'modelId', 'effort', 'contextTokens', 'auto', 'wall'].includes(k))
  // How the app looks changes nothing it may do.
  if (method === 'settings.set') return Object.keys(input as object).some((k) => k !== 'theme' && k !== 'looks') || !Object.keys(input as object).length
  // Going back in a chat is free. Putting files back in a folder is not.
  if (method === 'sessions.rewind' || method === 'chat.edit') return (input as { files?: string }).files === 'undo'
  if (method === 'memory.change') return (input as { away?: boolean }).away !== undefined
  // Turning one off is always possible.
  if (method === 'schedules.change') return (input as { on?: boolean }).on !== false || Object.keys(input as object).length !== 2
  if (method === 'bots.turn') return (input as { on?: boolean }).on !== false
  return !FREE.has(method)
}
