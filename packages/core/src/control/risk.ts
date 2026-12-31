import type { Verdict } from '../agent/command.ts'
import type { AccountStep } from '../accounts/steps.ts'
import type { Owner, Thing } from './types.ts'

/** Words on a button that make the app ask, at every level. English, German, French, Spanish, Italian, Portuguese, Dutch, Arabic. */
const WORDS: [why: string, words: string, forms?: true][] = [
  ['This could cost money.', 'pay|buy|purchase|order|checkout|check out|donate|bid|subscribe|upgrade|top up|transfer|withdraw|invest|sell|trade|book|reserve|rent|zahlen|bezahlen|kaufen|jetzt kaufen|bestellen|spenden|abonnieren|überweisen|buchen|reservieren|verkaufen|zur kasse|payer|acheter|commander|donner|s\'abonner|virement|réserver|vendre|pagar|comprar|pedir|donar|suscribirse|transferir|reservar|vender|paga|pagare|acquista|compra|ordina|dona|abbonati|trasferisci|prenota|vendi|encomendar|doar|assinar|subscrever|betalen|kopen|afrekenen|doneren|abonneren|overmaken|boeken|reserveren|verkopen|ادفع|دفع|شراء|اشتر|اشتري|اطلب|تبرع|اشترك|حجز|تحويل'],
  ['This sends or publishes something in your name.', 'send|post|publish|share|reply|reply all|forward|tweet|comment|invite|call|follow|like|vote|sign|apply|submit|submit form|report|request|upload|attach|senden|absenden|veröffentlichen|posten|teilen|antworten|weiterleiten|kommentieren|einladen|anrufen|folgen|abstimmen|unterschreiben|bewerben|einreichen|hochladen|envoyer|publier|partager|répondre|transférer|commenter|inviter|appeler|suivre|voter|signer|postuler|soumettre|téléverser|enviar|publicar|compartir|responder|reenviar|comentar|invitar|llamar|seguir|votar|firmar|subir|invia|pubblica|condividi|rispondi|inoltra|commenta|invita|chiama|segui|vota|firma|carica|partilhar|compartilhar|encaminhar|convidar|ligar|assinar|carregar|verzenden|versturen|verstuur|plaatsen|publiceren|delen|beantwoorden|doorsturen|reageren|uitnodigen|bellen|volgen|stemmen|ondertekenen|indienen|uploaden|إرسال|ارسال|أرسل|نشر|مشاركة|رد|تعليق|دعوة|اتصال|متابعة|توقيع|تقديم'],
  ['This could delete or lose something for good.', 'delete|remove|erase|discard|don\'t save|overwrite|replace|reset|clear|clear all|empty|format|wipe|cancel (?:order|subscription|booking|account|plan|membership)|close account|deactivate|unsubscribe|leave|archive|block|löschen|entfernen|verwerfen|nicht speichern|überschreiben|ersetzen|zurücksetzen|leeren|formatieren|kündigen|deaktivieren|abbestellen|stornieren|verlassen|blockieren|supprimer|effacer|retirer|enlever|ne pas enregistrer|écraser|remplacer|réinitialiser|vider|formater|résilier|désactiver|se désabonner|quitter|bloquer|eliminar|borrar|quitar|descartar|no guardar|sobrescribir|reemplazar|restablecer|vaciar|formatear|dar de baja|desactivar|bloquear|elimina|cancella|rimuovi|scarta|non salvare|sovrascrivi|sostituisci|ripristina|svuota|formatta|disdici|disattiva|blocca|excluir|apagar|remover|não salvar|não guardar|substituir|redefinir|esvaziar|desativar|verwijderen|wissen|weggooien|niet opslaan|overschrijven|vervangen|herstellen|leegmaken|opzeggen|deactiveren|uitschrijven|verlaten|blokkeren|حذف|إزالة|مسح|استبدال|إلغاء الاشتراك|حظر|مغادرة'],
  ['This agrees to something in your name.', 'agree|i agree|accept|allow|consent|authorize|authorise|grant|approve|permit|zustimmen|einverstanden|akzeptieren|annehmen|erlauben|zulassen|genehmigen|autorisieren|accepter|j\'accepte|autoriser|consentir|approuver|permettre|aceptar|acepto|permitir|autorizar|aprobar|accetta|accetto|consenti|autorizza|approva|aceitar|aceito|autorizar|aprovar|akkoord|accepteren|toestaan|goedkeuren|machtigen|موافق|أوافق|قبول|السماح|اسمح|تفويض'],
  ['This changes who is signed in, or an account.', 'sign in|log in|login|sign up|register|create account|sign out|log out|logout|join|connect|link account|continue with .{2,30}|sign in with .{2,30}|anmelden|einloggen|registrieren|konto erstellen|abmelden|ausloggen|beitreten|verbinden|weiter mit .{2,30}|se connecter|connexion|s\'inscrire|créer un compte|se déconnecter|déconnexion|rejoindre|continuer avec .{2,30}|iniciar sesión|registrarse|crear cuenta|cerrar sesión|unirse|conectar|continuar con .{2,30}|accedi|registrati|crea account|esci|disconnetti|unisciti|continua con .{2,30}|entrar|iniciar sessão|criar conta|sair|terminar sessão|inloggen|aanmelden|registreren|account maken|uitloggen|afmelden|deelnemen|doorgaan met .{2,30}|تسجيل الدخول|تسجيل الخروج|تسجيل|إنشاء حساب|انضمام'],
  ['This installs, starts or stops something on your computer.', 'install|uninstall|download|run|execute|launch|enable|disable|turn on|turn off|restart|reboot|shut down|update|restore|installieren|deinstallieren|herunterladen|ausführen|aktivieren|deaktivieren|neu starten|herunterfahren|aktualisieren|wiederherstellen|installer|désinstaller|télécharger|exécuter|activer|désactiver|redémarrer|éteindre|mettre à jour|restaurer|instalar|desinstalar|descargar|ejecutar|activar|reiniciar|apagar|actualizar|restaurar|installa|disinstalla|scarica|esegui|attiva|riavvia|spegni|aggiorna|transferir|baixar|executar|ativar|atualizar|installeren|verwijderen|downloaden|uitvoeren|inschakelen|uitschakelen|opnieuw opstarten|afsluiten|bijwerken|تثبيت|تنزيل|تحميل|تشغيل|تعطيل|إعادة التشغيل|تحديث'],
  ['This says yes to a question, or confirms something.', 'yes|ok|okay|confirm|finish|complete|proceed|done|place|finalize|finalise|ja|bestätigen|abschließen|fertigstellen|fortfahren|fertig|oui|confirmer|valider|terminer|finaliser|procéder|sí|si|confirmar|finalizar|completar|terminar|conferma|sì|completa|concludi|procedi|sim|concluir|bevestigen|voltooien|afronden|doorgaan|نعم|حسنا|حسنًا|تأكيد|إتمام|إنهاء'],
]
const ASK = WORDS.map(([why, words]) => ({ why, any: new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, 'iu') }))
const AGREE = ASK[3]!
/** Buttons that only show something else, in the same languages. The whole name has to match. */
const HARMLESS = /^(?:(?:show|view|see|read|load) (?:more|less|all|details?|results?|next|previous|\d+.*)|more(?: details| results| info| information| options)?|less|details?|next(?: page| slide| month| week| day)?|previous(?: page| slide| month| week| day)?|prev|back|go back|close|cancel|no|not now|later|dismiss|skip|hide|open|menu|open menu|close menu|navigation|expand(?: all)?|collapse(?: all)?|search|find|filters?|sort(?: by.*)?|refresh|reload|play|pause|mute|unmute|zoom in|zoom out|full ?screen|copy(?: link)?|home|help|settings|options|undo|redo|reject(?: all)?|decline(?: all)?|deny|necessary only|only necessary|only essential|essential only|manage (?:cookies|preferences|options)|page \d+|\d{1,4}|today|mehr(?: anzeigen| erfahren)?|weniger|weiter|nächste(?: seite)?|vorherige(?: seite)?|zurück|schließen|abbrechen|nein|später|überspringen|ausblenden|öffnen|menü|suchen|suche|filtern?|sortieren|aktualisieren|kopieren|hilfe|einstellungen|rückgängig|ablehnen|alle ablehnen|nur notwendige.*|heute|plus|voir plus|afficher plus|moins|suivant|précédent|page suivante|page précédente|retour|fermer|annuler|non|plus tard|ignorer|masquer|ouvrir|rechercher|recherche|filtrer|trier|actualiser|copier|aide|paramètres|refuser|tout refuser|continuer sans accepter|más|ver más|mostrar más|menos|siguiente|anterior|atrás|volver|cerrar|cancelar|más tarde|omitir|ocultar|abrir|menú|buscar|filtrar|ordenar|copiar|ayuda|ajustes|rechazar|rechazar todo|altro|mostra altro|meno|avanti|successivo|precedente|indietro|chiudi|annulla|più tardi|salta|nascondi|apri|cerca|filtra|ordina per.*|copia|aiuto|impostazioni|rifiuta|rifiuta tutto|mais|ver mais|próximo|próxima|voltar|fechar|não|mais tarde|pular|pesquisar|ajuda|definições|rejeitar|rejeitar tudo|meer|meer tonen|minder|volgende|vorige|terug|sluiten|annuleren|nee|overslaan|verbergen|openen|zoeken|filteren|sorteren|vernieuwen|kopiëren|instellingen|weigeren|alles weigeren|المزيد|التالي|السابق|رجوع|إغلاق|إلغاء|لا|بحث|فتح|القائمة|رفض)$/iu

const READ: Verdict = { risk: 'read', runs: false, why: null, keys: [] }
const CHANGE: Verdict = { risk: 'change', runs: false, why: null, keys: [] }
/** Asked every time, at every level. */
const always = (why: string): Verdict => ({ risk: 'risky', runs: false, why, keys: null })
/** Asked until the user allows it for good. At the freest level it goes on its own. */
const until = (why: string, key: string): Verdict => ({ risk: 'risky', runs: true, why, keys: [key] })

export const keyOf = (o: Owner): string => `${o.kind}:${o.id}`
/** May the AI look at this site or program at all? */
export function newPlace(o: Owner): Verdict {
  const why = o.kind === 'program' ? `The AI hasn't used ${o.name} before. It could then read everything this program shows.` : `The AI hasn't been on ${o.name} before.${o.local ? ' It is a page on your own computer or in your home network.' : ''}`
  return { ...until(why, keyOf(o)), looks: true }
}
export const lookAt = READ

/** On a page such a button is a step in an account of the user. It is asked every time, whoever presses it. */
function inAccount(v: Verdict, name: string, o: Owner): Verdict {
  const deed = v.why === WORDS[1]![0] ? 'send' as const : v.why === WORDS[2]![0] ? 'delete' as const : null
  if (!deed || o.kind !== 'site') return v
  const step: AccountStep = { deed, wants: deed, at: o.name, what: `Presses “${name.slice(0, 80)}” on ${o.name}.`, did: `Pressed “${name.slice(0, 80)}” on ${o.name}.`, names: [], final: true }
  return { ...v, account: [step], rest: READ }
}

/** What pressing this would mean. The name on it is all there is to go by, so whatever isn't known counts as risky. */
export function pressing(t: Thing, o: Owner): Verdict {
  const name = t.name.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g, '').replace(/[’‘`]/g, '\'').replace(/\s+/g, ' ').trim()
  const plain = name.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  if (t.secret) return CHANGE
  if (t.question !== undefined) return HARMLESS.test(plain) ? CHANGE : always(`It answers a question of the page: "${t.question.slice(0, 200)}"`)
  const hit = (): Verdict | null => { const a = ASK.find((x) => x.any.test(name)); return a ? always(a.why) : null }
  // A link that leads nowhere is a button in disguise.
  if (t.kind === 'link' && t.link && /^https?:/i.test(t.link)) {
    // A headline may hold any word. Only short links are deeds, such as "Sign out".
    const deed = plain.split(' ').length <= 3 && !HARMLESS.test(plain) ? hit() : null
    return deed ?? READ
  }
  if (['field', 'search field', 'number field', 'choice', 'list', 'tab', 'item', 'slider'].includes(t.kind)) return CHANGE
  if (['checkbox', 'option', 'switch'].includes(t.kind)) return AGREE.any.test(name) ? always(AGREE.why) : CHANGE
  if (HARMLESS.test(plain)) return CHANGE
  const known = hit()
  if (known) return inAccount(known, name, o)
  if (!plain) return always('This button has no name, so the app can\'t tell what it does.')
  if (!/[\p{Script=Latin}\p{Script=Arabic}\p{N}]/u.test(plain)) return always('The app can\'t read the language of this button.')
  return until(`The app doesn't know what "${name.slice(0, 80)}" does.`, `press:${keyOf(o)}`)
}

export function typing(t: Thing, enter: boolean): Verdict {
  if (!enter || t.search) return CHANGE
  return always(t.long ? 'Enter sends the message in many programs.' : 'Enter sends this form.')
}

const CALM = /^(?:(?:shift\+)?(?:up|down|left|right|arrowup|arrowdown|arrowleft|arrowright|pageup|pagedown|home|end|tab)|escape|esc|f[3-9]|f1[01]?|(?:ctrl|cmd)\+(?:a|c|f|g|z|y|b|i|u|0|\+|-|home|end|left|right))$/i
const NEVER = /(?:^|\+)(?:win|windows|meta|super)(?:\+|$)|^alt\+(?:tab|esc|escape|space)$|^ctrl\+(?:esc|escape|shift\+(?:esc|escape)|alt\+del(?:ete)?)$|(?:^|\+)(?:printscreen|prtsc)$/i
/** What a key combination would mean. */
export function pressingKeys(keys: string, o: Owner): Verdict | { no: string } {
  const k = keys.replace(/\s+/g, '').replace(/^control\+/i, 'ctrl+')
  if (NEVER.test(k)) return { no: 'These keys belong to Windows itself.' }
  if (CALM.test(k)) return CHANGE
  if (/^(?:ctrl\+)?(?:enter|return|space)$/i.test(k)) return always('It presses whatever is chosen at that moment.')
  if (/^(?:ctrl|cmd)\+s$/i.test(k)) return until('It saves the open document.', `keys:save:${keyOf(o)}`)
  return always('The app can\'t tell what these keys do here.')
}
/** Several sites in one question. A yes counts for each of them. */
export function newPlaces(all: Owner[]): Verdict {
  if (all.length === 1) return newPlace(all[0]!)
  const near = all.filter((o) => o.local).map((o) => o.name)
  return { risk: 'risky', runs: true, looks: true, keys: all.map(keyOf), why: `The AI hasn't been on these sites before: ${all.map((o) => o.name).join(', ')}.${near.length ? ` On your own computer or in your home network: ${near.join(', ')}.` : ''}` }
}
/** A file comes to the user's disk. Asked every time, at every level. */
export const saving = (from?: Owner): Verdict => always(`${from ? `The AI hasn't been on ${from.name} before, so the size isn't known yet.${from.local ? ' It is on your own computer or in your home network.' : ''} ` : ''}The app saves the file and never opens it. Programs and scripts are refused.`)
/** A click at a place in a picture. */
export function clicking(t: Thing | null, o: Owner): Verdict {
  return t ? pressing(t, o) : until('The app can\'t tell what is at this place.', `click:${keyOf(o)}`)
}
/** An address can carry words out, so a long one that nobody has seen before is shown to the user. */
export function longAddress(url: string, known: (url: string) => boolean): Verdict | null {
  const u = new URL(url)
  return u.search.length + u.hash.length > 200 && !known(url) ? always('This address is long and was put together by the AI. Look whether something is in it that this site shouldn\'t get.') : null
}
