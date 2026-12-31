// Behaves like the program that makes pictures: it says how far it is and writes a tiny one. What it was told goes into told.json beside the pictures' folder.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2), of = (n) => a[a.indexOf(n) + 1], words = readFileSync(of('--prompt-file'), 'utf8')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
writeFileSync(join(of('--lora-model-dir'), '..', 'told.json'), JSON.stringify({ args: a, words, from: a.includes('-i') && existsSync(of('-i')) }))
console.log('[I] Diffusion model weights: 1 MiB --- x.cpp:1'); console.log('[I] sampling started: method=dpm++2m, steps=4 --- sampling.cpp:59')
if (words.includes('no room')) { console.error('[E] vk::Device::allocateMemory: ErrorOutOfDeviceMemory'); process.exit(1) }
const n = Number(of('--steps')), wait = words.includes('slow') ? 300 : 5
for (let i = 1; i <= n; i++) { process.stdout.write(`  |==>   | ${i}/${n} -   2.10it/s - ETA 00:01\x1b[K\r`); await new Promise((r) => setTimeout(r, wait)) }
console.log('\n[I] sample completed in 1 s --- executor.cpp:22'); writeFileSync(of('-o'), PNG); copyFileSync(of('-o'), of('--preview-path'))
