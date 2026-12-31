// The installers. `pack.mjs` has already put the app into a folder, with only the packages it needs and every licence checked;
// this wraps that folder. Run: node scripts/installer/make.mjs (see there). Needs the package electron-builder.
const { cpSync, existsSync } = require('node:fs')
const { join, resolve } = require('node:path')

const desktop = resolve(__dirname, '..')
const staged = process.env.PERUERE_STAGED
if (!staged) throw new Error('Run node scripts/installer/make.mjs, which packs first.')
const lock = require(join(desktop, '../../package-lock.json')).packages

module.exports = {
  appId: 'peruere',
  productName: 'Peruere',
  electronVersion: lock['node_modules/electron'].version,
  electronDist: join(desktop, '../../node_modules/electron/dist'),
  electronLanguages: ['en-US', 'de', 'fr'],
  directories: { app: join(staged, 'resources/app'), output: process.env.PERUERE_OUT, buildResources: __dirname },
  files: ['package.json', 'out/**', 'resources/**', '!node_modules/**'],
  asar: false,
  npmRebuild: false,
  // The packages were chosen and checked by pack.mjs, so they are copied as they are. So are the things for a first start without the web.
  afterPack: async ({ appOutDir }) => {
    for (const part of ['resources/app/node_modules', 'resources/bundled', 'licences.txt']) {
      if (existsSync(join(staged, part))) cpSync(join(staged, part), join(appOutDir, part), { recursive: true })
    }
  },
  // Updates from the releases on GitHub: switched off while the repository is private. To switch on, put
  // { provider: 'github', owner: '…', repo: '…' } here and add the package electron-updater to the app.
  publish: null,
  // Only the folder with the app: the setup file around it is our own (scripts/installer/windows.mjs).
  win: { target: [{ target: 'dir', arch: ['x64'] }], icon: join(desktop, 'resources/icon.ico') },
  linux: { target: ['AppImage', 'deb'], syncDesktopName: true, icon: join(desktop, 'resources/icon.png'), category: 'Utility', synopsis: 'AI models on your own computer', maintainer: 'Louay Ouledali', executableName: 'peruere', artifactName: 'Peruere-${version}-${arch}.${ext}' },
  deb: { packageName: 'peruere' },
}
