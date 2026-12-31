import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addressIn } from '@app/shared'
import type { Place } from '../../src/agent/place.ts'
import { startsOf } from '../../src/project/starts.ts'

let root = ''
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'app-starts-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })
const put = (name: string, text: unknown): void => { mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); writeFileSync(path.join(root, name), typeof text === 'string' ? text : JSON.stringify(text)) }
const ways = (): string[] => startsOf({ root } as Place).map((w) => w.command + (w.lacks ? ' (lacks)' : ''))

describe('how a project is started', () => {
  it('takes the scripts that go on running, the best first, with the right program', () => {
    put('package.json', { scripts: { build: 'x', start: 'node a.js', dev: 'vite', test: 'y' } }); expect(ways()).toEqual(['npm run dev', 'npm start']); put('pnpm-lock.yaml', ''); expect(ways()).toEqual(['pnpm run dev', 'pnpm start'])
  })
  it('says when the packages are missing', () => { put('package.json', { scripts: { dev: 'vite' }, devDependencies: { vite: '1' } }); expect(ways()).toEqual(['npm run dev (lacks)']); mkdirSync(path.join(root, 'node_modules')); expect(ways()).toEqual(['npm run dev']) })
  it('knows Python, Rust and Go', () => {
    put('main.py', 'from fastapi import FastAPI\napi = FastAPI()\n'); expect(ways()).toEqual(['python -m uvicorn main:api --reload']); put('manage.py', 'os.environ.setdefault("DJANGO_SETTINGS_MODULE", "x")'); expect(ways()[0]).toBe('python manage.py runserver')
    put('Cargo.toml', ''); put('src/main.rs', ''); put('go.mod', ''); put('main.go', ''); expect(ways().slice(2)).toEqual(['cargo run', 'go run .'])
  })
  it('finds nothing where nothing is said', () => { expect(ways()).toEqual([]); put('package.json', '{ broken'); put('app.py', 'print(1)'); expect(ways()).toEqual([]) })
  it('reads the address a program names, and only one of this computer', () => {
    expect(addressIn('  Local:   http://localhost:5173/\n  Network: http://192.168.1.4:5173/')).toBe('http://localhost:5173/'); expect(addressIn('Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C)')).toBe('http://127.0.0.1:8000'); expect(addressIn('on http://0.0.0.0:3000')).toBe('http://localhost:3000'); expect(addressIn('see https://vite.dev/config')).toBeNull(); expect(addressIn('http://localhost.evil.example/')).toBeNull()
  })
})
