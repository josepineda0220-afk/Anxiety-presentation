import { describe, expect, it } from 'vitest'
import { initialOf } from './OnlineNow'

describe('initials', () => {
  it('are the first letter of a name, in capitals', () => {
    expect(initialOf('Jason')).toBe('J')
    expect(initialOf('  sam ')).toBe('S')
    expect(initialOf('pal@example.com')).toBe('P')
  })

  it('keep a letter made of more than one code unit whole', () => {
    expect(initialOf('𝒜da')).toBe('𝒜')
    expect(initialOf('Émile')).toBe('É')
  })

  it('fall back to a question mark for a blank name', () => {
    expect(initialOf('   ')).toBe('?')
  })
})
