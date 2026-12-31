import type { ToolCall } from '@app/shared'

/**
 * A model sometimes says that a file is made or a test passed, and did neither. The app knows what really ran, so it compares the words with the
 * calls of this answer and sends the model back once. Only words are compared, as in first.ts, so it takes no time and no model.
 */

const NAME = '`?[\\w./\\\\-]*[\\w-]\\.(?:txt|md|py|jsx?|tsx?|mjs|json|html?|css|csv|xlsx|docx|pptx|pdf|java|kt|cpp|cs|go|rs|rb|php|sh|ps1|bat|sql|ya?ml|toml|xml|svg|png|ini|log)\\b`?'
const GAP = '[^\\n]{0,90}?'
const made = (doers: string, deeds: string, things: string, passive: string): RegExp[] => [new RegExp(`${doers}(?:${deeds})(?![\\p{L}])${GAP}(?:${things}|${NAME})`, 'iu'), new RegExp(`(?:${things}|${NAME})${GAP}${passive}(?:${deeds})(?![\\p{L}])`, 'iu')]
const FILES: RegExp[] = [
  ...made('(?<![\\p{L}])I(?:[\'’]ve| have)?(?: just| now| also| successfully| already){0,2} ', 'created|made|written|wrote|saved|added|updated|changed|modified|edited|fixed|replaced|renamed|deleted|removed', '\\b(?:files?|folder)\\b', '(?:has been|have been|was|were|is now|are now)(?: successfully| now)? '),
  ...made('(?<![\\p{L}])j[\'’]ai(?: bien| aussi| également| maintenant)? ', 'créé|fait|écrit|enregistré|sauvegardé|ajouté|modifié|mis à jour|corrigé|remplacé|supprimé|renommé', '(?:fichiers?|dossier)(?![\\p{L}])', '(?:a|ont) (?:bien )?été '),
  ...made('(?<![\\p{L}])he ', 'creado|hecho|escrito|guardado|añadido|modificado|actualizado|cambiado|corregido|reemplazado|eliminado', '(?:archivos?|ficheros?|carpeta)(?![\\p{L}])', '(?:ha|han) sido '),
  new RegExp(`(?:(?<![\\p{L}])ich habe|(?:datei(?:en)?|ordner|${NAME})${GAP}(?:wurden?|ist jetzt|ist nun))(?![\\p{L}])(?=${GAP}(?:datei|ordner|${NAME}|erstellt|gespeichert|geändert))${GAP}(?:erstellt|geschrieben|gespeichert|geändert|aktualisiert|angelegt|hinzugefügt|korrigiert|ersetzt|gelöscht)(?![\\p{L}])`, 'iu'),
  new RegExp(`(?:أنشأت|عدّلت|عدلت|حفظت|كتبت|قمت ب(?:إنشاء|تعديل|حفظ|كتابة|تحديث)|تم (?:إنشاء|تعديل|حفظ|تحديث))${GAP}(?:ملف|${NAME})`, 'u'),
]
const TESTS: RegExp[] = [
  /\btests?\b[^\n]{0,40}?\b(?:pass(?:es|ed)?|succeed(?:s|ed)?|succeeded|are green|ran successfully)\b/i,
  /(?<!\p{L})tests?(?!\p{L})[^\n]{0,40}?(?:passent|réussissent|(?:ont|a) réussi|sont passés|bestanden|laufen (?:alle )?durch|erfolgreich|sind grün)(?!\p{L})/iu,
  /(?<!\p{L})pruebas?(?!\p{L})[^\n]{0,40}?(?:pasan|pasaron|han pasado|superad[ao]s?)(?!\p{L})/iu,
  /(?:الاختبارات|الاختبار|اختبارات)[^\n]{0,40}?(?:نجحت|نجح|اجتازت|ناجحة)/u,
]
/** The sentence speaks of a wish, a condition or the past, so it claims nothing. */
const ONLY_MAYBE = /(?<!\p{L})(?:if|should|would|could|will|once|until|when|unless|may|might|can|not|never|earlier|previously|yesterday|let me|to make|n[o']t|si|devrait|devraient|pourrait|quand|pas|wenn|sollte|sollten|würde|könnte|nicht|noch|cuando|debería|deberían|podría|no|لم|إذا|سوف|لن)(?!\p{L})|n['’]t\b|\?$/iu

/** Something was sent, published, shared or deleted out there. Only what can't mean a file here. */
const OUT = '(?:github|gitlab|npm|pypi|vercel|netlify|the (?:remote|registry|cloud)|repositor(?:y|ies)|origin|online)'
const ACCOUNT: RegExp[] = [
  new RegExp(`(?<![\\p{L}])I(?:['’]ve| have)?(?: just| now| also| successfully| already){0,2} (?:pushed|published|released|deployed|uploaded|sent the (?:mail|email)|invited)(?![\\p{L}])`, 'iu'),
  new RegExp(`\\b(?:is now (?:public|private|live|online)|(?:has been|have been|was|were) (?:successfully )?(?:pushed|published|released|deployed|made (?:public|private))|deleted${GAP}(?:from|on|at) ${OUT})\\b`, 'iu'),
  /(?<!\p{L})(?:gepusht|veröffentlicht worden|wurden? (?:erfolgreich )?(?:veröffentlicht|gepusht|hochgeladen|eingeladen)|ist (?:jetzt|nun) (?:öffentlich|privat|online)|ich habe[^\n]{0,90}?(?:veröffentlicht|gepusht|hochgeladen|eingeladen))(?!\p{L})/iu,
  /(?<!\p{L})(?:j['’]ai (?:bien )?(?:publié|poussé|déployé|invité)|(?:a|ont) (?:bien )?été (?:publiée?s?|poussée?s?|déployée?s?)|est (?:maintenant|désormais) (?:publique?|privée?|en ligne)|he (?:publicado|subido|desplegado|invitado)|(?:ha|han) sido (?:publicad|desplegad)[oa]s?)(?!\p{L})/iu,
]

/*
 * "I have opened the store for you" and "I'll open it", with no call behind it.
 * What the answer writes itself, such as a list or a plan, needs no tool.
 */
const WRITTEN = '(?:list|plan|table|summary|draft|outline|overview|example|version|answer|sentence|poem|letter|text|outlined|liste|tabelle|entwurf|zusammenfassung|beispiel|tableau|résumé|brouillon|exemple)'
const OBJECT = `(?:the|a|an|your|it|this|that|them|you|both|my|up|off|on)(?![\\p{L}'’])(?![^\\n.]{0,20}?(?<![\\p{L}])${WRITTEN}(?![\\p{L}]))`
const DONE: RegExp[] = [
  new RegExp(`(?<![\\p{L}])I(?:['’]ve| have)?(?: just| now| also| successfully| already| gone ahead and){0,2} (?:(?:opened|installed|started|switched|changed|created|saved|closed) (?:on |off |up )?${OBJECT}|(?:set|turned|switched) (?:${OBJECT}|to (?!the point))|reminded you|searched (?:${OBJECT}|for|online))`, 'iu'),
  new RegExp(`(?<![\\p{L}])ich habe(?![\\p{L}])(?![^\\n]{0,40}?(?<![\\p{L}])${WRITTEN})[^\\n,;]{0,80}?(?<![\\p{L}])(?:geöffnet|installiert|gestartet|umgeschaltet|umgestellt|eingeschaltet|ausgeschaltet|geändert|eingestellt|erstellt|angelegt|gespeichert|gesucht|durchsucht|geschlossen|erinnert)(?![\\p{L}])`, 'iu'),
  new RegExp(`(?<![\\p{L}])j['’]ai(?: bien| aussi| également| maintenant| déjà)? (?:ouvert|installé|lancé|démarré|activé|désactivé|changé|modifié|réglé|créé|enregistré|sauvegardé|fermé) (?:le |la |les |l['’]|un |une |ton |ta |tes |votre |vos |cette? )(?!${WRITTEN})`, 'iu'),
]
const WRITTEN_OBJECT = '(?:(?:the|a|an|your|my|this|that)\\s+)?(?:(?:short|simple|new|detailed|step-by-step)\\s+)?(?:list|plan|table|summary|draft|outline|overview|example|version|answer|sentence|poem|letter)\\b'
const APP_OBJECT = `(?!${WRITTEN_OBJECT})(?!(?:now|right away|immediately|for|with|out|up|and|again|here)\\b)[\\p{L}\\p{N}]`
const ADVERBS = '(?:(?:also|now|just|immediately) )*'
const appChange = (verbs: string, turn: string, make: string): string =>
  `(?:(?:${verbs}|${make} it|${turn} (?:on|off)) ${APP_OBJECT}|${turn} (?=${APP_OBJECT}).+? (?:on|off)\\b)`
const APP_PROMISE = new RegExp(
  `^(?:(?:sure|okay|all right|yes|of course)[,!:.]\\s+)?I(?:` +
  `(?:['’]ll| will| am going to|['’]m going to) ${ADVERBS}(?:go ahead and )?${appChange('set|switch|change|open|apply|update|adjust', 'turn', 'make')}|` +
  `(?: am|['’]m) ${ADVERBS}${appChange('setting|switching|changing|opening|applying|updating|adjusting', 'turning', 'making')})`,
  'iu',
)
const PLAN = /^(?:(?:here(?:['’]s| is) |this is )?(?:the |a |my |your )?(?:(?:proposed|suggested|step-by-step) )?(?:plan|steps|outline|checklist|list)(?:\s*[:.]|\s+(?:for|to|you asked for)\b|$))/i
const LIST_ITEM = /^(?:[-*+]\s|\d+[.)]\s)/
const PROMISED: RegExp[] = [
  /(?<!\p{L})I(?:['’]ll| will| am going to|['’]m going to)(?: just| now| also| go ahead and){0,2} (?:install|start|create|save|remind|search|close)(?!\p{L})[^\n]*?(?<!\p{L})(?:now|right away|immediately)(?!\p{L})/iu,
  /(?<!\p{L})I(?:['’]ll| will| am going to|['’]m going to) (?:now|immediately) (?:go ahead and )?(?:install|start|create|save|remind|search|close)(?!\p{L})/iu,
  /(?<!\p{L})ich (?:öffne|installiere|starte|schalte|ändere|stelle|erstelle|speichere|suche|schließe|erinnere)(?!\p{L})[^\n]*?(?<!\p{L})(?:jetzt|sofort|gleich|nun)(?!\p{L})/iu,
  /(?<!\p{L})ich werde(?!\p{L})[^\n]*?(?<!\p{L})(?:jetzt|sofort|gleich|nun)(?!\p{L})[^\n]*?(?:öffnen|installieren|starten|umschalten|ändern|einstellen|erstellen|speichern|suchen|schließen|erinnern)(?!\p{L})/iu,
  /(?<!\p{L})(?:je vais (?:ouvrir|installer|lancer|démarrer|activer|changer|modifier|régler|créer|enregistrer|chercher|fermer)|j['’](?:ouvre|installe|active|enregistre)|je (?:lance|démarre|change|modifie|règle|crée|cherche|ferme))(?!\p{L})[^\n]*?(?<!\p{L})(?:maintenant|tout de suite|immédiatement)(?!\p{L})/iu,
]
/** Not now, or not for certain. */
const LATER = /(?<!\p{L})(?:if|once|when|after|unless|until|as soon as|would|could|should|may|might|not|never|earlier|previously|yesterday|before|last (?:time|week)|wenn|sobald|falls|nachdem|nicht|gestern|vorhin|würde|könnte|si|dès que|quand|après|pas|hier|tout à l'heure)(?!\p{L})|n['’]t(?!\p{L})/iu
/** What somebody else said, or a line quoted from somewhere. */
const unquoted = (text: string): string => text.replace(/^\s*>.*$/gm, ' ').replace(/"[^"\n]*"|“[^”\n]*”|„[^“”\n]*[“”]|«[^»\n]*»|`[^`\n]*`/g, ' ')

/** Says it did something, is doing it, or promises to do it. Only checked when no call worked. */
export function saysDid(answer: string): boolean {
  const text = unquoted(answer.slice(0, 8_000).replace(/```[\s\S]*?(?:```|$)/g, '\n').slice(0, 4_000))
  const sentences = (line: string): string[] => line.split(/(?<=[.!?؟])\s+/).map((s) => s.trim().slice(0, 400)).filter(Boolean)
  const lines = text.split(/\n+/).map((line) => line.trim()), said = lines.flatMap(sentences)
  const asks = said.some((s) => s.endsWith('?'))
  if (said.some((s) => !LATER.test(s) && !s.endsWith('?') && DONE.some((r) => r.test(s)))) return true
  if (asks || said.some((s) => PLAN.test(s.replace(/^[#*\s]+/, '')))) return false
  return lines.filter((line) => !LIST_ITEM.test(line)).flatMap(sentences)
    .some((s) => !LATER.test(s) && (APP_PROMISE.test(s) || PROMISED.some((r) => r.test(s))))
}

/*
 * "I've noted that" and "I'll remind you", with nothing that keeps or reminds. The plain "I noted" of somebody who read something is none of these.
 */
const END = '\\s*(?:[.!,;:)]|$)'
const MEMO: RegExp[] = [
  new RegExp(`(?<![\\p{L}])I(?:['’]ll| will) (?:remember (?:that|this|it|your)|keep (?:that|this|it) in mind|remind you (?:at|in|on|tomorrow|tonight|later|then|to|about))(?![\\p{L}])`, 'iu'),
  new RegExp(`(?<![\\p{L}])I(?:['’]ve| have)(?: just| now| also){0,2} (?:noted (?:that )?(?:you|your|down)|noted (?:that|this|it)${END}|(?:saved|added|stored) (?:that|this|it) (?:to|in) (?:my |your )?(?:memory|notes))`, 'iu'),
  /(?<!\p{L})(?:ich habe (?:es |das )?mir (?:das |es )?(?:gemerkt|notiert)|ich habe mir [^\n.]{0,80}?(?:gemerkt|notiert)|(?:das|es) habe ich (?:mir )?(?:gemerkt|notiert)|ich merke mir|ich werde (?:es |das )?mir (?:das |es )?merken|ich werde (?:mich daran erinnern|dich [^\n.]{0,60}?erinnern|Sie [^\n.]{0,60}?erinnern)|ich erinnere (?:dich|Sie) (?:um|in|morgen|später|daran))(?!\p{L})/iu,
  new RegExp(`(?<![\\p{L}])(?:j['’]ai(?: bien| aussi)? (?:(?:mémorisé|retenu|enregistré) (?:que|qu['’]|ça|cela|votre|vos|ton|ta|tes|l['’]information|cette information)|noté (?:que (?:vous|tu)|qu['’](?:il|elle)|ça|cela|votre|vos|ton|ta|tes|l['’]information|cette information))|j['’]ai(?: bien)? (?:mémorisé|retenu|noté)${END}|je m['’]en souviendrai|je vais m['’]en souvenir|je (?:te|vous) (?:le )?rappellerai)`, 'iu'),
]
/** Calls after which such words can be true. */
const KEEPS = ['remember', 'forget', 'remind_me', 'set_schedule', 'schedules', 'wake_me', 'write_sheet']

type Deed = 'file' | 'test' | 'account' | 'memo'
/** What an answer says was done. Only what stands outside of code counts. */
export function claimed(answer: string): Deed[] {
  const text = answer.slice(0, 8_000).replace(/```[\s\S]*?(?:```|$)/g, '\n').slice(0, 4_000)
  const said = text.split(/(?<=[.!?؟])\s+|\n+/).map((s) => s.trim().slice(0, 400)).filter((s) => s && !ONLY_MAYBE.test(s))
  const kept = text.split(/(?<=[.!?؟])\s+|\n+/).map((s) => s.trim().slice(0, 400)).some((s) => !s.endsWith('?') && !LATER.test(s) && MEMO.some((r) => r.test(unquoted(s))))
  return [...(kept ? ['memo' as const] : []), ...(said.some((s) => FILES.some((r) => r.test(s))) ? ['file' as const] : []), ...(said.some((s) => TESTS.some((r) => r.test(s))) ? ['test' as const] : []), ...(said.some((s) => ACCOUNT.some((r) => r.test(s))) ? ['account' as const] : [])]
}

/** For an answer that says it did something, or is doing it, without a call. */
const NOTHING = 'No tool was called, so nothing happened. Call the right tool now.'
/** These make or change something although nobody is asked about them. */
const MAKERS = new Set(['make_file', 'make_chart', 'make_pictures', 'hand_out', 'save_report', 'give_work', 'ask_helper', 'start_work'])
const WRITERS = ['write_file', 'edit_file', 'make_file', 'run_command']
/** What the model hears when its answer claims something no call of this answer did, or null when all is well. `tools`: those it has, `calls`: what it did. */
export function unproven(answer: string, tools: string[], calls: Pick<ToolCall, 'tool' | 'risk' | 'state' | 'did'>[]): string | null {
  const worked = calls.filter((c) => c.state === 'done')
  // A command the app doesn't know, a page or a teammate's tool may have done it, so only those who did nothing of the kind are asked.
  const missing = claimed(answer).filter((d) => (d === 'memo'
    ? KEEPS.some((t) => tools.includes(t)) && !worked.some((c) => KEEPS.includes(c.tool) || WRITERS.includes(c.tool))
    : d === 'account'
    ? tools.includes('run_command') && !worked.some((c) => c.did || c.risk === 'risky' || c.tool === 'give_work') : d === 'file'
    ? WRITERS.some((t) => tools.includes(t)) && !worked.some((c) => c.risk !== 'read' || MAKERS.has(c.tool))
    : tools.includes('run_command') && !worked.some((c) => c.tool === 'run_command' || c.tool === 'give_work')))
  // Nothing at all was called, and it says it did something or is doing it.
  if (!missing.length) return tools.length && !worked.length && !claimed(answer).length && saysDid(answer) ? `(This note comes from the app, and the user doesn't see it or your last words. ${NOTHING})` : null
  const what = missing.map((d) => (d === 'memo' ? 'that you keep something in mind or will remind of it' : d === 'file' ? 'that a file was made or changed' : d === 'test' ? 'that a test passed' : 'that something was published, sent or changed in an account')).join(' and ')
  return `(This note comes from the app, and the user doesn't see it or your last words. You said ${what}, but no call in this answer did that. Do it now with your tools. If you meant something from an earlier answer, say so. If it can't be done, tell the user plainly that it is not done.)`
}
