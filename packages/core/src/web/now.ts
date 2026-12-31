/** Questions about things that change. What a model learned about those is old, so it has to look them up. */
const WORDS: RegExp[] = [
  /\b(?:latest|newest|most recent|recent(?:ly)?|current(?:ly)?|right now|nowadays|today|tonight|tomorrow|yesterday|up[- ]to[- ]date|breaking|news|headlines|weather|forecast)\b/i,
  /\bthis (?:week|month|year|season|morning|evening)\b/i, /\b(?:came|come|coming) out\b|\breleased?\b|\brelease date\b|\bannounced\b|\blaunch(?:ed)?\b/i,
  /\bnewer\b|\b(?:any|is there an?|are there(?: any)?) (?:new|other|better)\b/i, /\bhow much (?:is|are|does|do)\b|\bprices?\b|\bcosts?\b|\bexchange rate\b|\bin stock\b/i,
  /\bwho (?:is|are|'s) the (?:\p{L}+ ){0,3}(?:president|prime minister|chancellor|king|queen|pope|mayor|minister|ceo|head|leader|champion|coach)\b/iu, /\bwho (?:won|leads|owns)\b|\b(?:opening hours|open (?:now|today|on)|still open)\b/i,
  /\b(?:which|what|latest|new) version\b|\bis there (?:a|an) [\p{L}\p{N}. -]{2,40}\?/iu, /\b20(?:2[5-9]|[3-9]\d)\b/,
  /\b(?:derni[eè]re?s?|récent(?:e?s?|ment)|actuel(?:le)?(?:s|ment)?|aujourd['’]hui|cette (?:semaine|année)|ce mois|nouveautés?|actualités?|météo|prix|combien coûte|sorti(?:e?s?))\b/i,
  /\b(?:neueste[nrsm]?|aktuell\p{L}*|derzeit\p{L}*|heute|gestern|morgen|kürzlich|nachrichten|wetter|preise?|kostet|erschienen|diese woche|dieses jahr)\b/iu,
  /(?<!\p{L})(?:últim[oa]s?|reciente(?:mente)?|actualmente|hoy|noticias|precios?|cuánto cuesta|ultim[oaie]|recenti?|attuale|attualmente|oggi|notizie|prezz[oi]|quanto costa|atual(?:mente)?|hoje|notícias|preços?|quanto custa)(?!\p{L})/iu,
  /أحدث|آخر|حالي|اليوم|سعر|أخبار|الطقس/, /最新|今日|現在|ニュース|今天|现在|新闻/,
]
/** Long texts are somebody's own. In those only the beginning and the end can be the question. */
export function asksForNow(text: string): boolean { const t = text.length > 1_600 ? `${text.slice(0, 500)}\n${text.slice(-500)}` : text; return WORDS.some((r) => r.test(t)) }
/** Stands next to such a message, always the same way, so the engine can keep what it read. */
export const LOOK_UP = '(This may have changed since you were trained. If I mean the world outside, and not this chat or my own files, search the web before you answer, and go by the newest date you find.)\n'
