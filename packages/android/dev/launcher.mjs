// The icon of the phone app (and so its start picture), drawn from the mark of the window in the colours the app has on black today.
// Run after the logo or Crimson changes: node packages/android/dev/launcher.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { colours, THEME } from '../../shared/src/theme.ts'

const root = join(import.meta.dirname, '../..')
const svg = readFileSync(join(root, 'desktop/src/renderer/src/assets/mark.svg'), 'utf8')
const worn = colours(THEME)
const flame = worn['--flame'], up = worn['--flame-up']
const darker = (colour, share) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(colour.slice(i, i + 2), 16) * share).toString(16).padStart(2, '0')).join('')
// As `lib/mark.ts` of the window wears them.
const wears = { '#850f22': flame, '#a0142c': up, '#64091a': darker(flame, 0.8), '#4d0815': darker(flame, 0.75), '#000': '#000000' }
const paint = (colour) => (wears[colour] ?? colour).toUpperCase()

const gradients = Object.fromEntries([...svg.matchAll(/<linearGradient id="(\w+)"[^>]*x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)" y2="([\d.-]+)">([\s\S]*?)<\/linearGradient>/g)]
  .map(([, id, x1, y1, x2, y2, stops]) => [id, `            <aapt:attr name="android:fillColor">\n                <gradient android:type="linear" android:startX="${x1}" android:startY="${y1}" android:endX="${x2}" android:endY="${y2}">\n${[...stops.matchAll(/offset="([\d.]+)" stop-color="(#\w+)"/g)].map(([, at, c]) => `                    <item android:offset="${Number(at)}" android:color="${paint(c)}" />`).join('\n')}\n                </gradient>\n            </aapt:attr>`]))
const drawn = svg.slice(svg.indexOf('</defs>'))
const gap = /<g stroke="#000" stroke-width="(\d+)"[^>]*>([\s\S]*?)<\/g>/.exec(drawn)
const paths = []
// The black round the letter: it is the gap between flame and letter.
for (const [, d, more] of gap[2].matchAll(/<path d="([^"]+)"([^>]*)\/>/g)) {
  paths.push(`        <path android:fillColor="#000000" android:pathData="${d}"${/stroke="none"/.test(more) ? '' : ` android:strokeColor="#000000" android:strokeWidth="${gap[1]}" android:strokeLineJoin="round"`} />`)
}
for (const [, fill, d] of drawn.replace(gap[0], '').matchAll(/<path fill="([^"]+)" d="([^"]+)"/g)) {
  const id = /url\(#(\w+)\)/.exec(fill)?.[1]
  paths.push(id ? `        <path android:pathData="${d}">\n${gradients[id]}\n        </path>` : `        <path android:fillColor="${paint(fill)}" android:pathData="${d}" />`)
}
const file = join(root, 'android/app/src/main/res/drawable/launcher_front.xml')
const group = /<group [^>]*>/.exec(readFileSync(file, 'utf8'))[0]
writeFileSync(file, `<?xml version="1.0" encoding="utf-8"?>
<!-- Drawn by packages/android/dev/launcher.mjs, not by hand. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    ${group}
${paths.join('\n')}
    </group>
</vector>
`)
console.log(flame, up, paths.length, 'paths')
