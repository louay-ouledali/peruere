import { describe, expect, it } from 'vitest'
import { lay, readDrawing, wrap, type Flow, type Sheet, type Talk } from '../src/renderer/src/lib/drawing.ts'

const wide = (l: string): number => l.length * 7
/** The boxes and arrows in one line. */
const flow = (t: string): string => { const f = readDrawing(t) as Flow | null; return f ? `${f.nodes.map((n) => `${n.id}:${n.text}:${n.shape}`).join(' ')} | ${f.edges.map((e) => `${e.tail ? '<' : ''}${e.from}${e.look[0]}${e.to}${e.head ? '>' : ''}${e.text ? ` ${e.text}` : ''}`).join(', ')}` : 'nothing' }
const apart = (s: Sheet): boolean => s.boxes.every((a, i) => s.boxes.slice(i + 1).every((b) => a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5))
const sound = (s: Sheet): boolean => !/NaN|Infinity|null/.test(JSON.stringify(s)) && [...s.boxes, ...s.labels, ...s.plates].every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= s.w + 0.5 && b.y + b.h <= s.h + 0.5)

describe('drawings written as text', () => {
  it('reads boxes and all kinds of arrows', () => {
    expect(flow('graph TD\nA[One] --> B{Two?}\nB -->|Yes| C([Three])')).toBe('A:One:box B:Two?:question C:Three:pill | Ap B>'.replace('Ap B>', 'ApB>, BpC> Yes'))
    expect(flow('flowchart LR;\na-->b-->c---d;')).toBe('a:a:box b:b:box c:c:box d:d:box | apb>, bpc>, cpd'); expect(flow('graph TD\nA & B --> C')).toBe('A:A:box B:B:box C:C:box | ApC>, BpC>')
    expect(flow('graph TD\nmy-node -- some words -->z\nC-.text.->D\nC ==text==> E\nA <--> B')).toBe('my-node:my-node:box z:z:box C:C:box D:D:box E:E:box A:A:box B:B:box | my-nodepz> some words, CdD> text, CtE> text, <ApB>')
    expect(flow('graph TD\nA["Text (with) [signs]<br/>below"] --> B((x))\nclassDef big fill:#f9f\nstyle B fill:#bbf')).toBe('A:Text (with) [signs]\nbelow:box B:x:circle | ApB>'); expect(flow('---\ntitle: X\n---\n%% a remark\ngraph TD\nStraße[Größe] --> Ü')).toBe('Straße:Größe:box Ü:Ü:box | StraßepÜ>')
  })
  it('knows groups, and an arrow to a whole group leads to the first thing in it', () => { const f = readDrawing('graph TD\nsubgraph one[The first]\nA --> B\nend\nX --> one') as Flow; expect(f.groups).toEqual([{ id: 'one', title: 'The first' }]); expect(f.nodes.map((n) => [n.id, n.group])).toEqual([['A', 'one'], ['B', 'one'], ['X', undefined]]); expect(f.edges.at(-1)).toMatchObject({ from: 'X', to: 'A' }) })
  it('reads states and talks', () => {
    expect(flow('stateDiagram-v2\n[*] --> Idle\nIdle --> Runs: go\nRuns --> [*]\nstate "In a queue" as q\nRuns --> q')).toBe('begin ::begin Idle:Idle:round Runs:Runs:round end ::end q:In a queue:round | begin pIdle>, IdlepRuns> go, Runspend >, Runspq>')
    const t = readDrawing('sequenceDiagram\nautonumber\nparticipant A as Ann\nA->>+B: hi: you\nB-->>-A: hello\nNote over A,B: both\nalt fine\nA-)B: later\nelse\nA->B: now\nend') as Talk
    expect(t.people).toEqual([{ id: 'A', name: 'Ann' }, { id: 'B', name: 'B' }]); expect(t.steps.map((s) => s.is)).toEqual(['says', 'says', 'note', 'open', 'says', 'else', 'says', 'close']); expect(t.steps[0]).toMatchObject({ text: 'hi: you', dotted: false, head: true }); expect(t.steps[1]).toMatchObject({ dotted: true }); expect(t.steps[6]).toMatchObject({ head: false })
  })
  it('gives nothing for what it doesn’t know, so that the text is shown', () => { for (const t of ['', 'gantt\ntitle x', 'graph TD', 'graph TD\nA[open --> B', 'pie\n"a": 1', 'sequenceDiagram\nwhat is this', 'graph TD\n--> B', `graph TD\n${Array.from({ length: 200 }, (_, i) => `a${i}`).join('\n')}`]) expect(readDrawing(t), t.slice(0, 30)).toBeNull() })
  it('gives up at once on what nobody could read', () => {
    const at = performance.now(), many = (n: number, c: string): string => Array.from({ length: n }, (_, i) => `${c}${i}`).join('&')
    for (const t of [`graph TD\n${many(2_000, 'a')} --> ${many(2_000, 'b')}`, `graph TD\n${'subgraph x\n'.repeat(1_500)}`, `graph TD\na${';'.repeat(18_000)}"`, `graph TD\n${'a --> b\n'.repeat(3_000)}`]) readDrawing(t)
    expect(performance.now() - at).toBeLessThan(1_000); expect(flow('graph TD\na["x; y"] --> b; b --> c')).toBe('a:x; y:box b:b:box c:c:box | apb>, bpc>')
    // Some hundred thousand points, too many for one call.
    expect(sound(lay(readDrawing(`graph TD\n${Array.from({ length: 150 }, (_, i) => `n${i} --> n${i + 1}`).join('\n')}\n${'n0 --> n150\n'.repeat(160)}`)!, wide))).toBe(true)
  })
  it('puts nothing on top of anything else, in every direction', () => {
    const body = 'A[Customer fills the basket] --> B{Is everything in stock?}\nB -->|Yes| C[Reserve]\nB -->|No| D[Offer another date]\nD --> A\nC --> E\nE --> F{Paid?}\nF -->|Yes| G([Send])\nF -.->|No| H((Stop))\nC --> I[(Stock list)]\nG --> I\nA --> A'
    for (const way of ['TD', 'BT', 'LR', 'RL']) { const s = lay(readDrawing(`graph ${way}\n${body}`)!, wide); expect(s.boxes).toHaveLength(9); expect(apart(s), way).toBe(true); expect(sound(s), way).toBe(true); expect(s.paths).toHaveLength(11) }
    const t = lay(readDrawing('sequenceDiagram\nA->>B: a long sentence about nothing much\nB->>B: thinks\nloop each day\nalt x\nA->>C: hi\nelse y\nC-->>A: no\nend\nend\nNote right of C: end')!, wide); expect(sound(t)).toBe(true); expect(t.plates).toHaveLength(2)
  })
  it('gives each group a plate that holds nothing of others', () => {
    const s = lay(readDrawing('graph LR\nsubgraph shop[The shop]\nWeb --> Api\nApi --> Db[(Orders)]\nend\nsubgraph bank[The bank]\nPay\nend\nApi -- asks --> Pay\nPay -- answers --> Api\nApi ==> Mail')!, wide); expect(s.plates.map((p) => p.lines[0]).sort()).toEqual(['The bank', 'The shop']); expect(sound(s)).toBe(true); const [a, b] = s.plates as [Sheet['plates'][0], Sheet['plates'][0]]; expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)
  })
  it('turns a wide one when it wouldn’t fit, and stays quick with many boxes', () => {
    const d = readDrawing(`graph LR\n${Array.from({ length: 9 }, (_, i) => `step${i}[A step with words] --> step${i + 1}`).join('\n')}`)!; expect(lay(d, wide).w).toBeGreaterThan(1_000); expect(lay(d, wide, 640).w).toBeLessThan(640)
    const at = performance.now(); expect(sound(lay(readDrawing(`graph TD\n${Array.from({ length: 150 }, (_, i) => `n${i} --> n${(i * 7 + 3) % 150}`).join('\n')}`)!, wide))).toBe(true); expect(performance.now() - at).toBeLessThan(2_000)
    expect(wrap('one two three', wide, 60)).toEqual(['one two', 'three'])
  })
})
