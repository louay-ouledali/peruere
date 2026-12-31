import { describe, expect, it } from 'vitest'
import { invented } from '../../src/agent/found.ts'

const REPOS = ['AuditForge: Python, 3 stars', 'log-analytics', 'Db-Connector', 'portfolio_site', 'TaskFlow']
describe('names that stand nowhere', () => {
  it('finds what was made up between true ones', () => {
    const a = 'Here are his repositories, listed by name:\n\n1. **AuditForge** – audits\n2. **C_Practice** – C\n3. **Data_Warehouse_for_Log_Analytics**\n4. **DB Connector**\n5. **Portfolio-Site**\n6. **PythonPractice** (Python)\n7. `TaskFlow`'
    expect(invented(a, REPOS)).toEqual(['C_Practice', 'Data_Warehouse_for_Log_Analytics', 'PythonPractice'])
    expect(invented('| Name | Stars |\n|---|---|\n| AuditForge | 3 |\n| TaskFlow | 1 |\n| JavaPractice | 2 |', REPOS)).toEqual(['JavaPractice'])
  })
  it('files, addresses and quotes', () => {
    const read = ['src/app.ts and docs/guide.md', 'See https://docs.test/a.', 'The team said: we will ship the new version before the end of the year.']
    expect(invented('The login is in src/login.ts, the start in `app.ts`.', read)).toEqual(['login.ts'])
    expect(invented('More at https://docs.test/a and https://docs.test/b.', read)).toEqual(['docs.test/b'])
    expect(invented('They wrote “we will ship the new version … end of the year” there.', read)).toEqual([])
    expect(invented('They wrote “we will ship the new version before the summer of the year” there.', read)).toEqual(['we will ship the new version before the summer of the year'])
    expect(invented('Sie schrieben: „Wir liefern die neue Fassung noch vor dem Ende dieses Jahres aus“.', read)).toEqual([])
  })
  const fine: [string, string][] = [
    ['general knowledge', 'Good choices are:\n- **PostgreSQL** for data\n- **FastAPI** for the interface\n- **Redis** as a cache\n- **RabbitMQ** for jobs'],
    ['knowledge beside something that was read', 'He uses AuditForge.\n\nHe could learn:\n- **Kubernetes**\n- **OpenTelemetry**\n- **TaskFlow** goes on\n- **AuditForge** too'],
    ['ideas for names', 'You could call it:\n- **log-watcher**\n- **AuditForge**\n- **TaskFlow**\n- **night_owl**'],
    ['a new file that is proposed', 'I suggest a new file config.yaml for that.'],
    ['a file that isn\'t there', 'The README.md is missing, so nobody knows how to start it.'],
    ['code', '```ts\nimport x from "./never.ts"\n```'],
    ['other spellings', '- **audit forge**\n- **Log Analytics**\n- **portfolio-site**'],
    ['usual words with a slash or a line', 'It is a client/server app with CI/CD, and/or a well-known one. Node.js runs it.'],
    ['steps', '1. Open the page\n2. Press **Save**\n3. Look at AuditForge'],
    ['German', 'Mein Vorschlag wäre eine neue Datei notizen.md.'],
  ]
  for (const [name, a] of fine) it(`leaves ${name} alone`, () => expect(invented(a, REPOS)).toEqual([]))
  it('is quick with a lot to compare', () => { const t = performance.now(); invented('- **a_b_c** x\n'.repeat(1_000), Array(200).fill('word '.repeat(4_000))); expect(performance.now() - t).toBeLessThan(1_500) })
})
