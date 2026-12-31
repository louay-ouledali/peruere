/**
 * Days and times in words, in the language of the window. In English these are the words the core uses as well.
 * The other languages say them in their own way instead of filling in an English sentence.
 */
import * as shared from '@app/shared'
import { dayAfter, dayOf, timeOf, type Begins, type When } from '@app/shared'
import { lang, tongue, type Language } from './lang.ts'

type Other = Exclude<Language, 'en'>
/** How one language says it. `every` counts from two on. */
interface Way {
  today: string; tomorrow: string; yesterday: string
  at: string
  once: (day: string, time: string) => string
  until: (day: string) => string
  minutes: (n: number) => string; hours: (n: number) => string; days: (n: number) => string; weeks: (n: number) => string; months: (n: number) => string
  between: (from: string, to: string) => string
  /** Some days of every week, such as Every Monday and Friday. */
  weekly: (days: string[]) => string
  workdays: string
  /** The same days beside something else, such as every 2 weeks. */
  on: (days: string[]) => string; onWorkdays: string
  /** Days of a month. The last one is -1. */
  monthly: (days: string[]) => string; nth: (n: number) => string
  /** A length of time on its own, and after a word such as after. */
  span: (n: number, unit: 'day' | 'hour' | 'minute', after: boolean) => string
  begins: (b: Begins, name: string, span: (minutes: number, after?: boolean) => string) => string
}
const and = (all: string[]): string => new Intl.ListFormat(lang(), { type: 'conjunction' }).format(all), or = (all: string[]): string => new Intl.ListFormat(lang(), { type: 'disjunction' }).format(all)
const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1), placeOf = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0]!
const command = (c: string): string => c.split('\n')[0]!.slice(0, 40), folderOf = (f: string): string => f.split(/[\\/]/).filter(Boolean).at(-1) ?? f

const UNITS = { day: ['Tag', 'Tage', 'Tagen', 'einem Tag'], hour: ['Stunde', 'Stunden', 'Stunden', 'einer Stunde'], minute: ['Minute', 'Minuten', 'Minuten', 'einer Minute'] } as const
const WAYS: Record<Other, Way> = {
  de: {
    today: 'heute', tomorrow: 'morgen', yesterday: 'gestern', at: 'um',
    once: (day, time) => `Einmal am ${day} um ${time}`, until: (day) => `, bis ${day}`,
    minutes: (n) => `Alle ${n} Minuten`, hours: (n) => (n === 1 ? 'Jede Stunde' : `Alle ${n} Stunden`), days: (n) => (n === 1 ? 'Jeden Tag' : `Alle ${n} Tage`), weeks: (n) => `Alle ${n} Wochen`, months: (n) => (n === 1 ? 'Jeden Monat' : `Alle ${n} Monate`),
    between: (from, to) => ` von ${from} bis ${to}`,
    weekly: (days) => `Jeden ${and(days)}`, workdays: 'Von Montag bis Freitag', on: (days) => ` am ${and(days)}`, onWorkdays: ' von Montag bis Freitag',
    monthly: (days) => ` am ${and(days)}`, nth: (n) => (n === -1 ? 'letzten Tag' : `${n}.`),
    span: (n, unit, after) => (n === 1 ? (after ? UNITS[unit][3] : `1 ${UNITS[unit][0]}`) : `${n} ${UNITS[unit][after ? 2 : 1]}`),
    begins: (b, name, span) => {
      switch (b.kind) {
        case 'service': return name ? `Wenn etwas Neues da ist: ${name}` : `Wenn es in ${b.service} etwas Neues gibt`
        case 'page': return `Wenn sich ${placeOf(b.url)} ändert`
        case 'program': return `Wenn ${b.name} ${b.does === 'ends' ? 'endet' : 'startet'}`
        case 'event': return b.before ? `${span(b.before)} vor einem Termin` : 'Wenn ein Termin beginnt'
        case 'back': return `Wenn du nach ${span(b.after, true)} zurück bist`
        case 'check': return `Wenn „${command(b.command)}“ etwas Neues ausgibt`
        case 'computer': return b.what === 'disk' ? `Wenn auf der Festplatte weniger als ${b.below} GB frei sind` : `Wenn die Grafikkarte heißer als ${b.above} Grad ist`
        case 'start': return 'Wenn die App startet'
        case 'comment': return 'Bei einem Kommentar, der mit AI! endet'
        case 'after': return name ? `Nach ${name}` : 'Nach einer anderen Aufgabe'
        case 'file': return `Bei einer neuen ${b.like?.length ? `${or(b.like.map((x) => `${x.toUpperCase()}-Datei`))}` : 'Datei'}${b.folder ? ` in ${folderOf(b.folder)}` : ''}`
      }
    },
  },
  fr: {
    today: 'aujourd’hui', tomorrow: 'demain', yesterday: 'hier', at: 'à',
    once: (day, time) => `Une fois, le ${day} à ${time}`, until: (day) => `, jusqu’au ${day}`,
    minutes: (n) => `Toutes les ${n} minutes`, hours: (n) => (n === 1 ? 'Toutes les heures' : `Toutes les ${n} heures`), days: (n) => (n === 1 ? 'Tous les jours' : `Tous les ${n} jours`), weeks: (n) => `Toutes les ${n} semaines`, months: (n) => (n === 1 ? 'Tous les mois' : `Tous les ${n} mois`),
    between: (from, to) => ` de ${from} à ${to}`,
    weekly: (days) => `Chaque ${and(days)}`, workdays: 'Du lundi au vendredi', on: (days) => `, ${and(days.map((d) => `le ${d}`))}`, onWorkdays: ', du lundi au vendredi',
    monthly: (days) => `, ${and(days)}`, nth: (n) => (n === -1 ? 'le dernier jour' : n === 1 ? 'le 1er' : `le ${n}`),
    span: (n, unit) => `${n === 1 ? (unit === 'day' ? 'un' : 'une') : n} ${{ day: 'jour', hour: 'heure', minute: 'minute' }[unit]}${n === 1 ? '' : 's'}`,
    begins: (b, name, span) => {
      switch (b.kind) {
        case 'service': return name ? `Quand il y a du nouveau\u00a0: ${name}` : `Quand il y a du nouveau dans ${b.service}`
        case 'page': return `Quand ${placeOf(b.url)} change`
        case 'program': return `Quand ${b.name} ${b.does === 'ends' ? 'se termine' : 'démarre'}`
        case 'event': return b.before ? `${span(b.before)} avant un rendez-vous` : 'Quand un rendez-vous commence'
        case 'back': return `Quand tu reviens après ${span(b.after, true)}`
        case 'check': return `Quand «\u00a0${command(b.command)}\u00a0» affiche du nouveau`
        case 'computer': return b.what === 'disk' ? `Quand il reste moins de ${b.below} Go sur le disque` : `Quand la carte graphique dépasse ${b.above} degrés`
        case 'start': return 'Au démarrage de l’application'
        case 'comment': return 'Pour un commentaire qui se termine par AI!'
        case 'after': return name ? `Après ${name}` : 'Après une autre tâche'
        case 'file': return `Pour un nouveau fichier${b.like?.length ? ` ${or(b.like.map((x) => x.toUpperCase()))}` : ''}${b.folder ? ` dans ${folderOf(b.folder)}` : ''}`
      }
    },
  },
}
const way = (): Way | null => { const l = tongue(); return l === 'en' ? null : WAYS[l] }

/** 1 is Monday. The 5th of January 2026 was one. */
const weekday = (n: number): string => new Date(2026, 0, 4 + n, 12).toLocaleDateString(lang(), { weekday: 'long' })
/** For example Monday 28 December, with the year when it is another one. */
export function dayText(day: string, now: Date): string {
  if (!way()) return shared.dayText(day, now)
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d, 12).toLocaleDateString(lang(), { weekday: 'long', day: 'numeric', month: 'long', ...(y === now.getFullYear() ? {} : { year: 'numeric' }) })
}
/** The day of a moment without its time, such as yesterday. */
export function sameDayText(at: Date, now: Date): string {
  const w = way(), day = dayOf(at), today = dayOf(now)
  if (!w) return shared.momentText(at, now).replace(/ at \d\d:\d\d$/, '')
  return day === today ? w.today : day === dayAfter(today) ? w.tomorrow : day === dayAfter(today, -1) ? w.yesterday : dayText(day, now)
}
/** For example tomorrow at 08:00. */
export function momentText(at: Date, now: Date): string { const w = way(); return w ? `${sameDayText(at, now)} ${w.at} ${timeOf(at)}` : shared.momentText(at, now) }
/** The same, and only the time when it is today. */
export const soonText = (at: Date, now: Date): string => (dayOf(at) === dayOf(now) ? timeOf(at) : momentText(at, now))

const spanOf = (w: Way, minutes: number, after = false): string => (minutes >= 1_440 && minutes % 1_440 === 0 ? w.span(minutes / 1_440, 'day', after) : minutes >= 60 && minutes % 60 === 0 ? w.span(minutes / 60, 'hour', after) : w.span(minutes, 'minute', after))
export function spanText(minutes: number): string { const w = way(); return w ? spanOf(w, minutes) : shared.spanText(minutes) }
export function beginsText(b: Begins, name = ''): string { const w = way(); return w ? first(w.begins(b, name, (m, after) => spanOf(w, m, after))) : shared.beginsText(b, name) }

/** For example Every weekday at 08:00. */
export function whenText(w: When, now: Date): string {
  const say = way()
  if (!say) return shared.whenText(w, now)
  if (w.kind === 'once') return say.once(dayText(w.day, now), w.time)
  const until = w.until ? say.until(dayText(w.until, now)) : '', at = (times: string[]): string => ` ${say.at} ${and([...new Set(times)].sort())}`
  const some = (days: number[]): number[] => [...new Set(days)].sort((a, b) => a - b), all = (days: number[]): boolean => days.length === 7, work = (days: number[]): boolean => days.join('') === '12345'
  if (w.kind === 'minutes') {
    const days = some(w.weekdays ?? []), often = w.every % 60 === 0 ? say.hours(w.every / 60) : say.minutes(w.every)
    return `${often}${w.from === '00:00' && w.to >= '23:00' ? '' : say.between(w.from, w.to)}${!days.length || all(days) ? '' : work(days) ? say.onWorkdays : say.on(days.map(weekday))}${until}`
  }
  if (w.kind === 'days') return `${say.days(w.every)}${at(w.times)}${until}`
  if (w.kind === 'weeks') {
    const days = some(w.weekdays)
    if (w.every === 1) return `${all(days) ? say.days(1) : work(days) ? say.workdays : say.weekly(days.map(weekday))}${at(w.times)}${until}`
    return `${say.weeks(w.every)}${work(days) ? say.onWorkdays : say.on(days.map(weekday))}${at(w.times)}${until}`
  }
  const days = [...new Set(w.days)].sort((a, b) => (a < 0 ? 99 : a) - (b < 0 ? 99 : b))
  return `${say.months(w.every)}${say.monthly(days.map(say.nth))}${at(w.times)}${until}`
}
