import { expect, it } from 'vitest'
import { cameTrue, fitting, MOST, SHEETS, suits, unwritten } from '../../src/programs/patterns.ts'

const all = (): boolean => true, only = (...names: string[]) => (n: string): boolean => names.includes(n)

it('each table says where it comes from and which version was read', () => {
  for (const [name, s] of Object.entries(SHEETS)) { expect(s.version, name).not.toBe(''); expect(s.source, name).toMatch(/https:\/\/|its own short help/); for (const p of s.patterns) expect(p.command, name).toMatch(new RegExp(`^(npx )?(${name}|uvx|scp)\\b`)) }
})
it('gives the exact command for a release, a container and a cut, in three languages', () => {
  expect(fitting('Make a new release on GitHub with the zip', all)).toContain('gh release create v1.2.3')
  expect(fitting('Baue ein Docker Image', all)).toContain('docker build -t NAME .')
  expect(fitting('Coupe la vidéo a.mp4 après une minute', all)).toContain('-ss 00:01:00')
})
it('names only programs that are here, never more than eight, and nothing for small talk', () => {
  expect(fitting('Create a pull request on GitHub and push', only('git'))).not.toContain('gh ')
  expect(fitting('Use git, gh, docker, npm, kubectl and firebase: push, deploy, install, build the image, logs, new branch, merge, release', all).split('\n').length).toBeLessThanOrEqual(MOST + 2)
  expect(fitting('How are you today?', all)).toBe(''); expect(fitting('What is a good name for a cat?', all)).toBe('')
})
it('says what a program can\'t do, and names only tools that are there', () => {
  expect(fitting('Join these two PDFs', all)).toContain('ffmpeg can\'t read PDFs'); expect(fitting('Join these two PDFs', all)).toContain('qpdf A.pdf --pages . B.pdf')
  expect(fitting('Write it as a Word document', all)).not.toContain('make_file'); expect(fitting('Write it as a Word document', all, ['make_file'])).toContain('make_file')
})
it('uses py where only that is here', () => { expect(fitting('Install the Python package requests with pip', only('py'))).toContain('py -m pip install NAME') })
it('knows a named program without patterns, but not an ordinary word', () => {
  expect(unwritten('Use rclone to copy it', ['rclone', 'go'])).toBe('rclone'); expect(unwritten('Let us go and look at the code', ['go', 'code'])).toBeNull(); expect(unwritten('Build it with go', ['go'])).toBe('go')
})
it('knows which programs a request is about', () => { expect(suits('Cut the video')).toEqual(['ffmpeg']); expect(suits('Join the PDFs')).toEqual(['qpdf']); expect(suits('Hello')).toEqual([]) })
it('recognises its own pattern in what ran, and no other command', () => {
  expect(cameTrue('Take the audio out of film.mp4', ['ffmpeg', '-i', 'film.mp4', '-vn', 'film.mp3'])).toEqual(['ffmpeg -n -i IN.mp4 -vn OUT.mp3'])
  expect(cameTrue('Take the audio out of film.mp4', ['ffmpeg', '-i', 'film.mp4', 'film.mkv'])).toEqual([]); expect(cameTrue('Take the audio out', ['rm', '-rf', '-vn'])).toEqual([])
  expect(fitting('Take the audio out of film.mp4', all, [], { 'ffmpeg -n -i IN.mp4 -vn OUT.mp3': 2 }).split('\n')[1]).toContain('worked here before')
})
