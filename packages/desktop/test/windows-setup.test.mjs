import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compile, hasCompiler } from '../../../scripts/installer/windows.mjs'

const skip = !hasCompiler() && 'only on Windows'
function folder(t) { const at = mkdtempSync(join(tmpdir(), 'peruere-setup-')); t.after(() => rmSync(at, { force: true, recursive: true })); return at }
const run = (program, args) => spawnSync(program, args, { encoding: 'utf8', windowsHide: true })

test('the setup moves in, moves on, moves out, and leaves the rest alone', { skip }, (t) => {
  const at = folder(t), r = run(compile(join(at, 'Try.exe'), 'dev/Try'), [join(at, 'try')])
  assert.equal(r.status, 0, r.stdout.split('\n').filter((l) => !l.startsWith('ok')).join('\n') + r.stderr)
  assert.ok(r.stdout.split('\n').filter((l) => l.startsWith('ok')).length >= 41)
})

test('every page of the setup can be painted, and the setup itself can be built', { skip }, (t) => {
  const at = folder(t), shoot = compile(join(at, 'Shoot.exe'), 'dev/Shoot'), r = run(shoot, [join(at, 'look'), 'still'])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(readdirSync(join(at, 'look')).sort(), ['e1-hello.png', 'e2-where.png', 'e3-half.png'])
  const window = run(shoot, [join(at, 'look'), 'window'])
  assert.equal(window.status, 0, window.stdout + window.stderr); assert.match(window.stdout, /Hello Where Doing Halt Doing( Doing)* Done/)
  const setup = readFileSync(compile(join(at, 'Setup.exe')))
  assert.ok(setup.length < 1_000_000, 'the program without the app stays small'); assert.ok(setup.includes('level="asInvoker"'), 'it never asks for an administrator')
})
