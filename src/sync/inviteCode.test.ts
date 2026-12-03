import { describe, expect, it } from 'vitest'
import {
  CODE_LENGTH,
  CODE_PATTERN,
  formatInviteCode,
  generateInviteCode,
  hashInviteCode,
  inviteFragment,
  newSalt,
  normalizeInviteCode,
  parseInviteFragment,
} from './inviteCode'

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

describe('invite passwords', () => {
  it('are 16 characters of Crockford base 32, different every time', () => {
    const codes = Array.from({ length: 200 }, generateInviteCode)
    for (const code of codes) {
      expect(code).toHaveLength(CODE_LENGTH)
      expect(code).toMatch(CODE_PATTERN)
      expect(code).not.toMatch(/[ILOU]/)
    }
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('use every character of the alphabet, so none is favoured or missing', () => {
    const seen = new Set(Array.from({ length: 400 }, generateInviteCode).join(''))
    expect(seen.size).toBe(32)
  })

  it('read in groups of four', () => {
    expect(formatInviteCode('7KQ4MZ2X9TRBWH6F')).toBe('7KQ4-MZ2X-9TRB-WH6F')
  })

  it('accept what people type: any case, spaces and dashes, and letters that look like digits', () => {
    expect(normalizeInviteCode('7kq4-mz2x 9trb-wh6f')).toBe('7KQ4MZ2X9TRBWH6F')
    expect(normalizeInviteCode('OOOO-IIII-LLLL-0000')).toBe('0000111111110000')
    expect(normalizeInviteCode(' 7KQ4MZ2X9TRBWH6F\n')).toBe('7KQ4MZ2X9TRBWH6F')
  })

  it('refuse anything that cannot be a password', () => {
    expect(normalizeInviteCode('')).toBeNull()
    expect(normalizeInviteCode('7KQ4-MZ2X-9TRB')).toBeNull()
    expect(normalizeInviteCode('7KQ4-MZ2X-9TRB-WH6F-0')).toBeNull()
    expect(normalizeInviteCode('UUUU-UUUU-UUUU-UUUU')).toBeNull()
    expect(normalizeInviteCode("7KQ4MZ2X9TRBWH6' OR 1=1")).toBeNull()
  })
})

describe('invite hashes', () => {
  it('are SHA-256 of the salt, a colon and the password, as firestore.rules computes them', async () => {
    // printf '%s' 'AAAAAAAAAAAAAAAAAAAAAA:7KQ4MZ2X9TRBWH6F' | shasum -a 256
    const hash = await hashInviteCode('AAAAAAAAAAAAAAAAAAAAAA', '7KQ4MZ2X9TRBWH6F')
    expect(hash).toHaveLength(32)
    expect(hex(hash)).toBe('e8f8a92d7af5ed8f40d95bfe2e87b969da9de16e9131fe68e766c5e70aafd7d0')
  })

  it('differ by salt, so the same password never hashes the same twice', async () => {
    const a = await hashInviteCode(newSalt(), '7KQ4MZ2X9TRBWH6F')
    const b = await hashInviteCode(newSalt(), '7KQ4MZ2X9TRBWH6F')
    expect(hex(a)).not.toBe(hex(b))
  })

  it('use salts of 22 URL-safe characters, as the rules require', () => {
    for (let i = 0; i < 50; i++) expect(newSalt()).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })
})

describe('invite links', () => {
  it('carry the deck and invite after the #, and never the password', () => {
    const fragment = inviteFragment('deckAbc123', 'inviteXyz789')
    expect(fragment).toBe('#deckAbc123.inviteXyz789')
    expect(parseInviteFragment(fragment)).toEqual({ deckId: 'deckAbc123', inviteId: 'inviteXyz789' })
  })

  it('refuse anything else', () => {
    expect(parseInviteFragment('')).toBeNull()
    expect(parseInviteFragment('#deck')).toBeNull()
    expect(parseInviteFragment('#a.b.c')).toBeNull()
    expect(parseInviteFragment('#a.b?x=1')).toBeNull()
  })
})
