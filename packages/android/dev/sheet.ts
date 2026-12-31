/** Puts several pictures of the walk side by side: `sheet.ts <folder> <file.png> <size> name name ...` */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { eyes } from './eyes.ts'

const [dir, out, size, ...names] = process.argv.slice(2) as [string, string, string, ...string[]], [w, h] = size.split('x').map(Number) as [number, number]
const page = join(dir, `${out}.html`)
writeFileSync(page, `<body style="margin:0;display:flex;gap:10px;background:#555">${names.map((n) => `<img src="${size}-${n}.png" width="${w * 0.6}" height="${h * 0.6}">`).join('')}`)
const e = await eyes(pathToFileURL(page).href, Math.round(names.length * (w * 0.6 + 10)), Math.round(h * 0.6))
await e.until('[...document.images].every((i) => i.complete)'); await e.shot(join(dir, out)); await e.close()
process.exit(0)
