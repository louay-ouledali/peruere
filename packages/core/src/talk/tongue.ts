import type { AppPage } from '@app/shared'

/** The languages the app's own sentences come in. A model answers in any language by itself. */
export type Tongue = 'en' | 'de' | 'fr'

/** Words that are common in one of the three and no word of the other two. Without accents. */
const MARKS: Record<Tongue, ReadonlySet<string>> = {
  en: new Set('the is are you your please open show what how why where when can could would will my this that it of to and not yes hello thanks thank good bye goodbye tell go take switch back settings i'.split(' ')),
  de: new Set('der das den dem und ist sind nicht ich du mir mich bitte mach offne zeig zeige gehe geh wie warum wo wann ein eine einen zu auf fur mit kannst konntest mal auch hallo guten danke tschuss wiedersehen ja nein kein meine meinen einstellungen wechsle'.split(' ')),
  fr: new Set('le les une des et est je moi pas ouvre ouvrir montre affiche sil plait bonjour salut merci quoi comment pourquoi avec pour dans oui non au revoir peux va vas mes mon ma reglages parametres quel quelle'.split(' ')),
}
/** The language of what was said, or `before` where the words don't tell. */
export function tongueOf(text: string, before: Tongue = 'en'): Tongue {
  const words = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').split(/[^a-zß]+/)
  const count = (t: Tongue): number => words.filter((w) => MARKS[t].has(w)).length
  const [first, second] = (['en', 'de', 'fr'] as const).map((t) => [t, count(t)] as const).sort((a, b) => b[1] - a[1])
  return first![1] > second![1] ? first![0] : before
}

/** The sentences on the screen. What a talk says by itself stays English, because the only voice is an English one. */
interface Words {
  /** A page of the app was opened. */
  shown: Record<AppPage, string>
  /** The same asked on the phone, for the pages only the computer has. */
  atDesk: Partial<Record<AppPage, string>>
}

export const WORDS: Record<Tongue, Words> = {
  en: {
    shown: {
      chat: 'Here is our chat.', store: 'Here is the store.', ready: 'Here are the ready bots.', loras: 'Here are the picture models and LoRAs.', voices: 'Here are the voices.', models: 'Here are your models.', services: 'Here are the connectors.', connections: 'Here are the cloud models.', web: 'Here are the web settings.',
      bots: 'Here are your bots.', schedules: 'Here is what your bots do.', look: 'Here are the look settings.', settings: 'Here are the settings.', voice: 'Here are the voice settings.', permissions: 'Here are the permissions.', better: 'Here is the Improve page.',
      computer: 'Here is the computer page.', memory: 'Here is the memory.', programs: 'Here are your programs.', phone: 'Here is the phone page.', team: 'Here is the team page.',
    },
    atDesk: { loras: 'You find the LoRAs at the computer, not on the phone.', voices: 'You find the voices at the computer, not on the phone.', programs: 'You find your programs at the computer, not on the phone.', phone: 'You find the phone page at the computer, not on the phone.' },
  },
  de: {
    shown: {
      chat: 'Hier ist unser Chat.', store: 'Hier ist der Store.', ready: 'Hier sind die fertigen Bots.', loras: 'Hier sind die LoRAs.', voices: 'Hier sind die Stimmen.', models: 'Hier sind deine Modelle.', services: 'Hier sind die Verbindungen.', connections: 'Hier sind die Cloud-Modelle.', web: 'Hier sind die Einstellungen für das Web.',
      bots: 'Hier sind deine Bots.', schedules: 'Hier ist, was deine Bots tun.', look: 'Hier sind die Einstellungen für das Aussehen.', settings: 'Hier sind die Einstellungen.', voice: 'Hier sind die Einstellungen für die Stimme.', permissions: 'Hier sind die Berechtigungen.', better: 'Hier ist die Seite zum Verbessern.',
      computer: 'Hier ist die Seite zum Computer.', memory: 'Hier ist das Gedächtnis.', programs: 'Hier sind deine Programme.', phone: 'Hier ist die Seite zum Telefon.', team: 'Hier ist die Seite zum Team.',
    },
    atDesk: { loras: 'Die LoRAs findest du am Computer, nicht am Telefon.', voices: 'Die Stimmen findest du am Computer, nicht am Telefon.', programs: 'Deine Programme findest du am Computer, nicht am Telefon.', phone: 'Die Seite zum Telefon findest du am Computer, nicht am Telefon.' },
  },
  fr: {
    shown: {
      chat: 'Voici notre discussion.', store: 'Voici la boutique.', ready: 'Voici les bots prêts.', loras: 'Voici les LoRA.', voices: 'Voici les voix.', models: 'Voici tes modèles.', services: 'Voici les connecteurs.', connections: 'Voici les modèles en ligne.', web: 'Voici les réglages du web.',
      bots: 'Voici tes bots.', schedules: 'Voici ce que font tes bots.', look: 'Voici les réglages de l’apparence.', settings: 'Voici les réglages.', voice: 'Voici les réglages de la voix.', permissions: 'Voici les autorisations.', better: 'Voici la page pour s’améliorer.',
      computer: 'Voici la page de l’ordinateur.', memory: 'Voici la mémoire.', programs: 'Voici tes programmes.', phone: 'Voici la page du téléphone.', team: 'Voici la page de l’équipe.',
    },
    atDesk: { loras: 'Les LoRA sont sur l’ordinateur, pas sur le téléphone.', voices: 'Les voix sont sur l’ordinateur, pas sur le téléphone.', programs: 'Tes programmes sont sur l’ordinateur, pas sur le téléphone.', phone: 'La page du téléphone est sur l’ordinateur, pas sur le téléphone.' },
  },
}

/** What the voice says for an answer of the app that stands on the screen in another language. */
export function spoken(answer: string): string {
  for (const { shown, atDesk } of [WORDS.de, WORDS.fr]) for (const page of Object.keys(shown) as AppPage[]) {
    if (answer === shown[page]) return WORDS.en.shown[page]
    if (answer === atDesk[page]) return WORDS.en.atDesk[page]!
  }
  return answer
}
