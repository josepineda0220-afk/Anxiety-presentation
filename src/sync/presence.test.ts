import { describe, expect, it } from 'vitest'
import { STALE_MS, onlineOthers, type PresenceRecord } from './presence'

const NOW = 1_000_000
const me = { uid: 'me', name: 'Olivia', role: 'owner' as const }
const at = (uid: string, name: string, role: PresenceRecord['role'], ago = 0): PresenceRecord => ({
  uid,
  name,
  role,
  seenAt: NOW - ago,
})

describe('who is online', () => {
  it('is everyone seen recently except the one looking', () => {
    const people = onlineOthers([at('me', 'Olivia', 'owner'), at('e1', 'Pat', 'editor')], me, NOW, 0)
    expect(people).toEqual([{ uid: 'e1', name: 'Pat', role: 'editor' }])
  })

  it('is nobody when only the one looking is here', () => {
    expect(onlineOthers([at('me', 'Olivia', 'owner')], me, NOW, 0)).toEqual([])
  })

  it('leaves out anyone not seen for a while', () => {
    const records = [at('e1', 'Pat', 'editor', STALE_MS - 1), at('e2', 'Lee', 'editor', STALE_MS + 1)]
    expect(onlineOthers(records, me, NOW, 0).map((p) => p.uid)).toEqual(['e1'])
  })

  it('judges “a while” by the server’s clock, not this device’s', () => {
    const records = [at('e1', 'Pat', 'editor', STALE_MS + 5_000)]
    expect(onlineOthers(records, me, NOW, 0)).toHaveLength(0)
    // This device's clock runs 10 s ahead of the server's.
    expect(onlineOthers(records, me, NOW, -10_000)).toHaveLength(1)
  })

  it('shows a guest on several devices once, and not at all to themselves', () => {
    const records = [at('g1', 'Sam', 'guest'), at('g2', 'Sam', 'guest'), at('g3', 'Ana', 'guest')]
    expect(onlineOthers(records, me, NOW, 0).map((p) => p.name)).toEqual(['Ana', 'Sam'])
    const sam = { uid: 'g1', name: 'Sam', role: 'guest' as const }
    expect(onlineOthers(records, sam, NOW, 0).map((p) => p.name)).toEqual(['Ana'])
  })

  it('lists the owner, then editors, then guests, each by name', () => {
    const records = [
      at('g1', 'Zed', 'guest'),
      at('e1', 'Pat', 'editor'),
      at('o', 'Olivia', 'owner'),
      at('e2', 'Ann', 'editor'),
    ]
    const pat = { uid: 'e1', name: 'Pat', role: 'editor' as const }
    expect(onlineOthers(records, pat, NOW, 0).map((p) => p.name)).toEqual(['Olivia', 'Ann', 'Zed'])
  })
})
