import { describe, expect, it } from 'vitest'
import { formFactor, toolsScroll } from './viewport'

const size = (width: number, height: number) => ({ width, height })

describe('formFactor', () => {
  it('treats a mouse or trackpad as a desktop, whatever the screen', () => {
    expect(formFactor(size(1512, 982), false)).toEqual({ form: 'desktop' })
    expect(formFactor(size(393, 852), false)).toEqual({ form: 'desktop' })
  })

  it('finds slab phones, in either orientation', () => {
    expect(formFactor(size(393, 852), true)).toEqual({ form: 'slab' }) // iPhone Pro
    expect(formFactor(size(932, 430), true)).toEqual({ form: 'slab' }) // iPhone Pro Max, landscape
    expect(formFactor(size(375, 667), true)).toEqual({ form: 'slab' }) // iPhone SE
    expect(formFactor(size(412, 915), true)).toEqual({ form: 'slab' }) // Android
  })

  it('tells the folding phone’s two screens apart', () => {
    expect(formFactor(size(466, 678), true)).toEqual({ form: 'fold', fold: 'cover' }) // iPhone Duo, closed
    expect(formFactor(size(678, 466), true)).toEqual({ form: 'fold', fold: 'cover' })
    expect(formFactor(size(626, 890), true)).toEqual({ form: 'fold', fold: 'open' }) // iPhone Duo, open
    expect(formFactor(size(890, 626), true)).toEqual({ form: 'fold', fold: 'open' })
  })

  it('finds tablets', () => {
    expect(formFactor(size(744, 1133), true)).toEqual({ form: 'tablet' }) // iPad mini
    expect(formFactor(size(1180, 820), true)).toEqual({ form: 'tablet' })
    expect(formFactor(size(0, 0), true)).toEqual({ form: 'tablet' })
  })
})

describe('toolsScroll', () => {
  it('scrolls the rows on slab phones and the folding phone’s outside screen', () => {
    expect(toolsScroll({ form: 'slab' }, size(852, 393))).toBe(true)
    expect(toolsScroll({ form: 'fold', fold: 'cover' }, size(678, 466))).toBe(true)
  })

  it('wraps them on a desktop, a tablet and an open folding phone held upright', () => {
    expect(toolsScroll({ form: 'desktop' }, size(400, 800))).toBe(false)
    expect(toolsScroll({ form: 'tablet' }, size(1180, 820))).toBe(false)
    expect(toolsScroll({ form: 'fold', fold: 'open' }, size(626, 800))).toBe(false)
  })

  it('scrolls them on an open folding phone held sideways, below the browser bars', () => {
    expect(toolsScroll({ form: 'fold', fold: 'open' }, size(890, 540))).toBe(true)
  })

  it('scrolls them in a narrow split-view window on a tablet', () => {
    expect(toolsScroll({ form: 'tablet' }, size(375, 820))).toBe(true)
  })
})
