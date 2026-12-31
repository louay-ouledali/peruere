export type ShellKind = 'bash' | 'powershell'

/** One command of a line. */
export interface Part {
  words: string[]
  /** For each word: does it hold a pattern, such as *, that the shell itself replaces by file names? */
  wild: boolean[]
  /** Files that its output goes to. */
  writes: string[]
  /** What stands before it. */
  after: '' | ';' | '&&' | '||' | '|'
  /** Some of its words are lists of PowerShell, such as `Name, Length`. */
  lists?: true
}

const ODD = 'It uses signs that the app can\'t read safely.'

/** Cuts a command line into its commands the way the shell would. Returns a sentence when it holds something that can't be read safely. */
export function split(line: string, kind: ShellKind): Part[] | string {
  const bash = kind === 'bash'
  // PowerShell takes curly quotes as quotes and long dashes as a minus, also inside of text. And after --% it reads by other rules.
  if (!bash && (/[\u2018-\u201f\u2013-\u2015]/.test(line) || line.includes('--%'))) return ODD
  const parts: Part[] = []
  const empty = (after: Part['after']): Part => ({ words: [], wild: [], writes: [], after })
  let part = empty('')
  let word: string | null = null
  let wild = false
  let writing = false
  /** The current word has a quote or a backslash in it. */
  let marked = false
  const endWord = (): boolean => {
    if (word === null) return true
    // In [a\]b] the marks change where the set ends, and they are gone by now.
    if (bash && wild && marked && word.includes('[')) return false
    // PowerShell takes patterns in quotes too.
    if (writing) { if (wild || (!bash && /[*?[]/.test(word))) return false; part.writes.push(word) } else { part.words.push(word); part.wild.push(wild) }
    writing = wild = marked = false
    word = null
    return true
  }
  const endPart = (next: Part['after']): boolean => {
    if (!endWord() || writing) return false
    // Nothing between two signs: a new line after a pipe still belongs to the pipe.
    if (!part.words.length && !part.writes.length) { if (part.after === '' || part.after === ';') part.after = next; return true }
    parts.push(part)
    part = empty(next)
    return true
  }
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!, next = line[i + 1]
    if (c === "'" || c === '"') {
      const starts = word === null
      // For PowerShell "-x" in quotes is a text and not an option.
      if (!bash && word !== null && /^-\w*$/.test(word)) return ODD
      let text = ''
      for (i++; ; i++) {
        if (i >= line.length) return 'A quote is not closed.'
        const d = line[i]!
        if (d === c) { if (!bash && line[i + 1] === c) { text += c; i++; continue } break }
        if (c === '"') {
          // The result of the last command is a number.
          if (bash && d === '$' && line[i + 1] === '?') { text += '0'; i++; continue }
          if (d === '`' || (d === '$' && !/[\s"|)]/.test(line[i + 1] ?? ' '))) return ODD
          if (bash && d === '\\' && /[$`"\\]/.test(line[i + 1] ?? '')) { text += line[++i]; continue }
          if (bash && d === '\\' && line[i + 1] === '\n') { i++; continue }
        }
        text += d
      }
      // In PowerShell a word that starts with a quote also ends with it, so 'a'b is two words.
      if (!bash && !/^($|[\s;|>,])/.test(line.slice(i + 1, i + 2))) return ODD
      if (!bash && starts && /^-[\w-]/.test(text)) return ODD
      word = (word ?? '') + text
      marked = true
    } else if (bash && c === '\\') {
      if (next === '\n') { i++; continue }
      if (next === undefined) return ODD
      word = (word ?? '') + next
      marked = true
      i++
    } else if (c === '\n' || c === ';' || (c === '\r' && next === '\n')) { if (!endPart(';')) return ODD }
    else if (c === ' ' || c === '\t') {
      // `a, b` is one word for PowerShell: a list.
      if (!bash && word !== null && (word.endsWith(',') || /^[ \t]*,/.test(line.slice(i)))) { part.lists = true; continue }
      if (!endWord()) return ODD
    }
    else if (c === '&' && next === '&') { if (!endPart('&&')) return ODD; i++ }
    else if (c === '|') { if (next === '&') return ODD; if (!endPart(next === '|' ? '||' : '|')) return ODD; if (next === '|') i++ }
    else if (c === '>') {
      // 2> and 1> name what is written, they are not a word of their own.
      if (word !== null && /^[12]$/.test(word)) word = null
      if (!endWord() || writing) return ODD
      if (next === '>') i++
      if (line[i + 1] === '&') { if (!/^[12](?=[\s;|&)]|$)/.test(line.slice(i + 2))) return ODD; i += 2; continue }
      const nothing = (bash ? /^\s*\/dev\/null(?=[\s;|&]|$)/ : /^\s*\$null(?=[\s;|&]|$)/i).exec(line.slice(i + 1, i + 40))
      if (nothing) { i += nothing[0].length; continue }
      if (line[i + 1] === '(' || line[i + 1] === '|') return ODD
      writing = true
    } else if ('`(){}<&$'.includes(c) || (c === '#' && word === null) || (!bash && c === '@' && word === null) || (bash && c === '!' && word === null)) return ODD
    else if (/[\u0000-\u001f\u007f\u0085\u200b-\u200f\u202a-\u202e\u2060-\u206f]|\s/.test(c)) return 'It holds invisible signs.'
    else {
      if (c === ',' && !bash) part.lists = true
      word = (word ?? '') + c
      // `[ -f x ]` is a command of its own.
      if ('*?'.includes(c) || (c === '[' && !(bash && word === '[' && /^\s/.test(next ?? '')))) wild = true
    }
  }
  if (!endPart(';')) return ODD
  return parts
}
