import type { Half, Mix } from '@app/shared'
import { fold } from '../sessions/search.ts'

/** The rule in one sentence, for the user. */
export const RULE = 'The light one gets greetings, short questions for one fact that isn\'t about the user, small things such as a recipe or a joke, and texts to translate, correct or shorten. Everything else goes to the strong one.'
/** More words than this are no short question. */
const SHORT = 14, LONG = 60

const words = (list: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.trim().split(/\s*\n\s*|\s*\|\s*/).join('|')})(?![\\p{L}\\p{N}])`, 'u')
/** Without accents and in small letters. A word that ends with \p{L}* stands for all its endings. */
const SIMPLE = words(`
translat\\p{L}* | correct (this|the|my) | fix (the|my|this)? ?(typos?|spelling|grammar|sentence) | typos? | shorten\\p{L}* | summari[sz]e\\p{L}* | sum up
ubersetz\\p{L}* | korrigier\\p{L}* | verbesser\\p{L}* (den|diesen) satz | kurze? (das|den|diesen) | fass\\p{L}* .{0,40}zusammen
tradui\\p{L}* | corrige\\p{L}* | raccourci\\p{L}* | resume\\p{L}*
traduc\\p{L}* | traduz\\p{L}* | corrig\\p{L}* | acorta\\p{L}*
(put|turn) (this|it) (in|into) | setz\\p{L}* .{0,20} in | mets (ca|cette phrase) | pon esto en
(politer|friendlier|shorter|hoflicher|freundlicher|kurzer) | synonym\\p{L}* | sinonim\\p{L}* | opposite of | gegenteil | contraire de | contrario de | plural | past tense`)
const HARD: [RegExp, string][] = [
  [words('why | how come | explain\\p{L}* | prove | proof | step by step | warum | wieso | weshalb | erklar\\p{L}* | begrund\\p{L}* | beweis\\p{L}* | schritt fur schritt | woran | pourquoi | expliqu\\p{L}* | demontr\\p{L}* | prouv\\p{L}* | etape par etape | por que | explica\\p{L}* | demuestra\\p{L}* | paso a paso'), 'It asks for reasons.'],
  [words('compar\\p{L}* | versus | vs | pros and cons | difference between | vergleich\\p{L}* | unterschied\\p{L}* | vor- und nachteile | avantages | inconvenients | difference entre | ventajas | desventajas | diferencia entre'), 'It asks for a comparison.'],
  [words('should i | shall i | help me (decide|choose) | decide | advice | my chances | what can i do | what should | soll(te)? ich | was kann ich | lohnt | entscheid\\p{L}* | rat(schlag)? | que puis-je | dois-je | devrais-je | conseil\\p{L}* | que faire | me conviene | deberia | debo | que hago | que puedo hacer | aconseja\\p{L}*'), 'It asks for advice.'],
  [words('plan | plans | strategy | design | outline | analy[sz]e | analysis | evaluate | review | check whether | mistake | debug | entwirf | entwerfe\\p{L}* | \\p{L}*plan | strategie | gliederung | analys\\p{L}* | prufe\\p{L}* | bewerte\\p{L}* | fehler | planifi\\p{L}* | prepare | concois | evalue\\p{L}* | verifie si | disena\\p{L}* | estrategia | analiz\\p{L}* | revisa si'), 'It asks for a plan or a check.'],
  [words('(write|draft|compose) .{0,30}(letter|essay|article|story|speech|report|poem|text|post|email) | (schreib\\p{L}*|verfass\\p{L}*) .{0,30}(brief|aufsatz|artikel|geschichte|rede|bericht|gedicht|text|anschreiben|bewerbung) | (ecri\\p{L}*|redige\\p{L}*) .{0,30}(lettre|dissertation|article|histoire|discours|rapport|poeme|texte) | (escrib\\p{L}*|redacta\\p{L}*) .{0,30}(carta|ensayo|articulo|cuento|historia|discurso|informe|poema|texto)'), 'It asks for a longer text.'],
]
const CODE = /```|(^|\n)\s*(import |def |class |function |const |let |var |#include|SELECT |<\w+[ >])|[;{}]\s*(\n|$)|=>|\w\(\)|(error|exception|traceback)\b.*[:\d]|segmentation fault/i

/** Asks for one fact, at the start of a message. */
const FACT = new RegExp(`^\\W*(?:${`and in | who | whom | whose | when | where | which | what( i|')?s? (is|are|was|were|does|time|day|year|colou?r|the) | whats | what's | how (many|much|long|old|far|tall|big|hot|high|do (you|i) (say|spell|write|boil|cook)) | is it | convert
wer | wen | wem | wann | wo | welche[rsnm]? | was (ist|sind|heisst|bedeutet|gibt'?s) | wie (heisst|viele?|lange?|alt|weit|hoch|gross|spat|schreibt|sagt|kocht) | rechne .{0,30} um
qui (a|est|etait|sont) | quand | ou (est|sont|se) | quel(le)?s? (est|sont|heure|jour|age|couleur|temps) | combien (de|d'|coute|mesure) | comment (dit|ecrit|s'appelle|on dit) | c'est quoi | (il|ca) fait combien | qu'est-ce que | que veut dire
quien(es)? | cuando | donde | cual(es)? | cuant[oa]s? | como se (dice|escribe|llama) | que (es|son|significa|hora|dia)`.split(/\s*[|](?![^()]*\))\s*|\n/).map((x) => x.trim()).filter(Boolean).join('|')})(?![\\p{L}\\p{N}])`, 'u')
const SMALL = words(`jokes? | recipes? | cook with | synonyms? | name for | gift ideas? | witz\\p{L}* | rezept\\p{L}* | zum kochen | geschenkidee\\p{L}* | blagues? | recettes? | idee de cadeau | chistes? | recetas? | frase bonita | idea de regalo`)
/** What somebody asks about themselves is seldom one fact. */
const OWN = words(`i | my | me | ich | mein\\p{L}* | mir | mich | je | j' ?\\p{L}+ | mon | ma | mes | moi | yo | mi | mis | me`)
const TALK = words(`hi | hello | hey | thanks? | thank you | good (morning|evening|night) | ok | okay | great | hallo | guten (morgen|tag|abend) | danke\\p{L}* | alles klar | bonjour | bonsoir | salut | merci | hola | buenos dias | buenas (tardes|noches) | gracias | vale`)

/** Which half answers a message in a chat. Only the message itself counts, and no model is asked. In doubt it is the strong one: a weak answer costs more than a call. */
export function choose(text: string): Pick<Mix, 'by' | 'why'> {
  const plain = fold(text).replace(/[’`´]/g, '\'').replaceAll('ß', 'ss').trim(), start = plain.slice(0, 200)
  const pick = (by: Half, why: string): { by: Half; why: string } => ({ by, why })
  if (CODE.test(text)) return pick('strong', 'It holds code or an error message.')
  // Chinese and Japanese don't put spaces between words.
  const length = plain.split(/\s+/).filter(Boolean).length + (plain.match(/[\u3040-\u30ff\u4e00-\u9fff]/g)?.length ?? 0) / 2
  if (length <= 6 && TALK.test(start)) return pick('light', 'It is small talk.')
  // What stands behind the order is the text to work on, so it says nothing about how hard it is.
  if (SIMPLE.test(start)) return pick('light', 'It is a small job with words, such as translating or correcting.')
  for (const [is, why] of HARD) if (is.test(plain)) return pick('strong', why)
  if (length > LONG) return pick('strong', 'It is long.')
  if (length <= SHORT) {
    if (FACT.test(start) && (!OWN.test(start) || /^\W*how do i (say|spell|write|boil|cook)/.test(start))) return pick('light', 'It is a short question for one fact.')
    if (SMALL.test(start)) return pick('light', 'It asks for something small.')
    if (length <= 3) return pick('light', 'It is only a few words.')
  }
  return pick('strong', 'It is more than a small, simple request.')
}
