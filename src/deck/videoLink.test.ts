import { describe, expect, it } from 'vitest'
import { VIDEO_PATTERN, parseVideoLink, videoPageUrl, videoPlayerUrl } from './videoLink'

const ID = 'dQw4w9WgXcQ'

describe('video links', () => {
  it('reads every common kind of YouTube link', () => {
    for (const link of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&list=PL123&index=2`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=abc123`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://www.youtube.com/live/${ID}`,
      `youtube.com/watch?v=${ID}`,
      `  https://youtu.be/${ID}  `,
    ]) {
      expect(parseVideoLink(link), link).toEqual({ ref: `youtube:${ID}`, aspect: 16 / 9 })
    }
  })

  it('makes a YouTube Short portrait', () => {
    expect(parseVideoLink(`https://www.youtube.com/shorts/${ID}`)).toEqual({ ref: `youtube:${ID}`, aspect: 9 / 16 })
  })

  it('keeps a start time, in seconds', () => {
    expect(parseVideoLink(`https://youtu.be/${ID}?t=90`)?.ref).toBe(`youtube:${ID}@90`)
    expect(parseVideoLink(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)?.ref).toBe(`youtube:${ID}@90`)
    expect(parseVideoLink(`https://www.youtube.com/watch?v=${ID}&t=1h0m5s`)?.ref).toBe(`youtube:${ID}@3605`)
    expect(parseVideoLink(`https://www.youtube.com/watch?v=${ID}&t=nonsense`)?.ref).toBe(`youtube:${ID}`)
    expect(parseVideoLink('https://vimeo.com/76979871#t=45s')?.ref).toBe('vimeo:76979871@45')
  })

  it('reads Vimeo links, keeping an unlisted video’s hash', () => {
    expect(parseVideoLink('https://vimeo.com/76979871')?.ref).toBe('vimeo:76979871')
    expect(parseVideoLink('https://vimeo.com/channels/staffpicks/76979871')?.ref).toBe('vimeo:76979871')
    expect(parseVideoLink('https://vimeo.com/76979871/a1b2c3d4e5')?.ref).toBe('vimeo:76979871:a1b2c3d4e5')
    expect(parseVideoLink('https://player.vimeo.com/video/76979871?h=a1b2c3d4e5')?.ref).toBe(
      'vimeo:76979871:a1b2c3d4e5',
    )
  })

  it('refuses anything else', () => {
    for (const text of [
      '',
      'hello world',
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/@somechannel',
      'https://evil.youtube.com.example.com/watch?v=dQw4w9WgXcQ',
      'javascript:alert(1)',
      'ftp://youtu.be/dQw4w9WgXcQ',
      'https://vimeo.com/channels/staffpicks',
      `https://youtu.be/${ID} and more`,
    ]) {
      expect(parseVideoLink(text), text).toBeNull()
    }
  })

  it('only makes references the rules accept', () => {
    expect(VIDEO_PATTERN.test(`youtube:${ID}`)).toBe(true)
    expect(VIDEO_PATTERN.test('vimeo:1:abcdef@10')).toBe(true)
    expect(VIDEO_PATTERN.test('youtube:https://evil')).toBe(false)
    expect(VIDEO_PATTERN.test('vimeo:1:ABCDEF')).toBe(false)
  })

  it('plays from YouTube’s privacy-enhanced domain and asks Vimeo not to track', () => {
    expect(videoPlayerUrl(`youtube:${ID}@90`, { autoplay: true })).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1&autoplay=1&start=90`,
    )
    expect(videoPlayerUrl('vimeo:76979871:a1b2c3d4e5', { autoplay: false })).toBe(
      'https://player.vimeo.com/video/76979871?dnt=1&autoplay=0&h=a1b2c3d4e5',
    )
    expect(videoPlayerUrl('youtube:bad', { autoplay: true })).toBeNull()
    expect(videoPageUrl(`youtube:${ID}@90`)).toBe(`https://www.youtube.com/watch?v=${ID}&t=90s`)
  })
})
