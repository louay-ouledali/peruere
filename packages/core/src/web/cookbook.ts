import { plain } from './entities.ts'
import type { RecipeFacts } from './facts.ts'

/** The words of a wiki text without its marks. */
function clean(text: string): string {
  let s = text.slice(0, 60_000).replace(/<!--[\s\S]{0,5000}?-->|<ref[^<>]{0,300}\/>|<ref[^<>]{0,300}>[^<]{0,2000}<\/ref>/g, '')
  s = s.replace(/\{\{\s*(?:convert|cvt)\s*\|([^|{}]{1,20})\|([^|{}]{1,12})[^{}]{0,80}\}\}/gi, '$1 $2').replace(/\{\{\s*frac\s*\|(\d{1,3})\|(\d{1,3})\s*\}\}/gi, '$1/$2').replace(/\{\{\s*frac\s*\|(\d{1,3})\|(\d{1,3})\|(\d{1,3})\s*\}\}/gi, '$1 $2/$3')
  for (let i = 0; i < 4 && s.includes('{{'); i++) s = s.replace(/\{\{[^{}]{0,2000}\}\}/g, '')
  s = s.replace(/\[\[(?:File|Image):[^[\]]{0,500}\]\]/gi, '').replace(/\[\[[^[\]|]{0,200}\|([^[\]]{0,200})\]\]/g, '$1').replace(/\[\[(?:[^[\]:]{1,40}:)?([^[\]]{0,200})\]\]/g, '$1').replace(/\[https?:[^\s\]]{1,500}\s?([^\]]{0,200})\]/g, '$1')
  return plain(s.replace(/'{2,5}/g, '').replace(/<[^<>]{0,300}>/g, ' ')).replace(/[^\S\n]+/g, ' ')
}
/** "15 minutes + 1 hour refrigeration" as 75. */
function timeIn(text: string): number | undefined {
  let n = 0
  for (const [, from, to, unit] of plain(text).matchAll(/(\d{1,3}(?:\.\d)?)(?:\s?(?:-|–|to)\s?(\d{1,3}))?\s*(hours?|hrs?|h|minutes?|mins?)\b/gi)) n += Number(to ?? from) * (/^h/i.test(unit!) ? 60 : 1)
  return n > 0 && n < 20_000 ? Math.round(n) : undefined
}
/** A recipe of the Wikibooks cookbook. null when the page is only a list of recipes. */
export function cookbookRecipe(title: string, wiki: string): RecipeFacts | null {
  const field = (name: string): string | undefined => { const m = new RegExp(`\\|\\s*${name}\\s*=([^\\n]{0,300})`, 'i').exec(wiki.slice(0, 5_000)); const s = m && clean(m[1]!.replace(/\}\}\s*$/, '')).replace(/\s*\|.*$/, '').trim(); return s || undefined }
  const parts = clean(wiki).split(/^(?==+[^=\n]{1,100}=+\s*$)/m), items = (name: RegExp): string[] => parts.filter((p) => name.test(/^=+\s*([^=\n]*)/.exec(p)?.[1] ?? '')).flatMap((p) => p.split('\n').filter((l) => /^[*#]/.test(l)).map((l) => l.replace(/^[*#:;\s]+/, '').trim()).filter(Boolean))
  // Long recipes divide their ingredients under headings of a lower level, which come right after.
  const at = parts.findIndex((p) => /^=+\s*ingredients/i.test(p)), level = /^=+/.exec(parts[at] ?? '')?.[0].length ?? 0
  let ingredients = items(/^ingredients/i)
  for (let i = at + 1; at >= 0 && i < parts.length && /^=+/.exec(parts[i]!)![0].length > level; i++) ingredients = [...ingredients, ...parts[i]!.split('\n').filter((l) => /^\*/.test(l)).map((l) => l.replace(/^[*\s]+/, '').trim())]
  // Some write them as a table, and then only the first column says what it is.
  if (!ingredients.length && at >= 0) ingredients = parts[at]!.split('\n').filter((l) => /^\|(?![-}+|])/.test(l)).map((l) => l.replace(/^\|\s*/, '').replace(/\s*\|\|\s*/g, ' ').replace(/\s*\|\s*/g, ' ').trim()).filter((l) => /\p{L}/u.test(l))
  const steps = items(/^(?:procedure|preparation|method|directions|instructions)/i)
  if (!ingredients.length || !steps.length) return null
  const minutes = timeIn(field('time') ?? ''), serves = field('servings') ?? field('yield')
  return { name: title.replace(/^Cookbook:/, '').replace(/ (?:I{1,3}|IV|V)$/, ''), ingredients: ingredients.slice(0, 60).map((i) => i.slice(0, 200)), steps: steps.slice(0, 60).map((s) => s.slice(0, 1_500)), ...(minutes ? { minutes } : {}), ...(serves ? { serves: /^[\d\s–-]+$/.test(serves) ? `${serves} people` : serves.slice(0, 60) } : {}) }
}
const ABOUT_COOKING = /^(?:recipes?|recettes?|rezepte?|recetas?|ricett[ae]|receitas?|recepten?|easy|simple|quick|fast|best|good|great|classic|authentic|traditional|homemade|healthy|facile|simple|rapide|einfach(?:es)?|schnell(?:es)?|f[aá]cil(?:es)?|semplice|cook|make|making|ingredients|give|want|options?|ideas?)$/iu
/** The dish in a question about recipes. */
export const dishOf = (question: string, common: (w: string) => boolean): string => (question.match(/[\p{L}\p{M}\p{N}'’-]+/gu) ?? []).filter((w) => !common(w) && !ABOUT_COOKING.test(w)).slice(0, 5).join(' ')
