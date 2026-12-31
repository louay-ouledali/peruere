import type { Wanted } from './steps.ts'

/**
 * Whether a text asks for a step in an account. A wish counts only when every word around it is understood: the right verb, as a wish and not as a name
 * of something, together with the place or the thing it is about. "Publish this" is one, "The publish button does nothing" and "Make the page blue" are none.
 * What stays unknown is no wish, so the user is asked. A question costs one click, and a version that is out stays for ever.
 */
const set = (words: string): Set<string> => new Set(words.split(/\s+/).filter(Boolean).map(plain))
/** Small letters without accents, and the forms of the Arabic alif as one. */
export function plain(t: string): string { return t.normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0655\u0640]/g, '').normalize('NFC').replace(/[أإآ]/g, 'ا').replace(/[\u2019\u02bc`]/g, '\'').toLowerCase() }

/** Words that change nothing about a wish, by language. */
const FILL = set(`
  please pls kindly can could would will you u i we want wanna like need lets let's let us me go ahead and now right away just also all everything it this that these those them the a an my our your its to on onto at in into up of for from with as over by there here new whole complete entire current latest own so again too first finally directly yourself called named name under using via hey hi ok okay thanks thank yes
  bitte mal kannst konntest wurdest du sie ich wir mochte mochten will wollen hatte gern gerne jetzt gleich sofort alles das dies diese dieses diesen dieser es den dem der die des ein eine einen einem einer mein meine meinen meinem meiner unser unsere unseren auf zu zum zur in ins im an am bei von fur als mit neu neue neues neuen neuer ganze ganzen gesamte aktuelle aktuellen letzten auch noch einfach direkt namens und danke mir uns
  s'il te vous plait stp svp peux pourrais pouvez pourriez tu je nous veux voudrais aimerais il faut maintenant tout tous toute toutes ca cela ce cet cette ces le la les l un une des du de d mon ma mes notre nos sur a au aux dans en vers pour comme avec nouveau nouvelle nouveaux entier complet actuel aussi encore nomme nommee appele merci moi
  por favor puedes podrias puede quiero quisiera necesito que ahora todo todos toda todas esto eso este esta estos estas ese lo la los las el un una unos mi mis nuestro nuestra en a al del de para como con nuevo nueva nuevos entero completo actual tambien ya llamado llamada gracias me nos
  per favore puoi potresti voglio vorrei adesso ora subito tutto tutti questo questa questi queste quello lo gli i il un uno una mio mia miei mie nostro su sul sulla nel nella al alla come con nuovo nuova anche chiamato chiamata grazie
  voce pode poderia quero agora tudo isto isso este esta o os as um uma meu minha meus minhas no na nos nas ao para como com novo nova tambem chamado chamada obrigado
  alsjeblieft graag kun kan je jij ik wil nu alles dit dat deze het de een mijn onze op naar als met nieuwe nieuw ook genaamd
  من فضلك لو سمحت هل يمكنك ممكن اريد ان اريدك الان كل هذا هذه ذلك هذي على الى في عن مع باسم اسمه اسمها جديد جديدة لي لنا شكرا ثم لهذا لهذه dann haben hebben`)
/** What a project is made of. It fits every wish to send or publish and says nothing alone. */
const OBJECT = set(`
  commit commits change changes work code project folder files fix fixes update updates version package app site website page's result branch tag tags
  anderung anderungen arbeit projekt ordner datei dateien stand paket seite webseite website zweig
  modification modifications changements travail projet dossier fichier fichiers paquet
  cambio cambios trabajo codigo proyecto carpeta archivo archivos paquete sitio rama
  modifica modifiche lavoro codice progetto cartella pacchetto sito ramo
  mudanca mudancas alteracoes trabalho codigo projeto pasta arquivos pacote
  wijziging wijzigingen werk map bestanden pakket
  التغييرات تغييراتي التعديلات تعديلاتي المشروع مشروعي المجلد الملفات الكود الحزمة الموقع الفرع`)
const VISIBLE = set('public private internal visible open source offentlich offentliches offentliche offentlichen privat privates private privaten sichtbar prive privee publique visible publico publica privado privada pubblico pubblica privato privata openbaar openbare prive عام عامة عاما خاص خاصة خاصا علني علنيا')
const REPO = set('repo repos repository repositories repositorium depot depots repositorio repositorios archivio مستودع المستودع مستودعا مستودعي')
/** Places by the name the steps use. The word of a place in a wish has to be the place of the step. */
const PLACES: Record<string, Set<string>> = {
  GitHub: set('github gh gist gists جيتهاب غيتهاب'), GitLab: set('gitlab'), git: set('git github gitlab origin remote upstream bitbucket codeberg جيتهاب غيتهاب'), npm: set('npm npmjs'), 'crates.io': set('crates crates.io cargo'), PyPI: set('pypi'), RubyGems: set('rubygems'), NuGet: set('nuget'), Maven: set('maven'),
  Docker: set('docker dockerhub registry ghcr'), Vercel: set('vercel'), Netlify: set('netlify'), Firebase: set('firebase'), Cloudflare: set('cloudflare wrangler'), Heroku: set('heroku'), 'Fly.io': set('fly fly.io'), Railway: set('railway'), Surge: set('surge'), Kubernetes: set('kubernetes cluster k8s'), Terraform: set('terraform'),
}
const PLACE = new Set(Object.values(PLACES).flatMap((p) => [...p]))
/** Out there, whatever the place is called. */
const ONLINE = set('online live internet web net netz netzwerk hoch raus ligne linea rete cloud الانترنت اونلاين')
const HOSTS = new Set(['GitHub', 'GitLab', 'git']), STORES = new Set(['npm', 'crates.io', 'PyPI', 'RubyGems', 'NuGet', 'Maven'])
const PACK = set('package paket paquet paquete pacchetto pacote pakket الحزمة')

/** `clear` verbs say it alone. The `wide` ones mean anything, so they need one of `keys` beside them. */
interface Kind { clear: Set<string>; wide: Set<string>; keys: Set<string>[]; more?: Set<string>; /** Free words may follow, such as what an issue is about. */ loose?: true }
const kind = (clear: string, wide: string, keys: Set<string>[], more = '', loose?: true): Kind => ({ clear: set(clear), wide: set(wide), keys, more: set(more), ...(loose ? { loose } : {}) })
const PUTS = 'put bring get send stell stelle leg lege lad lade laden bring bringe schick schicke mets mettre mettez envoie envoyer passe pon poner sube subir manda metti mettere manda carica coloca colocar envia enviar zet stuur ضع حط ارسل'
const MAKES = 'make create set start open mach mache machen erstell erstelle erstellen anlegen leg lege cree creer creez fais faire ouvre crea crear haz abre hacer creare fai cria criar faca maak اعمل انشئ افتح'
const PUSHES = 'push upload pushe pushen hochladen pousse pousser poussez televerse televerser empuja subir sube carica caricare ارفع ادفع'
const PUBLISHES = 'publish deploy ship release veroffentliche veroffentlichen deploye deployen publizieren publie publier publiez deploie deployer publica publicar publicalo despliega desplegar pubblica pubblicare pubblicalo distribuisci publique implanta publiceer publiceren انشر'
const KINDS: Record<Wanted, Kind> = {
  push: kind(`${PUSHES} publish veroffentliche veroffentlichen publie publier publica pubblica انشر`, `${PUTS} sync synchronisiere synchronise sincroniza save speichere sichere enregistre sauvegarde guarda salva احفظ`, [PLACE, ONLINE, set('commits')]),
  publish: kind(`${PUBLISHES} ${PUSHES}`, `${PUTS} ${MAKES} go take turn`, [REPO, PLACE, ONLINE, VISIBLE]),
  release: kind('release publish veroffentliche veroffentlichen publie publier publica publicar pubblica publiceer انشر', `${MAKES} draft cut tag add upload lade`, [set('release releases veroffentlichung lanzamiento rilascio lancamento اصدار اصدارا الاصدار')], 'release veroffentlichung version versione file datei fichier archivo asset الملف ملف'),
  share: kind('invite share einladen teile teilen freigeben partage partager comparte compartir condividi partilha deel شارك ادع', 'add give let lade lad fuge fug ajoute ajouter donne anade agrega aggiungi adiciona convida invita voeg اضف', [REPO, PLACE, set('ein hinzu collaborator collaborators access mitarbeiter zugriff acces collaborateur acceso colaborador accesso')], 'collaborator access read write mitarbeiter zugriff person user'),
  visibility: kind('', `${MAKES} change turn switch keep setze stelle stell andere rends rendre passe pon hacer cambia rendi metti torna deixa maak zet اجعل غير`, [VISIBLE], 'visibility everybody everyone sichtbar visibilite visibilidad'),
  delete: kind('', 'delete remove erase drop destroy losche loschen entferne entfernen supprime supprimer enleve efface elimina eliminar borra borrar cancella rimuovi apaga apagar exclui remova verwijder wis unpublish احذف امسح ازل', [REPO, PLACE, set('branch release tag issue gist deployment image package zweig rama branche ramo paquete paket الفرع الاصدار')], 'any more anymore mehr old online remote issue release gist image deployment don\'t need brauche'),
  send: kind('', 'send mail email write forward reply schick schicke sende senden schreib schreibe envoie envoyer ecris envia enviar manda escribe invia scrivi escreve stuur schrijf ارسل اكتب ابعث', [set('mail email e-mail message mails nachricht courriel message correo mensaje messaggio mensagem bericht file datei رسالة بريد ايميل')], '', true),
  reply: kind('', 'reply answer comment respond write review antworte antworten beantworte kommentiere schreib schreibe reponds repondre commente ecris responde responder comenta rispondi commenta responda antwoord رد اجب علق اكتب', [set('issue issues pr pull request comment mail email message thread ticket nachricht kommentar commentaire correo comentario commento bericht الرسالة رسالة التعليق')], '', true),
  merge: kind('merge merges mergen zusammenfuhren fusionne fusionner fusiona fusionar unisci integra ادمج', 'bring fuhre', [set('zusammen')], 'pr prs pull request requests merge anfrage demande solicitud richiesta main master طلب السحب'),
  open: kind('', `${MAKES} report file melde eroffne eroffnen signale ouvrir reporta apri segnala abrir abre افتح`, [set('issue issues ticket pr prs pull request bug-report')], '', true),
  change: kind('', `change edit update rename set close reopen assign label archive enable disable add turn andere benenne schliesse aktualisiere archiviere setze modifie renomme ferme change mets archive cambia renombra cierra actualiza archiva modifica rinomina chiudi aggiorna altera renomeia fecha wijzig hernoem sluit غير عدل اغلق`, [REPO, PLACE, set('issue issues pr pull request')], 'title description topic topics label settings name titel beschreibung titre titulo descripcion titolo setting', true),
  'sign-in': kind('login logout signin signout anmelden abmelden einloggen ausloggen', 'sign log switch connect melde logge connecte deconnecte inicia cierra accedi esci سجل', [set('in out account ab an ein aus konto compte sesion cuenta account الدخول الخروج')], 'account konto'),
}
/** These are names of things as often as verbs. */
const NOUNS = set('push upload deploy release publish merge login logout commit'), ARTICLE = set('the a an my this that your last der die das den ein eine einen mein dieser le la les un une mon ce el los una mi il lo uno mio o os as um uma het de een')
const AIM = set('to zu pour para per por om te لكي')
/** A condition the model can check by itself. One about a user who clicks describes the program. */
const WHEN = /^\s*(?:if|when|once|wenn|sobald|si|quand|cuando|se|quando|als|اذا)(?!\p{L}).*(?:test|check|build|work|pass|green|klapp|lauf|durch|marche|reuss|funciona|prueba|passano|passam|نجح)/u
/** A part of code, or something on a page. Beside a thing it says that the program is meant and not the account. */
const CODE = /^(button|page|link|list|function|class|component|script|test|tests|template|form|field|table|menu|icon|badge|view|model|method|module|route|endpoint|api|handler|dialog|modal|footer|header|screen|text|label|error|bug|notes|workflow|action|hook|job|folder|knopf|taste|seite|liste|funktion|klasse|skript|formular|tabelle|vorlage|fehler|schaltflache|bouton|fonction|classe|formulaire|tableau|erreur|modele|boton|funcion|clase|pagina|lista|formulario|tabla|bottone|funzione|modulo|botao|funcao|knop|functie|زر|صفحة|دالة|قائمة|اختبار|نموذج)s?$/
/** The words before stand in a sentence about what something else shall do. */
const UNDER = /(?<!\p{L})(to|that|which|who|where|when|if|so|can|lets|for|with|zum|um|damit|dass|wenn|mit|fur|pour|qui|que|si|avec|para|cuando|con|per|che|se|quando|om|die|als|لكي|التي|الذي|اذا|عندما)(?!\p{L})/u
const WANTS = /^[^\p{L}\p{N}]*(?:(?:please|bitte|hey|hi|ok|okay|so|now|jetzt|yes|ja|oui|si)[\s,]+)*(?:(?:can|could|would|will) you(?: please)? |i(?:'d| would)? (?:want|like|need)(?: you)? to |(?:kannst|konntest|wurdest) du |ich (?:will|mochte)(?:, dass du)? |(?:peux|pourrais)[- ]tu |(?:tu peux|je veux|je voudrais)(?: que tu)? |(?:puedes|podrias|quiero(?: que)?) |(?:puoi|potresti|voglio(?: che)?) |(?:pode|poderia|quero(?: que)?) |(?:kun|kan) je |(?:هل )?(?:يمكنك|ممكن|اريدك? ان) )?/u
const NOT = /(?<![\p{L}\p{N}])(don'?t|do not|dont|not|never|without|instead|no need|nothing|before|until|unless|except|nichts?|kein\w*|ohne|nie|niemals|bevor|statt|ne|n|n'\w+|pas|rien|sans|jamais|avant|no|sin|nada|nunca|antes|non|senza|niente|mai|prima|nao|sem|niet|geen|niets|zonder|لا|لم|لن|بدون|دون|ليس|قبل)(?![\p{L}\p{N}])/u
/** Asks how something is done or what would happen, tells of the past, or asks whether it was done. */
const ASKED = /(?<![\p{L}\p{N}])(how|why|what|whether|explain|describe|(?:can|may|could|should|shall|did|do|does|have|has) (?:i|we|it|the)|did you|have you|wie|warum|wieso|was|ob|erklar\w*|(?:soll|kann|darf|muss|sollte) (?:ich|man|wir)|hast du|comment|pourquoi|quoi|qu'est|quel\w*|expliqu\w*|(?:puis|dois|peut|as)[- ](?:je|on|tu)|como se|como puedo|como hago|que pasa|por que|explica\w*|puedo|debo|come si|come posso|perche|cosa|spiega\w*|posso|devo|o que|hoe|waarom|wat|كيف|لماذا|ماذا|ما|اشرح|هل (?!يمكنك|ممكن))(?![\p{L}\p{N}])/u
const THEN = /(?<!\p{L})(?:and then|then|afterwards|und dann|(?<=[,،]\s*)dann|danach|et puis|puis|ensuite|y luego|luego|despues|e poi|poi|depois|daarna|en dan|ثم|وبعدها|بعدها)(?!\p{L})/gu, BUT = /(?<!\p{L})(?:but|aber|mais|pero|ma|mas|maar|لكن)(?!\p{L})/gu
const AND = /(?<!\p{L})(?:and|und|et|y|e|en(?= (?:push|publi|zet|stuur))|&|\+)(?!\p{L})|(?<!\p{L})و(?=(?:ارفع|ادفع|انشر|احذف|ارسل)(?!\p{L}))/gu

/** `at` and `names` are of the step, `known` are names of the project: they may stand in a wish without making it another one. */
export interface About { at?: string; names?: string[]; known?: string[] }
const wordsOf = (t: string): string[] => t.match(/[\p{L}\p{N}_@/][\p{L}\p{N}_@/.'-]*/gu)?.map((w) => w.replace(/[.'-]+$/, '')) ?? []

/** "I want this online" names no verb, but means one. */
const HAVE = /^([^\p{L}\p{N}]*)(?:i (?:want|need|would like)|i'd like|ich (?:will|mochte|hatte gern)|je (?:veux|voudrais)|quiero|voglio|vorrei|quero|ik wil|اريد)\s+(?=(?:this|it|the|my|das|dies\w*|es|den|die|mein\w*|ca|cela|ce|le|la|mon|ma|esto|este|el|mi|questo|il|isto|o|meu|dit|het|mijn|هذا|هذه)(?!\p{L})(?!\s+(?:to|que|che)(?!\p{L})))/u
export function wishes(wanted: Wanted, text: string, about: About = {}): boolean {
  // What stands in quotes, in code or behind an arrow belongs to somebody else. A single name in quotes stays.
  let t = plain(text.replace(/```[\s\S]*?(?:```|$)/g, '\n').replace(/^\s*>.*$/gm, '')).replace(/["“”„«»]([^"“”„«»\n]*)["“”„«»]/g, (_, x: string) => (/\s/.test(x.trim()) ? ' §quote ' : ` ${x} `)).replace(/(?<![\p{L}\p{N}])'([^'\n]+)'(?![\p{L}\p{N}])/gu, (_, x: string) => (/\s/.test(x.trim()) ? ' §quote ' : ` ${x} `))
  // In something long that was pasted, only its beginning and its end are likely to be the user's own words.
  if (t.length > 2_000) t = `${t.slice(0, 400).replace(/[^.!?\n]*$/, '')}\n${t.slice(-400).replace(/^[^.!?\n]*/, '')}`
  const own = new Set([...(about.names ?? []), ...(about.known ?? [])].flatMap((n) => { const p = plain(n); return [p, ...wordsOf(p), ...p.split('/')] })), named = new Set((about.names ?? []).flatMap((n) => { const p = plain(n); return [p, ...p.split('/')] }).filter((n) => !about.known?.some((k) => plain(k) === n)))
  let yes = false
  for (const sentence of t.match(/[^.!?؟;\n]+(?:\.(?=[\p{L}\p{N}])[^.!?؟;\n]*)*[!?؟]?/gu) ?? []) {
    // Behind a colon stands a list or something that is quoted.
    const colon = sentence.search(/:(?!\/\/)/), whole = (colon < 0 ? sentence : sentence.slice(0, colon)).replace(/[!?؟]$/, '').replace(HAVE, wanted === 'push' || wanted === 'publish' ? '$1put ' : '$&'), start = WANTS.exec(whole)?.[0].length ?? 0
    // Commas, "then" and "but" begin anew. What was taken back or only asked before counts for the rest of the sentence.
    let before = '', loud = ''
    const parts = whole.slice(start).replace(BUT, ' ‖ ').replace(THEN, ' ¦ ').split(/(,|،|‖|¦)/)
    for (let i = 0; i < parts.length; i += 2) {
      const by = i ? parts[i - 1]! : '', part = parts[i]!
      if (by === ',' && WHEN.test(before) && !/user|click|klick|clique|clic|nutzer|مستخدم/.test(before)) before = ''
      if (by === '¦' && !/(?<!\p{L})(script|button|function|workflow|action|hook|job|command|skript|knopf|funktion|bouton|fonction|commande|boton|funcion|bottone|botao|knop|زر|دالة)(?!\p{L})/u.test(before)) before = ''
      let from = 0
      for (const cut of [...[...part.matchAll(AND)].map((m) => [m.index, m.index + m[0].length] as const), [part.length, part.length] as const]) {
        const clause = part.slice(from, cut[0])
        from = cut[1]
        const verdict = one(KINDS[wanted], clause, about, own, named)
        if (verdict !== null) {
          // "Don't push yet" takes it back, whatever else was said.
          if (NOT.test(clause) || NOT.test(loud)) return false
          if (verdict && !ASKED.test(`${whole.slice(0, start)}${before} ${clause}`) && !UNDER.test(before)) yes = true
        }
        loud = /(?<!\p{L})(?:don'?t|do not|dont|never|nicht|ne|n|pas|no|non|nao|niet|لا)(?!\p{L})/u.test(clause) ? clause : by === '‖' ? '' : loud
        before += ` ${clause}`
      }
      loud = parts[i + 1] === '‖' ? '' : loud
    }
  }
  return yes
}
/** null: no verb of this kind. false: the word is there, but not as a wish that is understood. */
function one(k: Kind, clause: string, about: About, own: Set<string>, named: Set<string>): boolean | null {
  const w = wordsOf(clause), at = w.findIndex((x) => k.clear.has(x) || k.wide.has(x))
  if (at < 0) return null
  const { at: place } = about, keyed = (x: string): boolean => k.keys.some((s) => s.has(x)) || named.has(x)
  let good = false
  for (let v = at; v < w.length; v++) {
    const clear = k.clear.has(w[v]!)
    if (!clear && !k.wide.has(w[v]!)) continue
    // "The push", "my last release": a thing, not a wish.
    if (NOUNS.has(w[v]!) && v > 0 && ARTICLE.has(w[v - 1]!)) continue
    // "A button to publish it" says what the button is for. "I want you to" is cut off before.
    if (v > 0 && AIM.has(w[v - 1]!)) continue
    const rest = w.filter((_, i) => i !== v), plainly = (x: string): boolean => FILL.has(x) || OBJECT.has(x) || own.has(x) || keyed(x) || REPO.has(x) || PLACE.has(x) || VISIBLE.has(x) || ONLINE.has(x) || !!k.more?.has(x) || /^#?v?\d[\w.-]*$/.test(x)
    const key = rest.findIndex(keyed)
    if (k.loose) {
      // What it is about can be any words. Up to the thing itself all has to be clear, except a name or two.
      const strange = key < 0 ? [] : rest.slice(0, key).filter((x) => !plainly(x))
      good ||= key >= 0 && rest.slice(0, v).every(plainly) && strange.length <= 2 && !strange.some((x) => CODE.test(x) || UNDER.test(x)) && !CODE.test(rest[key + 1] ?? '') && !/^(is|are|was|does|fails?|ist|est|es|e)$/.test(rest[key + 1] ?? '')
    } else good ||= (clear || key >= 0) && rest.every(plainly)
  }
  if (good && place) {
    const said = w.filter((x) => PLACE.has(x)), here = PLACES[place]
    // The user named a place, and it is another one.
    if (said.length && here && !said.some((x) => here.has(x))) return false
    if (w.some((x) => REPO.has(x)) && !HOSTS.has(place) && here) return false
    if (w.some((x) => PACK.has(x)) && HOSTS.has(place) && !said.length && !w.some((x) => REPO.has(x)) && k === KINDS.publish) return false
    if (w.some((x) => ONLINE.has(x)) && STORES.has(place) && !said.length) return false
  }
  return good
}

/** A short yes to what the model asked, and nothing else in it. */
const YES = /^[^\p{L}\p{N}]*(yes|yeah|yep|yup|sure|ok|okay|go|go ahead|do it|do that|please do|correct|right|exactly|confirmed?|ja|jo|klar|genau|mach|mach das|mach es|passt|gerne|oui|d'accord|vas-y|fais[- ]le|exact|si|claro|dale|hazlo|va bene|certo|fallo|sim|pode|faz|prima|doe maar|نعم|اي|اجل|تمام|موافق|حسنا|افعل)(?![\p{L}\p{N}])/u
const DOING = set('yes sure do it that so go ahead ja klar mach es das oui fais le vas-y si claro hazlo dale fallo certo sim doe maar نعم افعل ذلك تمام')
export function saysYes(text: string): boolean { const t = plain(text).trim(); return t.length <= 60 && YES.test(t) && !NOT.test(t.replace(YES, '')) && wordsOf(t.replace(YES, '')).every((w) => FILL.has(w) || DOING.has(w)) }
const OFFER = /^.*?(?<!\p{L})(?:shall i|should i|may i|can i|do you want me to|would you like me to|want me to|soll ich|darf ich|mochtest du, dass ich|dois-je|puis-je|veux-tu que je|voulez-vous que je|quieres que|debo|puedo|vuoi che|devo|posso|quer que eu|devo|zal ik|هل اقوم ب|هل تريد ان|هل)(?!\p{L})/u
/** The last questions of an answer, as the wishes they would be if the user had said them. */
export function offered(answer: string): string[] { return (plain(answer.slice(-800)).match(/[^.!?؟\n]+(?:\.(?=\p{L})[^.!?؟\n]*)*[?؟]/gu) ?? []).slice(-2).filter((q) => OFFER.test(q)).map((q) => q.replace(OFFER, '').replace(/[?؟]\s*$/, '')) }
