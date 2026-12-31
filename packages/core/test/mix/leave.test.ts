import { describe, expect, it } from 'vitest'
import { hideKeys, NO_KEY, withoutKeys } from '../../src/mix/keys.ts'
import { CUT, Screen } from '../../src/mix/screen.ts'

// Put together here, so no scanner takes them for real ones.
const j = (...p: string[]): string => p.join('')
const KEYS = [
  j('sk-', 'proj-', 'a8Fk29dLwq83Hf72Kd93Jf82'), j('sk-ant-', 'api03-', 'Zk39fLs8Qw72mNb4xV61pR05'), j('ghp_', 'x7Gk29dLwq83Hf72Kd93Jf82aB1c'), j('AKIA', 'IOSFODNN7EXAMPLE'), j('AIza', 'SyD9f8Gh27Kd93Jf82Hs72Lq83Mn45Pz0'),
  j('eyJhbGciOiJI', '.eyJzdWIiOiIxMjM0', '.dozjgNryP4J3'), j('hf_', 'aBcDeFgHiJkLmNoPqRsTuVwX12'), j('xoxb-', '1234567890-abcdef'), j('-----BEGIN RSA PRIVATE', ' KEY-----\nMIIEow\nabc\n-----END RSA PRIVATE', ' KEY-----'), 'q8Zr2Lm9Xv4Tn7Bk1Wc6Yd3Hf5Gs0JpAe',
]

describe('keys never leave', () => {
  it.each(KEYS)('leaves %s out', (k) => { const t = hideKeys(`before ${k} after`); expect(t).toBe(`before ${NO_KEY} after`) })
  it.each([
    ['DB_PASSWORD=hunter2hunter', 'hunter2hunter'], ['"api_key": "abc-123-def"', 'abc-123-def'], ['password: "Sommer 2026!"', 'Sommer'], ['{\\"client_secret\\": \\"zzz9zzz9\\"}', 'zzz9zzz9'], ['postgres://me:geheim99@host/db', 'geheim99'],
    ['Authorization: Bearer abcdefghij1234567890', 'abcdefghij1234567890'], ['Mein Passwort ist Blaubeere7', 'Blaubeere7'], ['mot de passe : framboise9', 'framboise9'], ['la contraseña es melocoton5', 'melocoton5'], ['access_token=>qwertz123', 'qwertz123'],
  ])('leaves the value out of %s', (text, value) => { expect(hideKeys(text)).not.toContain(value); expect(hideKeys(text)).toContain(NO_KEY) })
  it.each(['const password = process.env.DB_PASSWORD', 'password: string', 'token = getToken()', 'The token count is 512 for this text.', 'sha256 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', 'src/components/VeryLongComponentNameThatGoesOnAndOn.tsx', 'Forgot your password? Click here.', 'secret = None'])('leaves %s as it is', (t) => { expect(hideKeys(t)).toBe(t) })
  it('looks into thoughts and calls too, and a call stays readable JSON', () => {
    const [t] = withoutKeys([{ role: 'assistant', content: KEYS[0]!, reasoning_content: KEYS[2]!, tool_calls: [{ id: 'a', type: 'function', function: { name: 'x', arguments: JSON.stringify({ text: `KEY="${KEYS[0]!}"\npassword="abcdefg"\n${KEYS[8]!}` }) } }] }])
    const all = JSON.stringify(t); for (const k of [KEYS[0]!, KEYS[2]!, 'abcdefg', 'MIIEow']) expect(all).not.toContain(k)
    expect(JSON.parse(t!.tool_calls![0]!.function.arguments)).toHaveProperty('text')
  })
  it('stays quick with a long text', () => { const from = Date.now(); hideKeys('password '.repeat(50_000)); hideKeys('a'.repeat(500_000)); hideKeys('://a:'.repeat(50_000)); hideKeys('-----BEGIN PRIVATE KEY-----'.repeat(2_000)); expect(Date.now() - from).toBeLessThan(3_000) })
})

describe('files stay word for word on this computer', () => {
  const screen = (kept: string, free = '', names: string[] = []): Screen => { const s = new Screen(); s.keep(kept); if (free) s.free(free); for (const n of names) s.name(n); return s }
  const FILE = '1\tThe treasure lies under the old oak tree.\n2\tAnna Meier, 84500, anna@home.example\n3\tMARK-7Q2X-99\n4\tcode zebra'
  it('takes quotes out and leaves the rest', () => {
    const s = screen(FILE)
    expect(s.clean('Done. The file says that the treasure lies under the old oak tree. I moved it.')).toBe(`Done. The file says that ${CUT}. I moved it.`)
    for (const [t, no] of [['Paid to Anna Meier', 'Meier'], ['She gets 84500 a year', '84500'], ['Write to anna@home.example', 'home.example'], ['The mark is MARK-7Q2X-99.', '7Q2X'], ['"THE TREASURE LIES UNDER" it says', 'TREASURE'], ['the, treasure; lies - under', 'treasure']] as const) { expect(s.clean(t)).not.toContain(no); expect(s.clean(t)).toContain(CUT) }
  })
  it('lets the words of the user, names of files and plain reports pass', () => {
    const s = screen(`${FILE}\nsrc/parse2024.ts\nall tests passed`, 'Look for the treasure lies under the old oak tree, please', ['src/parse2024.ts'])
    for (const t of ['The treasure lies under the old oak tree is in it.', 'I changed src/parse2024.ts and all tests passed.', 'Two functions were renamed. The check worked.']) expect(s.clean(t)).toBe(t)
  })
  it('finds quotes in Chinese and Japanese', () => { const s = screen('宝物は古い樫の木の下に埋められている'); expect(s.clean('報告: 宝物は古い樫の木の下に埋められている。')).not.toContain('古い樫の木'); expect(s.clean('変更しました')).toBe('変更しました') })
  it('is quick with large files', () => { const from = Date.now(), s = screen(Array.from({ length: 100_000 }, (_, i) => `word${i % 977} and more${i % 31}`).join('\n')); s.clean('word1 and more1 word2 '.repeat(2_000)); expect(Date.now() - from).toBeLessThan(4_000) })
})
