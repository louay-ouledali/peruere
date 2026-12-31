import type { Turn } from '../engine/engine.ts'

/** Stands where a key was. A call that would write it into a file is refused, see `Hands`. */
export const NO_KEY = '[a key was left out here by the app]'

const KNOWN = new RegExp([
  String.raw`-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)`,
  String.raw`\b(?:sk|pk|rk)[-_](?:[A-Za-z0-9]+[-_])*[A-Za-z0-9_-]{16,}`, String.raw`\bgh[pousr]_[A-Za-z0-9]{20,}`, String.raw`\bgithub_pat_\w{20,}`, String.raw`\bgl[a-z]{2,5}-[\w-]{16,}`, String.raw`\bxox[a-z]-[\w-]{10,}`,
  String.raw`\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[A-Z0-9]{16}\b`, String.raw`\bAIza[\w-]{30,}`, String.raw`\bya29\.[\w-]{20,}`, String.raw`\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?`, String.raw`\bhf_[A-Za-z0-9]{20,}`, String.raw`\bnpm_[A-Za-z0-9]{20,}`,
  String.raw`\bwhsec_[\w+/=]{16,}`, String.raw`\bSG\.[\w-]{16,}\.[\w-]{16,}`, String.raw`\bdop_v1_[a-f0-9]{32,}`, String.raw`\bAGE-SECRET-KEY-[A-Z0-9]+`,
].join('|'), 'g')
/** user:password@ in an address. */
const LOGIN = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'\\]*:)([^\s/@"'\\]{3,})(?=@)/gi
const BEARER = /\b((?:Bearer|Basic|Token)\s+)([\w+/.=-]{16,})/g
/** A name that says what it is, and what stands behind it. Also in JSON, YAML, .env files and the text of a call, where quotes carry a backslash. */
const NAMED = /((?:pass(?:word|wd|phrase|wort)|kennwort|mot[ _]de[ _]passe|contrase(?:ñ|n)a|pwd|secret|(?:api|access|private|signing|encryption|auth|account|master|storage)[ _-]?key|(?:access|auth|refresh|bearer|bot|api|session|id)?[ _-]?token|credentials?|client[ _-]?secret)[\w-]*(?:\\?["'])?\s*(?::=|=>|[:=]| (?:is|ist|est|es|lautet) )\s*)(\\?["'`]?)([^\s"'`,;\\<>{}()[\]]{6,})/gi
/** Not a value but the place where one comes from. */
const ELSEWHERE = /^(?:process|import|os|env|config|settings|self|this|string|number|boolean|undefined|required|optional|null|none|true|false|function|await|new|return|document|request|req|args?|options|params|props|getenv|\$|%)\b|^[$%*.x…]+|^[a-z]+(?:[A-Z][a-z]+)*\.[a-zA-Z.]+$/i

/** Letters of all sorts without a pattern, the way machines make them. Checksums in small hex letters are left alone. */
function random(t: string): boolean {
  if (!/[a-z]/.test(t) || !/[A-Z]/.test(t) || (t.match(/\d/g)?.length ?? 0) < 3) return false
  const seen = new Map<string, number>()
  for (const c of t) seen.set(c, (seen.get(c) ?? 0) + 1)
  return [...seen.values()].reduce((n, k) => n - (k / t.length) * Math.log2(k / t.length), 0) > 4
}

/** The text without anything that looks like a key or a password. It goes by the look, so an unusual one can slip through, and a harmless one can be left out. */
export function hideKeys(text: string): string {
  return text.replace(KNOWN, NO_KEY).replace(LOGIN, `$1${NO_KEY}`).replace(BEARER, `$1${NO_KEY}`)
    .replace(NAMED, (all, name: string, quote: string, value: string, at: number, whole: string) => (ELSEWHERE.test(value) || (!quote && whole[at + all.length] === '(') || value.startsWith(NO_KEY.slice(0, 4)) ? all : `${name}${quote}${NO_KEY}`))
    .replace(/[A-Za-z0-9_-]{32,}/g, (t) => (random(t) ? NO_KEY : t))
}
/** Only what is a key for certain. For what commands print: there it matters that ordinary code comes through as it is. */
export function hideSure(text: string): string {
  return text.replace(KNOWN, NO_KEY).replace(LOGIN, `$1${NO_KEY}`).replace(BEARER, (all, name: string, value: string) => (/\d/.test(value) && /[a-z]/i.test(value) ? name + NO_KEY : all))
    .replace(NAMED, (all, name: string, quote: string, value: string, at: number, whole: string) => (value.length < 16 || !/\d/.test(value) || !/[a-z]/i.test(value) || ELSEWHERE.test(value) || (!quote && whole[at + all.length] === '(') || value.startsWith(NO_KEY.slice(0, 4)) ? all : `${name}${quote}${NO_KEY}`))
}
/** The same for a whole request, thoughts and calls included. */
export function withoutKeys(turns: Turn[]): Turn[] {
  return turns.map((t) => ({
    ...t, content: hideKeys(t.content), ...(t.reasoning_content ? { reasoning_content: hideKeys(t.reasoning_content) } : {}),
    ...(t.tool_calls ? { tool_calls: t.tool_calls.map((c) => ({ ...c, function: { ...c.function, arguments: hideKeys(c.function.arguments) } })) } : {}),
  }))
}
