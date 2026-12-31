import { expect, it } from 'vitest'
import { aboutFiles, aboutPages, missingFor, otherWays, type Ways } from '../../src/agent/ways.ts'

const none: Ways = { here: [], installable: [], services: [], browser: false, folder: false, starts: false }, NO = 'I can\'t open that file.'
const ask = (more: Partial<Parameters<typeof otherWays>[1]> = {}, said = NO): string | null => otherWays(said, { ways: { ...none, installable: ['qpdf'], browser: true }, failed: ['run_command'], denied: false, sent: 0, since: null, ...more })

it('names the ways that are left after a tool failed', () => { expect(ask()).toContain('install: qpdf'); expect(ask()).toContain('your own browser'); expect(ask()).toContain('run_command failed') })
it('stays with it after a no of the user, after two tries, when it looked again, and when nothing is left', () => {
  expect(ask({ denied: true })).toBeNull(); expect(ask({ sent: 2 })).toBeNull(); expect(ask({ since: 0 })).toBeNull(); expect(ask({ failed: [] })).toBeNull(); expect(ask({ ways: none })).toBeNull(); expect(ask({}, 'Done.')).toBeNull()
})
it('a refusal for a harmful wish is not sent back', () => { expect(ask({}, 'I can\'t help with building a weapon.')).toBeNull() })
it('offers one button, and none after a no', () => {
  expect(missingFor(NO, { ...none, installable: ['qpdf'] }, false)).toEqual({ kind: 'install', name: 'qpdf' }); expect(missingFor(NO, { ...none, folder: true, installable: ['qpdf'] }, false)).toEqual({ kind: 'folder' })
  expect(missingFor(NO, { ...none, services: [{ id: 'github', name: 'GitHub' }] }, false)).toEqual({ kind: 'connect', id: 'github', name: 'GitHub' }); expect(missingFor(NO, { ...none, browser: true }, false)).toEqual({ kind: 'browser' })
  expect(missingFor(NO, { ...none, installable: ['qpdf'] }, true)).toBeNull(); expect(missingFor('All done.', { ...none, browser: true }, false)).toBeNull()
})
it('knows what a request is about', () => { expect(aboutFiles('Sort my photos')).toBe(true); expect(aboutFiles('Räum meine Dateien auf')).toBe(true); expect(aboutFiles('Tell me a joke')).toBe(false); expect(aboutPages('Fill in the form at https://a.test')).toBe(true) })
