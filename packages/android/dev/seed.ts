import type { Service } from '../../core/src/service.ts'
import { Stage } from '../../core/test/team/stage.ts'

/** Some chats to look at. */
export async function seed(service: Service, work: string): Promise<void> {
  const make = async (kind: 'chat' | 'work', title: string): Promise<string> => { const s = await service.handlers['sessions.create'](kind === 'work' ? { kind, folder: work } : { kind }); service.sessions.update(s.id, { title }); return s.id }
  const stats = { readTokens: 900, cachedTokens: 200, writtenTokens: 300, readPerSecond: 900, writePerSecond: 60, seconds: 6 }
  const talk = (id: string, n: number, asked: string, text: string): void => { service.log.append(id, { type: 'message.user', messageId: `u${n}${id}`, text: asked, from: 'window' }); service.log.append(id, { type: 'answer.started', messageId: `a${n}${id}`, modelId: 'm1', effort: 'low' }); service.log.append(id, { type: 'answer.done', messageId: `a${n}${id}`, text, thinking: 'Two days, by train, not much money.', stats }) }
  for (const t of ['Letter to the landlord', 'Why does my bread not rise', 'Summary of the biology chapter', 'Ideas for a birthday present', 'Compare two phone contracts', 'A name for the cat']) talk(await make('chat', t), 1, t, 'Here is a first version.')
  const trip = await make('chat', 'A weekend in Strasbourg')
  talk(trip, 1, 'Plan two days in Strasbourg for two people. We come by train and don’t want to spend much.', 'Two easy days, everything **on foot** from the station.\n\n## Saturday\n1. Petite France in the morning, before the groups arrive.\n2. Lunch at the market hall.\n3. The cathedral. The platform has 330 steps.\n\n| What | Price |\n|---|---|\n| Platform | 8 € |\n| Boat | 15 € |\n\nThe light show runs in summer only, see `strasbourg.eu`.\n\n```js\nconst total = 2 * (8 + 15)\n```')
  talk(trip, 2, 'And Sunday?', 'The Neustadt with its wide streets, then the Orangerie park, where storks nest. The train back at 18:12 leaves time for a tarte flambée.')
  // This model has not passed the test for accounts, so it looks at the last call once more before the question comes.
  const code = await make('work', 'Make the notes shorter')
  await service.say(code, 'Make note.txt shorter and publish it. do [[["read_file",{"path":"note.txt"}]],[["edit_file",{"path":"note.txt","old_text":"two","new_text":"2, and a much longer line to see how it wraps on a narrow screen"}]],[["run_command",{"command":"npm publish --access public"}]],[["run_command",{"command":"npm publish --access public"}]],"Done."]', 'window')
}

/** Ana's project with a teammate, Ben, whose work meets hers. Gives back what clears it away. */
export async function seedTeam(service: Service): Promise<{ folder: string; end: () => Promise<void> }> {
  const stage = new Stage(), ana = stage.person('Webshop'), ben = stage.person('Ben'), folder = ana.folder
  stage.now = Date.now()
  await service.handlers['team.start']({ folder, team: 'Webshop', name: 'Ana', place: 'origin', code: true })
  await ben.teams.join({ folder: ben.folder, link: (await service.handlers['team.invite']({ folder, role: 'member' })).link, name: 'Ben', place: 'origin', code: true })
  const users = { kind: 'endpoint', name: 'POST /users', how: 'changes', change: 'needs an email address' }, { id } = await service.handlers['sessions.create']({ kind: 'work', folder })
  await service.handlers['team.sync']({ folder })
  await ben.desk().card({ goal: 'Sign up with an email address', files: ['src/users.ts', 'src/mail/send.ts'], parts: [users as never] })
  await ben.work({ 'src/a.ts': 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n' })
  await service.say(id, `Show the city on the profile page. do ${JSON.stringify([[['team_card', { goal: 'Show the city on the profile page', files: ['docs/readme.md'] }], ['read_file', { path: 'docs/readme.md' }]], [['edit_file', { path: 'docs/readme.md', old_text: 'hello', new_text: 'Hello' }]], [['team_card', { goal: 'Show the city on the profile page', files: ['web/profile.ts', 'src/a.ts'], parts: [{ kind: 'endpoint', name: '/users', how: 'uses' }] }]], [['write_file', { path: 'web/profile.ts', text: 'x' }]], 'Ben changes the endpoint this page relies on. You two have to agree first.'])}`, 'window')
  for (let i = 0; i < 800 && service.chat.working(id); i++) await new Promise((r) => setTimeout(r, 25))
  await ben.sync()
  await ben.desk().propose({ card: (await ben.view()).team!.clashes[0]!.card.id.slice(0, 6), text: 'The email address becomes required on Friday. Until then the endpoint accepts requests without it, and the city stays where it is.' })
  await ben.teams.agree('s1', (await ben.view()).team!.clashes[0]!.proposals[0]!.id)
  await service.handlers['team.sync']({ folder })
  return { folder, end: () => stage.end() }
}
