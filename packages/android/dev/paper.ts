import { writeFileSync, readFileSync } from 'node:fs'
import { lookPage, printed } from '../../core/src/lookback/paper.ts'
import { print } from '../../core/src/files/make/print.ts'
import { findBrowsers } from '../../core/src/control/browser/find.ts'
import { sample } from '../../android/dev/lookback.ts'
const out = process.argv[2]!, accent = (process.argv[3] ?? 'crimson') as never
const facts = sample(), kinds = ['followed', 'commits', 'files', 'chats', 'research', 'dates', 'notes', 'pictures', 'jobs'] as const
const svg = (a: string, b: string) => ({ type: 'image/svg+xml', width: 400, height: 400, data: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="${a}"/><circle cx="250" cy="170" r="110" fill="${b}"/></svg>`) })
const p = lookPage(facts, { from: facts.from, to: facts.to, kinds: [...kinds], ...(process.argv[4] ? { title: process.argv[4], words: 'The new prices are ready for Thursday. The old contracts are still open, I ask Clara about them tomorrow.' } : {}) }, { theme: { accent }, now: new Date('2026-12-29T21:58:00'), picture: (id) => (id === 'a' ? svg('#d8e4ea', '#c47b3a') : id === 'b' ? svg('#24303a', '#e0c36a') : svg('#efe6dc', '#7a2f3a')) })
writeFileSync(`${out}.pdf`, await print(findBrowsers()[0]!, printed(p), { as: 'pdf' }))
writeFileSync(`${out}.md`, p.text)
process.exit(0)
