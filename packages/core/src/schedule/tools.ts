import { z } from 'zod'
import { LIVE_LIMITS, SCHEDULE_LIMITS, dayAfter, dayOf, moment, momentText, timeOf, weekdayOf, whenText, type ScheduleCard, type ScheduleInput, type When, type Begins } from '@app/shared'
import { define, type Doing, type Tool } from '../agent/tool.ts'
import { wakesBy, type ScheduleDesk } from './desk.ts'
import { WATCHABLE } from '../connect/services.ts'

const desk = (d: Pick<Doing, 'schedules'>): ScheduleDesk => { if (!d.schedules) throw new Error('Nothing can be planned here.'); return d.schedules }

const NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const weekday = (t: string): number => { const n = NAMES.findIndex((x) => x.slice(0, 3) === t.trim().toLowerCase().slice(0, 3)); if (n < 0) throw new Error(`${t} is not a day of the week.`); return n + 1 }
/** Models write times in many ways: 08:00, 8:00, 8, 8am, 8:30 PM. */
export function readTime(t: string): string {
  const m = /^(\d{1,2})(?:[:.h](\d{2}))?(?::\d{2})?\s*(am|pm)?$/i.exec(t.trim()), half = m?.[3]?.toLowerCase()
  const hour = m ? Number(m[1]) % (half ? 12 : 24) + (half === 'pm' ? 12 : 0) : -1
  if (!m || (half ? Number(m[1]) < 1 || Number(m[1]) > 12 : Number(m[1]) > 23) || Number(m[2] ?? 0) > 59) throw new Error(`${t} is not a time. Write it like 08:00.`)
  return `${String(hour).padStart(2, '0')}:${m[2] ?? '00'}`
}
/** today, tomorrow, a day of the week, or 2026-12-31. A day of the week is the next one. */
export function readDay(t: string, now: Date, time?: string): string {
  const w = t.trim().toLowerCase(), today = dayOf(now)
  if (/^\d{4}-\d\d-\d\d/.test(w)) return w.slice(0, 10)
  if (w === 'today') return today
  if (w === 'tomorrow') return dayAfter(today)
  const by = (weekday(w) - weekdayOf(today) + 7) % 7
  return by || (time && moment(today, time) > now) ? dayAfter(today, by) : dayAfter(today, 7)
}

/** The fields that say what, instead of a time, wakes it. */
const wake = {
  wake_on: z.enum(['page', 'program', 'event', 'back', 'check', 'service']).optional(),
  service: z.string().max(80).optional(), url: z.string().max(4_000).optional(), program: z.string().max(80).optional(), does: z.enum(['starts', 'ends']).optional(), command: z.string().max(2_000).optional(), minutes: z.number().int().min(0).max(1_440).optional(),
}
const input = z.object({
  also: z.array(z.any()).max(SCHEDULE_LIMITS.also).optional().describe('Further {wake_on, …} that wake it too'),
  title: z.string().trim().min(1).max(80).describe('Such as Morning news'),
  task: z.string().trim().min(1).max(20_000).describe('All it needs: names, places, wishes, how the answer should look. It knows nothing about this chat'),
  repeat: z.enum(['once', 'minutes', 'days', 'weeks', 'months']).optional().describe('At set times, so not with wake_on. minutes: several times a day. weeks: on weekdays'),
  wake_on: z.enum(['page', 'program', 'event', 'back', 'check', 'service']).optional().describe('Instead of times. service: news in a connected one, such as mail/new-mail. page: its words change. program: starts or ends. event: an appointment comes near. back: the user returns to the computer. check: a command of this folder prints something new'),
  service: z.string().max(80).optional(),
  url: z.string().max(4_000).optional().describe('For page'),
  program: z.string().max(80).optional().describe('Its file, such as blender.exe'),
  does: z.enum(['starts', 'ends']).optional().describe('Default ends'),
  command: z.string().max(2_000).optional().describe('For check: prints only what should wake, the same while nothing is new. What it remembers goes into a .txt file, never a script or .json'),
  minutes: z.number().int().min(0).max(1_440).optional().describe('page: between looks, 60. check: between runs, 15. event: before it begins, 15. back: away so long, 30'),
  quietly: z.boolean().optional().describe('For watching: the user hears only what tell_user says'),
  rest: z.boolean().optional().describe('The model leaves the memory after a run'),
  every: z.number().int().min(1).max(1_440).optional().describe('Every how many, default 1'),
  times: z.array(z.string().max(20)).max(24).optional().describe('Such as ["08:00"]. With minutes: the first and the last of the day'),
  day: z.string().max(20).optional().describe('For once: today, tomorrow, a weekday, or 2026-12-31'),
  in_minutes: z.number().int().min(1).max(525_600).optional().describe('For once, instead of day and times: minutes from now. In an hour is 60, so no clock is needed'),
  weekdays: z.array(z.string().max(20)).max(7).optional().describe('Such as ["monday"], ["weekdays"] or ["weekend"]'),
  days_of_month: z.array(z.number().int().min(-1).max(31)).max(31).optional().describe('-1 is the last day'),
  until: z.string().max(20).optional().describe('The last day'),
  work: z.enum(['small-jobs', 'chat', 'writing', 'long-reading', 'reasoning', 'code', 'tools']).optional().describe('To choose the model. tools: pages and programs'),
  hard: z.boolean().optional().describe('Needs a strong model'),
  model: z.string().max(200).optional().describe('Only when the user named a model'),
  where: z.enum(['chat', 'work']).optional().describe('work: with pages, programs and this folder. Default: like here'),
  same_chat: z.boolean().optional().describe('Each run remembers the ones before'),
  research: z.enum(['quick', 'normal', 'deep', 'none']).optional().describe('Only for a long report from many pages'),
  missed: z.enum(['run', 'skip']).optional().describe('When the computer was off. Default run, with minutes skip'),
  thinking: z.enum(['off', 'short', 'low', 'high', 'max']).optional().describe('Default: what fits the task'),
  id: z.string().max(40).optional().describe('To change one that is there. Give everything again'),
})
const SOON = /^\+?\s*(?:(?:in|dans)\s+)?(\d{1,5}|an?|one|eine[rm]?|une?)\s*(seconds?|secs?|sekunden?|secondes?|minutes?|minuten|mins?|hours?|hrs?|h|heures?|stunden?)(?:\s+from now)?$/i
/** "in 30 seconds", "in 10 minutes" and "in an hour" where a time was asked for: how many minutes that is. A model has no clock to work out a time with. */
export const soon = (t: string): number | null => { const m = SOON.exec(t.trim()); return m ? (Number(m[1]) || 1) * (/^m/i.test(m[2]!) ? 1 : /^se/i.test(m[2]!) ? 1 / 60 : 60) : null }
/** A day and a time in one, or a time from now, in the fields that take them. */
function eased(i: z.infer<typeof input>): z.infer<typeof input> {
  const one = i.times?.length === 1 ? i.times[0]!.trim() : '', far = one ? soon(one) : null, both = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)/.exec(one)
  const { times, ...rest } = i
  if (far) return { ...rest, repeat: 'once', in_minutes: far }
  if (both) return { ...i, repeat: i.repeat ?? 'once', day: both[1]!, times: [both[2]!] }
  return !i.repeat && i.in_minutes ? { ...i, repeat: 'once' } : i
}
export function readWhen(given: z.infer<typeof input>, now: Date): When {
  const i = eased(given)
  const until = i.until ? { until: readDay(i.until, now) } : {}, every = i.every ?? 1, times = (i.times ?? []).map(readTime)
  const need = (): string[] => { if (!times.length) throw new Error('Say at which time, for example times: ["08:00"]. Ask the user if they didn\'t say.'); return times }
  const days = (i.weekdays ?? []).flatMap((d) => (/^(week|work)/i.test(d.trim()) ? (/end/i.test(d) ? [6, 7] : [1, 2, 3, 4, 5]) : [weekday(d)]))
  switch (i.repeat) {
    case undefined: throw new Error('Say when: with repeat and a time, or with wake_on.')
    case 'once': {
      if (i.in_minutes) { // A timer is exact to the second and never early. A long way off it is a clock time the model counted out, and one minute late looks wrong.
        const at = new Date(Math.ceil((now.getTime() + i.in_minutes * 60_000) / 1_000) * 1_000), second = i.in_minutes > 120 ? 0 : at.getSeconds()
        return { kind: 'once', day: dayOf(at), time: timeOf(at), ...(second ? { second } : {}) }
      }
      const time = need()[0]!
      return { kind: 'once', time, day: i.day ? readDay(i.day, now, time) : moment(dayOf(now), time) > now ? dayOf(now) : dayAfter(dayOf(now)) }
    }
    case 'minutes': return { kind: 'minutes', every: i.every ?? 60, from: times[0] ?? '00:00', to: times[1] ?? '23:59', ...(days.length ? { weekdays: days } : {}), ...until }
    // Every day, but not on all of them, is meant as weeks.
    case 'days': return days.length ? { kind: 'weeks', every: 1, start: dayOf(now), times: need(), weekdays: days, ...until } : { kind: 'days', every, start: dayOf(now), times: need(), ...until }
    case 'weeks': return { kind: 'weeks', every, start: dayOf(now), times: need(), weekdays: days.length ? days : [weekdayOf(dayOf(now))], ...until }
    case 'months': return { kind: 'months', every, start: dayOf(now), times: need(), days: i.days_of_month?.filter((d) => d !== 0) ?? [Number(dayOf(now).slice(8))], ...until }
  }
}

/** What wakes it instead of a time, as far as the model said it. A command runs in the folder of this chat and nowhere else. */
function readBegins(i: z.infer<z.ZodObject<typeof wake>>, folder: string | null): Begins | null {
  const need = (value: string | undefined, name: string): string => { if (!value?.trim()) throw new Error(`Give ${name} with wake_on ${i.wake_on}.`); return value.trim() }
  switch (i.wake_on) {
    case undefined: return null
    case 'page': return { kind: 'page', url: need(i.url, 'url'), every: i.minutes ?? 60 }
    case 'program': return { kind: 'program', name: need(i.program, 'program'), does: i.does ?? 'ends' }
    case 'event': return { kind: 'event', before: i.minutes ?? 15 }
    case 'back': return { kind: 'back', after: i.minutes ?? 30 }
    case 'service': {
      const [service = '', what = ''] = need(i.service, 'service').toLowerCase().split('/')
      if (!WATCHABLE.includes(`${service}/${what}`)) throw new Error(`This can't be watched. These can: ${WATCHABLE.join(', ')}.`)
      return { kind: 'service', service, what, every: i.minutes ?? 15 }
    }
    case 'check':
      if (!folder) throw new Error('A command needs a folder, and this chat has none. The user can set it up under Bots.')
      return { kind: 'check', command: need(i.command, 'command'), folder, every: i.minutes ?? 15 }
  }
}

const acting = z.object({ do: z.enum(['list', 'pause', 'resume', 'remove', 'run']), id: z.string().max(40).optional().describe('From the list') })
const LINES = { pause: 'Turn off', resume: 'Turn on', remove: 'Remove', run: 'Run now:' }

const minding = z.object({
  text: z.string().trim().min(1).max(LIVE_LIMITS.countdownName).describe('The words the user will read then, such as: Call the dentist'),
  in_minutes: z.number().min(0.1).max(525_600).optional().describe('Minutes from now, so no clock is needed. An hour is 60, 90 seconds are 1.5'), time: z.string().max(20).optional().describe('Such as 08:00'), day: input.shape.day,
  repeat: z.enum(['once', 'days', 'weeks', 'months']).optional().describe('Default once'), weekdays: input.shape.weekdays, days_of_month: input.shape.days_of_month,
})
/** When a reminder comes, from what was given for it. */
export const minds = (i: z.infer<typeof minding>, now: Date): When => readWhen({ title: 'x', task: 'x', repeat: i.repeat ?? (i.weekdays?.length ? 'weeks' : 'once'), ...(i.in_minutes ? { in_minutes: i.in_minutes } : {}), ...(i.time ? { times: [i.time] } : {}), ...(i.day ? { day: i.day } : {}), ...(i.weekdays ? { weekdays: i.weekdays } : {}), ...(i.days_of_month ? { days_of_month: i.days_of_month } : {}) }, now)

/** One thing that wakes it, for the line of the card. A command is named whole, however long it is. */
const wakeLine = (b: Begins): string => (b.kind === 'check' ? `Every ${b.every} minutes this command runs in ${b.folder}, and it wakes when it prints something new:\n${b.command}` : `${wakesBy(b)}${b.kind === 'page' ? `, looked at every ${b.every} minutes: ${b.url}` : b.kind === 'service' ? `, asked every ${b.every} minutes` : ''}`)
/** When it runs, for the line of the card. */
function wakes({ schedule: s, next }: ScheduleCard, now: Date): string {
  const b = s.begins, more = `${s.quietly ? '. It tells you only what matters' : ''}${s.rest ? '. The model leaves the memory after each run' : ''}`
  const first = b ? wakeLine(b) : `${whenText(s.when, now)}, next ${momentText(new Date(next!), now)}`
  return [first, ...(s.also ?? []).map((x) => `Also: ${wakeLine(x)}`)].join('\n') + more
}

export const SCHEDULE_TOOLS: Record<string, Tool> = {
  remind_me: define({
    about: 'A reminder or a timer, given as text and in_minutes or a time: the user reads the words then. No model runs then. For a task that has to be done at that time, use set_schedule.',
    input: minding, free: true, wish: () => ({}), line: (i) => `Remind you: ${i.text}`,
    settle: async (i, d) => { const now = desk(d).now(); return { line: `Remind you: ${i.text}. ${whenText(minds(i, now), now)}` } },
    run: async (i, d) => {
      const at = desk(d), now = at.now()
      return at.remind(i.text, minds(i, now), d.beside, now)
    },
  }),
  set_schedule: define({
    about: 'Sets up or changes a task the app does by itself, at set times or when something happens. Nothing is loaded while it waits.',
    input, free: true, wish: () => ({}), line: (i) => `Set up a bot: ${i.title}`,
    settle: async (i, d) => {
      const at = desk(d), now = at.now()
      // A change that says nothing about when keeps what the schedule waits for.
      const begins = readBegins(i, at.folder(i.id)), there = !begins && !i.repeat && i.id ? at.find(i.id) : undefined, kept = there?.begins
      const also = i.also?.map((x) => { const b = readBegins(z.object(wake).parse(x), at.folder(i.id)); if (!b) throw new Error('Say with wake_on what wakes it, in each entry of also.'); return b })
      const card = await at.card({ ...(also ? { also } : {}), title: i.title, task: i.task, when: begins || kept ? { kind: 'days', every: 1, start: dayOf(now), times: ['08:00'] } : there && i.also ? there.when : readWhen(i, now), ...(begins ? { begins } : {}), ...(i.quietly === undefined ? {} : { quietly: i.quietly }), ...(i.rest === undefined ? {} : { rest: i.rest }), ...(i.work ? { work: i.work } : i.research && i.research !== 'none' ? { work: 'long-reading' as const } : {}), hard: i.hard ?? false, ...(i.where ? { kind: i.where } : {}), ...(i.model ? { model: i.model } : {}), ...(i.same_chat === undefined ? {} : { same: i.same_chat }), ...(i.missed ? { missed: i.missed } : {}), ...(i.thinking ? { effort: i.thinking } : {}), ...(i.research ? { research: i.research === 'none' ? null : i.research } : {}), ...(i.id ? { id: i.id } : {}) })
      return { line: `${card.old ? 'Change the bot' : 'Set up a bot'}: ${i.title}${card.schedule.research ? `, a ${card.schedule.research} research` : ''}. ${wakes(card, now)}`, show: card, why: 'From then on it runs by itself.' }
    },
    run: async (_, d) => desk(d).set(d.agreed as ScheduleCard, d.instead as ScheduleInput | undefined),
  }),
  schedules: define({
    about: 'Lists the tasks that run at set times, or pauses, resumes, removes or runs one.',
    input: acting, free: true, wish: () => ({}), line: (i) => (i.do === 'list' ? 'Look at the bots' : `${LINES[i.do]} a bot`),
    settle: async (i, d) => {
      if (i.do === 'list') return { line: 'Look at the bots' }
      const s = desk(d).find(i.id ?? '')
      return { line: `${LINES[i.do]} the bot ${s.title}`, why: i.do === 'remove' ? 'It would be gone for good.' : i.do === 'pause' ? 'It would not run any more until it is turned on again.' : 'It would run by itself.' }
    },
    run: async (i, d) => (i.do === 'list' ? desk(d).list() : desk(d).act(i.do, desk(d).find(i.id ?? ''))),
  }),
}
export const SCHEDULE_NAMES = Object.keys(SCHEDULE_TOOLS)

const waking = z.object({
  at: z.string().max(30).optional().describe('Such as 2026-12-29T17:30, on the clock of the user'),
  in_minutes: z.number().int().min(1).max(43_200).optional().describe('Instead of at: from now'),
  why: z.string().trim().min(1).max(300).describe('What to look at then. You read it when you wake'),
})
/** Only for the AI of a run, about its own schedule. */
export const RUN_TOOLS: Record<string, Tool> = {
  tell_user: define({
    about: 'Shows the user a notice with a few words now, also when they are not looking at the app. Only for what matters enough to disturb them: at most 3 in a run. Everything else goes into your answer.',
    input: z.object({ says: z.string().trim().min(1).max(200).describe('The words of the notice, plain text') }), free: true, wish: () => ({}), line: (i) => `Tell you: ${i.says}`,
    run: async (i, d) => { if (!d.own) throw new Error('This can only be done while a job runs by itself.'); return d.own.tell(i.says) },
  }),
  read_sheet: define({
    about: 'Reads your sheet: what you kept from earlier runs of this task.',
    input: z.object({}), free: true, wish: () => ({}), line: () => 'Read the sheet',
    run: async (_, d) => { if (!d.own) throw new Error('This can only be done while a job runs by itself.'); return d.own.sheet() },
  }),
  write_sheet: define({
    about: 'Keeps something for the next run of this task: what was done, what was seen, where to go on. It replaces the whole sheet, so write all that should stay, in Markdown.',
    input: z.object({ text: z.string().max(SCHEDULE_LIMITS.sheet).describe('The whole new sheet. Empty: clear it') }), free: true, wish: () => ({}), line: () => 'Write the sheet',
    run: async (i, d) => { if (!d.own) throw new Error('This can only be done while a job runs by itself.'); return d.own.write(i.text) },
  }),
  wake_me: define({
    about: 'Sets when this task runs next, besides its usual times. Use it when something has to be looked at again later, at least 5 minutes and at most 30 days from now. Give at or in_minutes, not both.',
    input: waking, free: true, wish: () => ({}), line: (i) => `Wake up again: ${i.why}`,
    run: async (i, d) => { if (!d.own) throw new Error('This can only be done while a job runs by itself.'); return d.own.wake(i) },
  }),
}
export const RUN_NAMES = Object.keys(RUN_TOOLS)
/** The same words in every session, so the engine can keep what it read. */
export const WITH_SCHEDULES = '\n\nThe app can do tasks by itself at set times. When the user wants something later, or again and again, set it up with set_schedule, and a mere reminder with remind_me. Never say that you can\'t do things later.'
