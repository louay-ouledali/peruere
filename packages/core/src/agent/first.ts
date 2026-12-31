/**
 * Tools come first. A small model often says that it can't do something, or that it doesn't know, although a tool for it lies next to it. The app sees
 * that and sends the model back once more, before the answer counts. Only words are compared, so it takes no time and no model.
 */

/** Between two words there may be a few that change nothing. */
const SOFT = '(?:(?:currently|directly|actually|yet|really|personally|unfortunately|just|simply|also|physically) ){0,3}'
/** What tools are for. Not "help" or "write": whoever says no to something harmful is not sent back for it. */
const DEEDS = '(?:access|open|download|send|browse|search|look up|see your|view|check|read|retrieve|change|control|set|run|execute|interact|show|display|play|save|create (?:a |the |any )?(?:files?|folders?)|provide (?:real[- ]time|live|current|up[- ]to[- ]date)|perform|compact|connect)\\b'
const CANNOT: RegExp[] = [
  new RegExp(`\\bI (?:can(?:no|['’])t|can not|am (?:not able|unable) to|['’]m (?:not able|unable) to) ${SOFT}${DEEDS}`, 'i'),
  new RegExp(`\\bI['’]m (?:not able|unable) to ${SOFT}${DEEDS}`, 'i'),
  new RegExp(`\\bI (?:do not|don['’]t) ${SOFT}have ${SOFT}(?:any |the |a |an |direct |real[- ]time |live |internet |permission |built[- ]in )*(?:access|ability|abilities|way to|permissions?|tools?|capabilit(?:y|ies)|functions?)\\b`, 'i'),
  new RegExp(`\\bI(?: (?:can(?:no|['’])t|can not|am (?:not able|unable) to)|['’]m (?:not able|unable) to) ${SOFT}(?:generate|draw|create|make|produce|paint|fetch|install|offer|suggest|recommend|provide)\\b[^.!?\\n]{0,60}\\b(?:images?|pictures?|photos?|drawings?|models?|loras?|voices?)\\b`, 'i'),
  /\b(?:there (?:is|are) no|(?:does|do)(?: not|n['’]t) (?:currently )?have (?:a|an|any)) [^.!?\n]{0,40}\b(?:image|picture)[- ](?:generation |generating )?models?\b|\bI(?: am|['’]m) an? text[- ]based\b|\bno (?:dedicated )?models? for (?:image generation|pictures|images)\b/i,
  /\b(?:as|I am (?:just|only)|I['’]m (?:just|only)) an? (?:AI|text|language|large language|virtual|computer)\b/i,
  /\bje ne (?:peux|suis) (?:malheureusement )?pas (?:(?:directement|actuellement|en mesure de|capable de) ?){0,2}(?:d['’])?(?:accéder|ouvrir|télécharger|envoyer|rechercher|chercher|consulter|modifier|exécuter|naviguer|afficher|voir)/i,
  /\bje n['’]ai (?:malheureusement )?pas (?:directement )?(?:accès|la possibilité|la capacité|d['’]outil)/i, /\ben tant qu['’](?:IA|intelligence|assistant)|\ben tant que modèle/i,
  /\bich kann\b[^.!?\n]{0,80}\bnicht (?:direkt |selbst )?(?:öffnen|zugreifen|herunterladen|senden|schicken|suchen|sehen|ändern|ausführen|abrufen|anzeigen)/i,
  /\bich habe (?:leider |derzeit )?(?:keinen|keine|kein) (?:direkten |direkte )?(?:zugriff|möglichkeit|werkzeuge?|internet)/i, /\bals (?:KI|sprachmodell|textbasiert)/i,
  /\bno (?:puedo|tengo (?:la )?capacidad (?:de|para)) (?:directamente )?(?:acceder|abrir|descargar|enviar|buscar|ver|cambiar|ejecutar|mostrar)|\bno tengo acceso/i,
  /\bnon (?:posso|sono in grado di) (?:direttamente )?(?:accedere|aprire|scaricare|inviare|cercare|vedere|modificare|eseguire|mostrare)|\bnon ho accesso/i,
  /\bnão (?:posso|consigo) (?:diretamente )?(?:acessar|abrir|baixar|enviar|pesquisar|buscar|ver|alterar|executar|mostrar)|\bnão tenho acesso/i,
  /لا (?:أستطيع|يمكنني) (?:الوصول|فتح|تحميل|تنزيل|إرسال|البحث|عرض|تغيير|تشغيل)|ليس لدي (?:وصول|إمكانية|القدرة)/,
]
const UNKNOWN: RegExp[] = [
  /\bI (?:do not|don['’]t) know\b|\bI (?:cannot|can['’]t|could not|couldn['’]t) (?:confirm|verify|tell|find out)\b/i,
  new RegExp(`\\bI (?:do not|don['’]t) ${SOFT}(?:have|know)\\b(?: (?:of|about))?(?: (?:any|enough|specific|reliable|official|detailed|further|more|the|that|exact|recent|current)){0,3} (?:information|details?|data|knowledge|news|answer|record)\\b`, 'i'),
  /\b(?:my|the) (?:current |own |internal )?(?:training(?: data)?|knowledge|information)\b[^.!?\n]{0,40}\b(?:cut-?off|goes (?:only )?(?:up )?to|only goes|ends|ended|stops|stopped|limited|does not (?:include|cover)|doesn['’]t (?:include|cover))\b/i,
  /\bknowledge cut-?off\b|\bas of my (?:last|latest|most recent|knowledge|training)\b/i,
  /\bI(?: am|['’]m) not (?:sure|aware|familiar|certain)\b(?! (?:what|which|who|if|whether) (?:you|this|that)\b)/i, /\bI have no (?:information|knowledge|record|data)\b/i,
  /\b(?:couldn['’]t|could not|didn['’]t|did not|was(?:n['’]t| not) able to|unable to) find\b[^.!?\n]{0,60}\b(?:information|results?|anything|details?|mention|answer|sources?|data)\b/i,
  /\byou (?:may|might) (?:want|need) to (?:check|visit|look|search)\b/i,
  /\bje n['’]ai (?:pas|aucune?) (?:d['’])?(?:information|connaissance|donnée|renseignement)/i, /\bmes (?:connaissances|données)\b[^.!?\n]{0,40}(?:s['’]arrêtent|jusqu|limitées)/i, /\bje n['’]ai (?:pas|rien) (?:pu )?trouv[ée]/i,
  /\bich habe (?:leider |dazu |derzeit ){0,2}(?:keine|nichts) (?:\p{L}+ )?(?:informationen|angaben|daten|gefunden|dazu gefunden)/iu, /\bmein (?:wissen|wissensstand|training)\b[^.!?\n]{0,40}(?:reicht|endet|stand)/i,
  /\bno tengo información|\bno (?:he )?enc(?:ontré|ontrado) información|\bnon ho (?:informazioni|trovato informazioni)|\bnão tenho informaç|\bnão encontrei informaç/i, /ليس لدي معلومات|لا أعرف|لم أجد/,
]

/** Whether an answer says that something can't be done, or that it isn't known. Only what stands outside of code counts. */
export function gaveUp(answer: string): 'cannot' | 'unknown' | null {
  const text = answer.slice(0, 6_000).replace(/```[\s\S]*?(?:```|$)/g, ' ').slice(0, 2_500)
  return CANNOT.some((r) => r.test(text)) ? 'cannot' : UNKNOWN.some((r) => r.test(text)) ? 'unknown' : null
}

const FROM = 'This note comes from the app, and the user doesn\'t see it or your last words.'
/** So often an answer is sent back at the most. */
const MOST = 2, SEARCHES = 3
/**
 * What the model hears instead of being finished, or null when its answer stands. `used`: the tools it called in this answer, in their order.
 * `since`: how many of them came after it was sent back the last time, or null when it never was. A model that looked again and stays with it is believed.
 */
export function backToTools(answer: string, o: { tools: string[]; used: string[]; sent: number; since: number | null }): string | null {
  if (!o.tools.length || o.sent >= MOST || o.since === 0) return null
  const kind = gaveUp(answer), web = o.tools.includes('search'), searches = o.used.filter((t) => t === 'search' || t === 'search_web').length
  if (!kind) return null
  if (!o.used.length) return `(${FROM} You said that you can't do or don't know something, but you didn't use a tool for it. Your tools here: ${o.tools.join(', ')}.${o.tools.includes('start_work') ? ' After start_work and the user\'s yes you can also use files, programs, pages and commands on this computer.' : ''} If one of them can do it or find it out, call it now. If none of them can, answer the user anew: what you can do instead, in one or two sentences, without explaining what you are. If you said no because it would hurt somebody, stay with that.)`
  if (kind === 'unknown' && web && searches > 0 && searches < SEARCHES) return `(${FROM} You gave up after ${searches === 1 ? 'one search' : `${searches} searches`}. Search again with other words: only the name of the thing and what it is, without words such as latest or version. Or open the page that fits best with read_page. Then answer the user anew. If that brings nothing either, say in one sentence what you looked for and that you didn't find it.)`
  return null
}

/** A picture that is said to be made or changed, or leave asked to make it, while nothing was drawn. */
const DREW: RegExp[] = [
  /\b(?:I(?:['’]ve| have)?|Done[.,!]? I(?:['’]ve| have)?) (?:just )?(?:updated|regenerated|redrawn|redrew|generated|drawn|drew|created|improved|adjusted|refined|made) (?:the |a |your |a new |another )?(?:new )?(?:generation|picture|image|drawing|version|photo|portrait)\b/i,
  /\b(?:shall|should) I (?:go ahead and )?(?:draw|generate|redraw|regenerate|create (?:a|the|another) (?:new )?(?:picture|image|version))\b|\b(?:would you like|do you want) me to (?:draw|generate|redraw|regenerate)\b/i,
  /\bI(?:['’]ll| will) (?:now )?(?:redraw|regenerate|draw|generate) (?:it|the (?:picture|image)|a new (?:picture|image|version))\b/i,
]
export function drewNothing(answer: string, o: { tools: string[]; used: string[]; sent: number; since: number | null; /** It was told how, and then stopped. */ ready?: boolean }): string | null {
  if (o.ready && o.tools.includes('make_pictures') && o.sent < MOST) return `(${FROM} Nothing is drawn yet. You only read how a picture is described. The image model is here and works. Call make_pictures now with the full description.)`
  if (!o.tools.includes('make_pictures') || o.used.includes('make_pictures') || o.sent >= MOST || o.since === 0) return null
  const text = answer.slice(0, 3_000).replace(/```[\s\S]*?(?:```|$)/g, ' ')
  return DREW.some((r) => r.test(text)) ? `(${FROM} You wrote about a picture as if it were made, or asked for leave to make it, but you didn't call make_pictures, so nothing new is there. A wish about a picture, or a complaint about one, is the order to draw: call make_pictures now.)` : null
}
