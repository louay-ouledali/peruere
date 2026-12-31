import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { playerOf, videoPlayer } from '@app/shared'
import { named, PLAYER } from '../src/main/player.ts'

describe('the player of a video', () => {
  it('has one address, and an id can\'t lead anywhere else', () => {
    expect(playerOf('aqz-KE-bpKQ')).toBe('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&rel=0')
    for (const bad of ['', 'short', '../../evil/', 'aqz-KE-bpKQ?x', 'aqz-KE-bpKQ\n', 'https://evil.test']) expect(playerOf(bad)).toBeNull()
  })
  it('plays direct watch addresses in the side panel and rejects search pages', () => {
    const id = 'aqz-KE-bpKQ'
    for (const address of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}`, `https://www.youtube.com/shorts/${id}`]) expect(videoPlayer(address)).toBe(playerOf(id))
    expect(videoPlayer(`https://www.youtube.com/results?search_query=${id}`)).toBeNull()
  })
  it('is told the name of the app, and nobody else is', () => {
    expect(PLAYER).toBe('https://www.youtube-nocookie.com/embed/*')
    expect(named('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ', { referer: 'file:///C:/Users/someone', Accept: '*/*' })).toEqual({ Accept: '*/*', Referer: 'https://local.peruere.desktop/' })
    for (const other of ['https://www.youtube-nocookie.com/api/stats', 'https://www.youtube-nocookie.com.evil.test/embed/x', 'https://evil.test/?https://www.youtube-nocookie.com/embed/x']) expect(named(other, { Accept: 'a' })).toEqual({ Accept: 'a' })
  })
  it('is the only page the window may show inside itself', () => {
    const rules = /Content-Security-Policy" content="([^"]+)"/.exec(readFileSync(join(import.meta.dirname, '../src/renderer/index.html'), 'utf8'))![1]!.split('; ')
    expect(rules).toContain('frame-src https://www.youtube-nocookie.com'); expect(rules).toContain("default-src 'self'"); expect(rules.filter((r) => /https:/.test(r))).toHaveLength(1)
  })
})
