import { describe, expect, it } from 'vitest'
import { parseRoute, routePath } from './route'

describe('routes', () => {
  it('opens the home screen for / and anything it does not know', () => {
    expect(parseRoute('/')).toEqual({ name: 'home' })
    expect(parseRoute('/settings')).toEqual({ name: 'home' })
    expect(parseRoute('/d/')).toEqual({ name: 'home' })
    expect(parseRoute('/d/not ok')).toEqual({ name: 'home' })
    expect(parseRoute('/d/a/b')).toEqual({ name: 'home' })
  })

  it('opens a deck by id, on the slide ?view= names', () => {
    expect(parseRoute('/d/AbC123_-x')).toEqual({ name: 'deck', deckId: 'AbC123_-x', view: null })
    expect(parseRoute('/d/AbC123/', '?view=2-1')).toEqual({ name: 'deck', deckId: 'AbC123', view: '2-1' })
  })

  it('opens a guest invite from the part after #', () => {
    expect(parseRoute('/join', '', '#AbC123.xYz_9')).toEqual({
      name: 'join',
      invite: { deckId: 'AbC123', inviteId: 'xYz_9' },
    })
    expect(parseRoute('/join/', '', '')).toEqual({ name: 'join', invite: null })
    expect(parseRoute('/join', '', '#only-one-part')).toEqual({ name: 'join', invite: null })
    expect(parseRoute('/join', '', '#a.b.c')).toEqual({ name: 'join', invite: null })
  })

  it('writes the same paths back', () => {
    expect(routePath({ name: 'home' })).toBe('/')
    expect(routePath({ name: 'deck', deckId: 'abc', view: null })).toBe('/d/abc')
    // The invite stays out of the address once read.
    expect(routePath({ name: 'join', invite: { deckId: 'a', inviteId: 'b' } })).toBe('/join')
  })
})
