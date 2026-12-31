/** "Open the shop" is done by the app itself. This finds the page somebody means, without a model, and only when the whole message is that wish. */
export type AppPage = 'chat' | 'store' | 'ready' | 'loras' | 'voices' | 'models' | 'services' | 'connections' | 'web' | 'bots' | 'schedules' | 'look' | 'settings' | 'voice' | 'permissions' | 'better' | 'computer' | 'memory' | 'programs' | 'phone' | 'team'
export interface GoPush { 'app.go': { page: AppPage; sessionId: string; by: 'window' | 'phone' | 'voice'; /** The talk in which it was said. */ talk?: string } }

/**
 * Each page with the words people use for it, in English, German and French. Written without accents.
 * `clear`: the word alone means the page. `vague`: the word means other things too, so it needs "page" or "settings" next to it.
 */
const PAGES: Record<AppPage, { name: string; clear: string[]; vague?: string[] }> = {
  chat: { name: 'our chat', clear: ['chat', 'this chat', 'our chat', 'chat view', 'conversation', 'conversation view', 'unterhaltung', 'gesprach', 'discussion'] },
  store: { name: 'the store', clear: ['store', 'shop', 'built in store', 'inbuilt store', 'in built store', 'built store', 'internal store', 'store of this app', 'store of the app', 'apps store', 'apps own store', 'eingebauten store', 'eingebauten laden', 'model shop', 'model store', 'models shop', 'models store', 'app store', 'where i get models', 'where i get the models', 'where i can get models', 'where i download models', 'laden', 'modellladen', 'modelladen', 'modell shop', 'modellshop', 'modell store', 'modell laden', 'wo ich modelle bekomme', 'wo ich modelle herbekomme', 'boutique', 'magasin', 'boutique de modeles', 'magasin de modeles', 'ou je trouve des modeles', 'ou jobtiens les modeles', 'ou je telecharge des modeles'] },
  ready: { name: 'the ready bots', clear: ['ready bots', 'bot store', 'bot shop', 'fertigen bots', 'fertige bots', 'bots prets'] },
  loras: { name: 'the picture models and LoRAs', clear: ['loras', 'lora', 'picture models', 'picture store'] },
  voices: { name: 'the voices', clear: ['voices', 'voice store', 'voice shop', 'stimmen', 'voix'] },
  models: { name: 'your models', clear: ['models', 'installed models', 'modelle', 'installierten modelle', 'modeles', 'modeles installes'] },
  services: { name: 'the connectors', clear: ['connectors', 'connections', 'konnektoren', 'verbindungen', 'connecteurs'], vague: ['services', 'dienste'] },
  connections: { name: 'the cloud models', clear: ['cloud models', 'cloud modelle', 'modeles cloud', 'modeles en ligne'], vague: ['cloud'] },
  web: { name: 'the web settings', clear: ['web search', 'search settings', 'websuche', 'recherche web'], vague: ['web', 'internet'] },
  bots: { name: 'your bots', clear: ['bots', 'assistants', 'assistenten'] },
  schedules: { name: 'what your bots do', clear: ['schedules', 'what bots do', 'what the bots do', 'what my bots do'], vague: ['jobs', 'taches'] },
  look: { name: 'the look settings', clear: ['themes', 'appearance', 'aussehen', 'apparence'], vague: ['look', 'theme', 'design'] },
  settings: { name: 'the settings', clear: ['settings', 'general settings', 'preferences', 'einstellungen', 'allgemeinen einstellungen', 'reglages', 'parametres'], vague: ['general', 'allgemein', 'options', 'optionen'] },
  voice: { name: 'the voice settings', clear: [], vague: ['voice', 'speech', 'stimme', 'sprache', 'sprach', 'voix'] },
  permissions: { name: 'the permissions', clear: ['permissions', 'berechtigungen', 'autorisations'], vague: ['rechte', 'droits'] },
  better: { name: 'the Improve page', clear: [], vague: ['improve', 'improvement', 'verbessern', 'amelioration'] },
  computer: { name: 'the computer page', clear: ['hardware'], vague: ['computer', 'ordinateur', 'pc'] },
  memory: { name: 'the memory', clear: ['memory', 'gedachtnis', 'memoire'], vague: ['speicher'] },
  programs: { name: 'your programs', clear: ['small programs', 'kept programs'], vague: ['programs', 'programme', 'programmes'] },
  phone: { name: 'the phone page', clear: ['phone settings'], vague: ['phone', 'handy', 'telephone'] },
  team: { name: 'the team page', clear: [], vague: ['team', 'equipe'] },
}
export function appPageNames(): string[] {
  return Object.values(PAGES).map((page) => {
    const label = page.clear[0] ?? page.vague?.[0] ?? page.name
    const inName = page.name.split(' ').find((word) => word.toLowerCase() === label)
    const shown = inName ?? label
    return shown.charAt(0).toUpperCase() + shown.slice(1)
  })
}
export const pageName = (page: AppPage): string => PAGES[page].name

const plain = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9ß]+/g, ' ').trim()
/** Words that say nothing about what is wanted. They go wherever they stand. */
const FILLERS = /(?<= )(?:um+|uh+|uhm+|erm?|hm+|ahm?|euh|hey|ok|okay|so|well|please|pls|thanks|thank you|can you|could you|would you|will you|can u|i want you to|i want to|i would like to|id like to|let me|lets|for me|now|then|just|again|kannst du|konntest du|bitte|mal|mir|einmal|ich will|ich mochte|jetzt|kurz|doch|peux tu|pourrais tu|est ce que tu peux|tu peux|sil te plait|sil vous plait|stp|svp|je veux|je voudrais|pour moi|maintenant|alors|merci)(?= )/g
const OPEN = /^(?:open up|open|show me|show|go back to|get back to|take me back to|bring me back to|get me back to|return to|back to|go into|go to|zuruck zu|geh zuruck zu|bring mich zuruck zu|retourne a|reviens a|retour a|take me to|bring me to|bring up|pull up|switch to|get me to|offne|mach|zeige|zeig|gehe zu|geh zu|geh in|bring mich zu|wechsle zu|ouvre moi|ouvre|ouvrir|montre moi|montre|affiche|va dans|va a|va au|va aux|aller a|aller au|aller aux|afficher|montrer|amene moi|emmene moi) /
/** "Show me the models" can be about cars, once something was talked about. These verbs then only count with a word that is surely ours. */
const SHOW = /^(?:show me|show|bring up|pull up|zeige|zeig|montre moi|montre|affiche|afficher|montrer) /
const SHOW_AFTER = / (?:anzeigen|zeigen)$/
const OURS = /\b(?:settings|einstellungen|reglages|parametres|loras?|page|seite|screen|tab)\b|\b(?:model|models|modell|app|bot) ?(?:shop|store|laden)\b|\b(?:boutique|magasin) de modeles\b|\b(?:my|meine|meinen|mes|mon|ma|your|deine|tes|ready|fertigen?|installed|installierten|installes|cloud)\b|\bwhere i (?:can )?(?:get|download)\b|\bwo ich\b|\bou j\w* \b/
/** In German the verb often comes last. */
const OPEN_AFTER = / (?:offnen|aufmachen|auf|anzeigen|zeigen)$/
const ARTICLES = /^(?:(?:the|my|our|your|a|den|die|das|dem|der|zum|zur|zu|meine|meinen|mein|la|le|les|l|ma|mon|mes|au|aux|a|dans|to) )+/
const BEHIND = /(?: (?:page|screen|settings|tab|section|menu|seite|einstellungen|ansicht|bereich))$/
const IN_FRONT = /^(?:page|reglages|parametres|seite) (?:(?:des|de la|de|du|d|der) )?/
/** A sentence that only says no, or yes, to what was there before. */
const TURNS_DOWN = new RegExp(`^(?:(?:yeah|yes|yep|ok|okay|um+|uh+|ahm?|euh|hm+|well|no|nope|sorry|ja|nein|ne|oui|non|bon) ?)*(?:${[
  '(?:i do not|i dont|i didnt|i did not) (?:want|need|mean|like|ask)(?: to (?:see|have|open))?(?: for)? (?:that|this|it|those|these)(?: one| page)?',
  '(?:not|wrong) (?:that|this|one|page|store)(?: one)?',
  // Not where it goes on with "but" or "and": then something is wished for in the same sentence.
  '(?:i didnt|i did not) ask (?:you )?(?:to|for) (?:(?! (?:but|and|instead|rather) ).){1,60}',
  '(?:thats|that is) (?:not (?:it|right|what i (?:meant|want|wanted))|wrong|the wrong \\w+)',
  '(?:das|die|den) (?:will|wollte|meinte) ich nicht(?: sehen)?', 'ich (?:will|wollte|meinte) (?:das|die|den) nicht(?: sehen)?',
  'nicht (?:das|die|den|der|dies(?:e[rsn]?)?)(?: da| hier| eine)?', 'das (?:ist|war) (?:es )?(?:nicht(?: richtig)?|falsch)', 'falsch(?:e seite)?', 'das habe ich nicht (?:gemeint|gesagt|gewollt|verlangt)',
  'je ne (?:veux|voulais) pas (?:ca|cela|voir ca)', 'je nai pas demande (?:ca|cela)', 'pas (?:ca|celui la|celle la)', '(?:ce nest|cest) pas (?:ca|cela|ce que je voulais|la bonne page)', 'mauvaise page',
].join('|')})?$`)
/** "I asked you to", in front of the wish it repeats. */
const ASKED = /^(?:(?:no|nein|non|um+|uh+|ahm?|euh) )*(?:i (?:asked|told) you to |i said |ich habe gesagt |je t ?ai (?:demande|dit) (?:de |d ?))/
/** Said after being misunderstood. Only the store is meant for sure then, by its own two words. */
const CLARIFIES = /^(?:i am talking about|im talking about|i meant|i mean|ich meine|je parle de la|je parle du|je parle de|je veux dire) /

function named(words: string): AppPage | null {
  const find = (w: string, vagueToo: boolean): AppPage | null => (Object.keys(PAGES) as AppPage[]).find((p) => PAGES[p].clear.includes(w) || (vagueToo && PAGES[p].vague?.includes(w))) ?? null
  const bare = words.replace(ARTICLES, ''), whole = find(bare, false)
  if (whole) return whole
  const rest = bare.replace(BEHIND, '').replace(IN_FRONT, '').replace(ARTICLES, '')
  return rest === bare ? null : find(rest, true)
}
/** A page by its own name or one of the words for it, for the model that was asked to open one. */
/** The same for a tool that can open programs and web addresses too: only words that surely mean a page of ours. */
export const ourPage = (word: string): AppPage | null => { const w = plain(word); return /^(?:chat|store|settings|bots|models)$/.test(w) ? w as AppPage : named(w) }
export const pageNamed = (word: string): AppPage | null => { const w = plain(word); return w in PAGES ? w as AppPage : named(w) ?? (Object.keys(PAGES) as AppPage[]).find((p) => PAGES[p].vague?.includes(w)) ?? null }

/** The page the whole message asks to open, or null. When unsure: null, and the model reads it. `amid`: something was said in this chat before, so "the models" can be other ones. */
export function placeIn(whole: string, amid = false): AppPage | null {
  // "No, not that. Open the store": what only turns something down says nothing more, so the last sentence is the wish.
  const parts = whole.split(/(?<=[.!])\s+/), text = parts.length > 1 && parts.length < 5 && parts.slice(0, -1).every((p) => TURNS_DOWN.test(plain(p))) ? parts.at(-1)! : whole
  const all = plain(text)
  if (!all || text.length > 200 || all.split(' ').length > 10) return null
  const said = ` ${all.replace(ASKED, '')} `.replace(FILLERS, '').replace(FILLERS, '').replace(/\s+/g, ' ').trim()
  const clarified = said.replace(CLARIFIES, '')
  if (clarified !== said) { const bare = clarified.replace(ARTICLES, ''); return /^(?:model|models|modell|modele) ?(?:shop|store|laden)$|^(?:boutique|magasin) de modeles$|^modell ?(?:shop|store|laden)$/.test(bare) ? 'store' : null }
  if (amid && (SHOW.test(said) || SHOW_AFTER.test(said)) && !OURS.test(said)) return null
  if (OPEN.test(said)) return named(said.replace(OPEN, '').replace(OPEN_AFTER, ''))
  return OPEN_AFTER.test(said) ? named(said.replace(OPEN_AFTER, '')) : null
}
