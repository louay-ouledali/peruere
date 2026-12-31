// The setup of Windows: our own window (packages/desktop/installer/windows), made with the compiler that every Windows brings, so nothing has to be fetched for it.
//   node scripts/installer/windows.mjs preview <folder>     only the pages, installs nothing
//   node scripts/installer/windows.mjs dev/Shoot <folder>   pictures of the pages without a window (dev/Try: moves in and out in an empty folder)
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..'), here = join(root, 'packages/desktop/installer/windows')
const net = join(process.env.WINDIR ?? 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319'), csc = join(net, 'csc.exe')
export const hasCompiler = () => process.platform === 'win32' && existsSync(csc)
const run = (program, args) => { const r = spawnSync(program, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 }); if (r.error || r.status !== 0) throw new Error(`${r.error?.message ?? ''}${r.stdout ?? ''}${r.stderr ?? ''}`.trim() || `${program} ended with ${r.status}`); return r.stdout }

/** Compiles one of the programs. `main` is Program (the setup), dev/Shoot, dev/Try or dev/Bake. */
export function compile(to, main = 'Program', version = JSON.parse(readFileSync(join(root, 'packages/desktop/package.json'), 'utf8')).version) {
  const pages = main !== 'dev/Bake', work = mkdtempSync(join(tmpdir(), 'peruere-csc-')), name = to.split(/[\\/]/).at(-1).replace(/\.exe$/, '')
  try {
    const about = join(work, 'About.cs'), letters = join(work, `${name}.g.resources`), four = version.split('-')[0].split('.').concat('0', '0', '0').slice(0, 4).join('.')
    writeFileSync(about, `using System.Reflection; [assembly: AssemblyTitle("Peruere Setup")] [assembly: AssemblyProduct("Peruere")] [assembly: AssemblyCompany("Louay Ouledali")] [assembly: AssemblyCopyright("Copyright 2026 Louay Ouledali, Apache 2.0")] [assembly: AssemblyVersion("${four}")] [assembly: AssemblyFileVersion("${four}")] [assembly: AssemblyInformationalVersion("${version}")] [assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]\n`)
    const code = ['Cargo', ...(pages ? ['Shell', 'Setup', 'Embers', 'Parts', 'Work', 'Pages', 'Frame', 'Program'] : []), ...(main === 'Program' ? [] : [main])].map((f) => join(here, `${f}.cs`))
    const args = ['-nologo', '-optimize+', '-unsafe', '-platform:x64', '-utf8output', '-codepage:65001', `-target:${main === 'Program' ? 'winexe' : 'exe'}`, `-out:${resolve(to)}`, `-main:Peruere.${main.split('/').at(-1)}`]
    if (pages) {
      const bake = join(work, 'Bake.exe'); compile(bake, 'dev/Bake', version)
      run(bake, ['letters', letters, ...['Outfit-500', 'Outfit-600', 'Inter-400', 'Inter-600'].map((f) => join(here, 'fonts', `${f}.ttf`))])
      args.push(...['WPF/PresentationCore', 'WPF/PresentationFramework', 'WPF/WindowsBase', 'System.Xaml', 'WPF/UIAutomationTypes'].map((d) => `-r:${join(net, `${d}.dll`)}`), `-res:${letters},${name}.g.resources`, `-res:${join(root, 'packages/desktop/src/renderer/src/assets/mark.svg')},mark.svg`, `-res:${join(root, 'packages/desktop/resources/icon.ico')},icon.ico`)
    }
    if (main === 'Program') args.push(`-win32icon:${join(root, 'packages/desktop/resources/icon.ico')}`, `-win32manifest:${join(here, 'app.manifest')}`)
    mkdirSync(dirname(resolve(to)), { recursive: true }); run(csc, [...args, about, ...code])
  } finally { rmSync(work, { recursive: true, force: true }) }
  return resolve(to)
}
/** The setup file: the program, and behind it everything in the folder. */
export function wrap(folder, version, to) {
  const work = mkdtempSync(join(tmpdir(), 'peruere-wrap-'))
  try { const program = compile(join(work, 'Setup.exe'), 'Program', version), bake = compile(join(work, 'Bake.exe'), 'dev/Bake', version); run(bake, ['wrap', program, resolve(folder), version, resolve(to)]) } finally { rmSync(work, { recursive: true, force: true }) }
  return resolve(to)
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [what, folder] = process.argv.slice(2)
  if (!what || !folder) { console.error('Say what to make, and into which folder.'); process.exit(1) }
  console.log(what === 'preview' ? compile(join(folder, 'Peruere-Setup-Preview.exe')) : compile(join(folder, `${what.split('/').at(-1)}.exe`), what))
}
