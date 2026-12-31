import type { Grade, SessionKind, Weight, WorkKind } from '@app/shared'
import { fold } from '../sessions/search.ts'

/** What a grader gets to see. Only the words of the user, never those of a file or a page. */
export interface Task { text: string; session: SessionKind; folder: boolean; pictures: number; /** Letters in the documents that came along. */ documents: number; /** The grade of the task before in this chat, when there was one. */ before?: Grade }
/** Says how hard a task is. It never names a model: the measured numbers decide that. Another grader can take the place of this one. */
export interface Grader { readonly name: string; grade(task: Task): Grade | Promise<Grade> }

/** Where easy ends and where hard begins. Found on the first forty messages of the tests, and checked with forty others. */
const MIDDLE = 0.28, TOP = 0.57
export const stepOf = (hard: number): Weight => (hard < MIDDLE ? 0 : hard < TOP ? 1 : 2)

/** Whole words in small letters and without accents. One that ends with * stands for all its endings. */
const words = (list: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.trim().split(/\s*[|\n]\s*/).map((w) => fold(w).replaceAll('ß', 'ss').replace(/\*/g, '\\p{L}*').replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'u')

const TALK = words(`hi | hello | hey | thanks | thank you | good morning | good evening | good night | how are you | tired | bored | lonely
hallo | guten morgen | guten abend | guten tag | danke* | wie geht* | mude
bonjour | bonsoir | salut | merci | ca va | fatigue*
hola | buenos dias | buenas tardes | buenas noches | gracias | que tal | cansad*
مرحبا | مرحباً | السلام عليكم | صباح الخير | مساء الخير | شكرا | شكراً | كيف حالك`)
const TEXTWORK = words(`translate* | correct this | correct my | typos | typo | spelling | grammar | shorten* | rephrase* | rewrite this | summarize* | summarise* | sum up | synonym* | write a* email | write a* message | write a* mail | friendlier
ubersetze* | ubersetzt | korrigiere* | rechtschreibung | kurze* | umformulier* | fasse | zusammenfassen | synonyme* | schreib* eine mail | schreib* eine nachricht | freundlicher
traduis* | traduire* | corrige* | orthographe | raccourci* | reformule* | resume* | synonyme* | ecris un mail | ecris un message
traduce* | traducir* | corrige* | ortografia | acorta* | resume* | resumir | sinonimo* | escribe un correo | escribe un mensaje
ترجم | ترجمي | صحح | صححي | اختصر | لخص | لخصي | اكتب رسالة`)
const NEWS = words(`latest | newest | news | today | yesterday | this week | this month | right now | currently | price of | prices | weather | who won | release date | out yet
neueste* | aktuell* | nachrichten | heute | gestern | diese woche | preis | preise | wetter | wer hat gewonnen
dernier* | derniere* | actualite* | aujourd'hui | hier | cette semaine | prix | meteo | qui a gagne
ultim* noticia* | noticias | ultimo* | ultima* | hoy | ayer | esta semana | precio* | tiempo hace | quien gano
أحدث | آخر | أخبار | اليوم | أمس | هذا الأسبوع | سعر | أسعار | الطقس | من فاز`)
const SUMS = words(`calculate* | how much is | percent | percentage | average | equation | solve | integral | derivative | probability | interest rate | sum of | add up
berechne* | rechne* | prozent | durchschnitt | gleichung | lose | wahrscheinlichkeit | zinsen | summe
calcule* | pour cent | pourcentage | moyenne | equation | resous | probabilite | interets | somme
calcula* | por ciento | porcentaje | promedio | ecuacion | resuelve | probabilidad | intereses | suma
احسب | احسبي | نسبة | بالمئة | متوسط | معادلة | احتمال | مجموع`)
const CODEWORK = words(`code | function | bug | debug* | script | regex | compile* | refactor* | unit test* | test fails | tests fail | failing test* | stack trace | api | sql | python | javascript | typescript | java | html | css | rust | class
funktion | skript | fehlermeldung | programmier* | quelltext | test schlagt fehl | tests schlagen fehl
fonction | programme* | test echoue | tests echouent | message d'erreur
funcion | programa* | codigo | prueba falla | pruebas fallan
كود | الكود | دالة | برمج* | برنامج | خطأ برمجي | سكربت`)
const PLAN = words(`plan | plans | strategy | compare* | pros and cons | analyse* | analyze* | evaluate* | review | architecture | design a | business plan | outline | step by step | prove | proof | why does | explain why | should i | decide | trade-offs
strategie | vergleiche* | vor- und nachteile | analysiere* | bewerte* | prufe | architektur | entwirf | gliederung | schritt fur schritt | beweise* | warum | erklare warum | soll ich | entscheide*
planifie* | compare* | avantages | inconvenients | analyse* | evalue* | verifie | concois | etape par etape | prouve* | demontre* | pourquoi | explique pourquoi | dois-je | decider
planifica* | estrategia | compara* | ventajas | desventajas | analiza* | evalua* | revisa | disena* | paso a paso | demuestra* | por que | explica por que | deberia | decidir
خطة | استراتيجية | قارن | قارني | مزايا | عيوب | حلل | قيّم | صمم | خطوة بخطوة | أثبت | لماذا | اشرح لماذا | هل يجب`)
/** These make a task hard whatever it is about. */
const HARD = words(`show that | justify | prove | proof | refactor* | architecture | optimize* | optimise* | race condition | deadlock | memory leak | migrate* | migration | concurrency | distributed | algorithm | contract | legal | diagnosis | thesis | in depth | in detail | thorough* | whole project | entire project | all files | every file | without breaking | security
zeige dass | zeige, dass | begrunde* | beweise* | beweis | architektur | optimiere* | migriere* | migration | nebenlaufig* | algorithmus | vertrag | rechtlich* | diagnose | ausfuhrlich* | grundlich* | ganze projekt | gesamte projekt | alle dateien | sicherheit
montre que | justifie* | prouve* | demontre* | architecture | optimise* | migrer | migration | algorithme | contrat | juridique* | diagnostic | en detail | approfondi* | tout le projet | tous les fichiers | securite
demuestra* | arquitectura | optimiza* | migra* | algoritmo | contrato | legal* | diagnostico | a fondo | en detalle | todo el proyecto | todos los archivos | seguridad
بين أن | بيّن أن | أثبت | برهن | حسّن | خوارزمية | عقد | قانوني | قانونية | تشخيص | بالتفصيل | المشروع بالكامل | المشروع كله | كل الملفات | أمان`)
/** These say that it is small. */
const EASY = words(`quick* | simple | short | small | just | only | one sentence | briefly | easy | joke | list of
kurz* | einfach* | schnell* | klein* | nur | ein satz | witz | liste
vite | simple* | court* | petit* | juste | seulement | une phrase | blague | liste
rapido | rapida | simple* | corto | corta | pequen* | solo | una frase | chiste | lista
بسرعة | بسيط | بسيطة | قصير | قصيرة | فقط | جملة واحدة | نكتة | قائمة`)
/** One thing after another. */
const THEN = /(?<![\p{L}\p{N}])(?:and then|then|after that|afterwards|finally|also|dann|danach|anschliessend|zum schluss|ausserdem|puis|ensuite|apres cela|enfin|aussi|luego|despues|finalmente|ademas|ثم|بعد ذلك|واخيرا|وأخيرا|كذلك)(?![\p{L}\p{N}])/gu
const CODE = /```|(^|\n)\s*(import |def |class |function |const |let |var |#include|SELECT |<\w+[ >])|[;{}]\s*(\n|$)|=>|\w\(\)|(error|exception|traceback)\b.*[:\d]|segmentation fault/i
/** Points back to the task before. */
const SAME = words(`again | once more | go on | continue | the same | same for | same thing | now the other | do it | do that | yes | yes please | ok | okay | go ahead | try again | keep going | the next one | what about the
nochmal | noch einmal | weiter | mach weiter | dasselbe | das gleiche | genauso | jetzt die andere | mach das | ja | ja bitte | versuch* es
encore | encore une fois | continue* | la meme chose | pareil | maintenant l'autre | fais-le | oui | vas-y | reessaie
otra vez | de nuevo | sigue | continua | lo mismo | igual para | ahora el otro | hazlo | si | si por favor | adelante | intentalo
مرة أخرى | مجددا | مجدداً | أكمل | استمر | تابع | نفس الشيء | نفسه | الآن الآخر | افعل ذلك | نعم | حاول`)
/** The user says that the last answer was no good. */
const WRONG = words(`that's wrong | thats wrong | that is wrong | this is wrong | it's wrong | it is wrong | answer is wrong | not right | not correct | incorrect | doesn't work | does not work | didn't work | still fails | still broken | still wrong | you made a mistake | not what i asked | not what i meant
das ist falsch | stimmt nicht | nicht richtig | funktioniert nicht | geht nicht | immer noch falsch | klappt nicht | nicht was ich
c'est faux | ce n'est pas correct | pas juste | ne marche pas | ne fonctionne pas | toujours pas | ce n'est pas ce que
esta mal | es incorrecto | no es correcto | no funciona | sigue fallando | te equivocaste | no es lo que
هذا خطأ | خطأ | غير صحيح | لا يعمل | لم يعمل | ما زال لا يعمل | ليس هذا ما`)

/** Asks for a judgement and not only for a fact: a comparison, a check, an opinion, a profile. */
const JUDGE = words(`compare* | comparison | check | review* | evaluate* | assess* | judge | rate | analyse* | analyze* | analysis | what do you think | your opinion | your view | what stands out | profile | strengths | weaknesses | weak | is it any good | is it good | how good | fit | fits | suitable | recommend* | should i | critique | feedback | who is
vergleich* | pruf* | uberpruf* | bewert* | beurteil* | einschatz* | analysier* | analyse | was haltst du | was denkst du | deine meinung | was fallt * auf | profil | starken | schwachen | schwach | wie gut | passt | passen | geeignet | empfiehl* | empfehl* | soll ich | kritik | wer ist
compare* | comparaison | verifie* | evalue* | juge | analyse* | que penses-tu | qu'en penses-tu | ton avis | votre avis | profil | points forts | points faibles | faible* | convient | recommand* | dois-je | critique* | qui est
compara* | comparacion | revisa* | evalua* | analiza* | que piensas | que opinas | tu opinion | perfil | puntos fuertes | puntos debiles | encaja | adecuad* | recomiend* | deberia | critica | quien es
confronta* | valuta* | analizza* | cosa ne pensi | profilo | avalia* | analisa* | o que acha | vergelijk* | beoordeel* | wat vind je
قارن | قيم | قيّم | حلل | راجع | ما رأيك | رأيك | نقاط القوة | نقاط الضعف | مناسب | هل يجب | من هو`)
export function asksJudgement(text: string): boolean { return JUDGE.test(plainOf(text.length > 3_000 ? `${text.slice(0, 1_500)}\n${text.slice(-1_500)}` : text)) }

/** "with the costs, the risks and a recommendation": one answer that has to cover several things. */
const COVERS = /(?<![\p{L}\p{N}])(?:with|including|covering|mit|samt|inklusive|avec|y compris|con|incluyendo|incluid[oa]s?|مع)(?![\p{L}\p{N}])[^.?!؟\n]*[,،][^.?!؟\n]*(?:\s(?:and|und|et|y)\s|\sو)/u
/** An example, a form or a name in the middle of an order makes it clearer, not longer. */
const GIVEN = /\{[^{}]{0,200}\}|"[^"\n]{0,80}"|«[^»\n]{0,80}»|„[^“\n]{0,80}“/g
/** Names the file it is about or shall make. */
const FILE = /[\p{L}\p{N}_-]\.[a-z][a-z0-9]{1,4}(?![\p{L}\p{N}])/u
/**
 * An order for work in a folder that names its files says what to do step by step. That is a middle task however long it is, unless something in it is hard.
 * One that only tells of a trouble leaves the finding out to the model, so there the length still counts.
 */
const MOST_BY_LENGTH = 0.18

const plainOf = (text: string): string => fold(text.slice(0, 6_000)).replace(/[’`´]/g, '\'').replaceAll('ß', 'ss').trim()
const lengthOf = (plain: string): number => plain.split(/\s+/).filter(Boolean).length + (plain.match(/[\u3040-\u30ff\u4e00-\u9fff]/g)?.length ?? 0) / 2

/** "That is wrong", as the message itself or at its start. In a longer text it is about something else. */
export function saysWrong(text: string): boolean { const p = plainOf(text); return WRONG.test(p.slice(0, 90)) && (lengthOf(p) <= 40 || WRONG.test(p.slice(0, 40))) }
/** "Do it again", "now the same for the other file": it has no weight of its own and takes that of the task before. */
export function goesOn(text: string): boolean { const p = plainOf(text); return lengthOf(p) <= 12 && SAME.test(p) && !CODE.test(text) }

/** The first grader: rules in code. It takes no time, needs no model, and says itself when it is unsure. */
export const rules: Grader = {
  name: 'rules',
  grade({ text, session, folder, pictures, documents, before }) {
    if (before && (goesOn(text) || saysWrong(text))) return before
    const plain = plainOf(text), length = lengthOf(plain), start = plain.slice(0, 240), work = session === 'work'
    const has = (r: RegExp): boolean => r.test(plain)
    const code = CODE.test(text) || has(CODEWORK), sums = has(SUMS) || /\d\s*[-+*/×÷]\s*\d/.test(plain) || (text.includes('?') || text.includes('؟')) && (plain.match(/\d+(?:[.,: ]\d+)*/g)?.length ?? 0) >= 3, plan = has(PLAN), covers = plan && COVERS.test(plain)
    // The order at the start counts more than words in the text it is about.
    const kind: WorkKind = pictures ? 'pictures' : documents > 2_000 ? 'document' : TEXTWORK.test(start) && !CODE.test(text) ? 'words' : code ? 'code' : length <= (work ? 3 : 14) && TALK.test(start) && !plan ? 'talk' : work && folder ? 'work' : has(NEWS) && length <= 20 && !covers ? 'news' : sums ? 'sums' : plan ? 'plan' : work ? 'work' : 'facts'
    const base: Record<WorkKind, number> = { talk: 0.05, words: 0.15, facts: 0.2, news: 0.25, sums: 0.38, code: 0.45, plan: 0.5, document: 0.42, pictures: 0.3, work: 0.35 }
    let hard = base[kind], marks = 0
    const add = (n: number): void => { hard += n; marks++ }
    if (has(HARD)) add(kind === 'words' ? 0.1 : 0.28)
    if (kind === 'code' && plan) add(0.12)
    const sofar = hard, order = kind === 'work' ? text.replace(GIVEN, ' ') : text, size = kind === 'work' ? lengthOf(plainOf(order)) : length
    if (covers && kind === 'plan') add(0.15)
    const then = plain.match(THEN)?.length ?? 0, items = text.match(/(^|\n)\s*(?:[-*•]|\d+[.)])\s+\S/g)?.length ?? 0
    if (then) add(Math.min(0.2, then * 0.08))
    if (items >= 2) add(Math.min(0.25, items * 0.05))
    // Whoever describes their case in many words, or asks for several things at once, wants more than a quick answer. In a text to be corrected it means nothing.
    if (kind !== 'words' && kind !== 'talk') {
      if (size > 18) add(size > 32 ? 0.22 : 0.1)
      const parts = order.split(/[.!?؟;:\n](?:\s|$)|[,،]\s/).filter((x) => x.trim().length > 12).length
      if (parts > 3) add(Math.min(0.25, (parts - 3) * 0.08))
    }
    if (kind === 'work' && FILE.test(plain)) hard = Math.min(hard, sofar + MOST_BY_LENGTH)
    if (documents > 40_000) add(0.15)
    if (kind !== 'talk' && !covers && length <= 25 && has(EASY)) add(-0.15)
    hard = Math.min(1, Math.max(0, hard))
    // Near a border, and with nothing that speaks for one side, it is a guess.
    const edge = Math.min(Math.abs(hard - MIDDLE), Math.abs(hard - TOP))
    return { kind, hard: Math.round(hard * 100) / 100, sure: Math.min(1, Math.round((0.45 + Math.min(0.35, edge * 2.5) + Math.min(0.2, marks * 0.1)) * 100) / 100) }
  },
}
