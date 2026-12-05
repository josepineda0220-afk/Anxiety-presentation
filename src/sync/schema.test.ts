import { describe, expect, it } from 'vitest'
import { SAMPLE_BOXES, SAMPLE_SECTIONS } from '../test/fixtures'
import {
  LIMITS,
  arrangeLike,
  boxFromDoc,
  boxToData,
  decodeSnapshot,
  deckToSnapshot,
  encodeSnapshot,
  partDocument,
  partProblem,
  sameData,
  sectionFromDoc,
  sectionToData,
  snapshotToDeck,
  storedContent,
} from './schema'

describe('stored documents', () => {
  it('round-trips every section through its stored shape, focus and camera views included', () => {
    for (const section of SAMPLE_SECTIONS) {
      const stored = partDocument('section', sectionToData(section), null, 1, 'uid')
      expect(stored).not.toHaveProperty('slides')
      expect(sectionFromDoc(stored)).toEqual(sectionToData(section))
    }
  })

  it('round-trips every box', () => {
    for (const box of SAMPLE_BOXES) {
      expect(boxFromDoc(partDocument('box', boxToData(box), null, 1, 'uid'))).toEqual(boxToData(box))
    }
  })

  it('round-trips a box’s alignment, saving nothing for the left', () => {
    for (const align of ['center', 'right'] as const) {
      const box = boxToData({ ...SAMPLE_BOXES[0], align })
      expect(box.align).toBe(align)
      expect(boxFromDoc(partDocument('box', box, null, 1, 'uid'))).toEqual(box)
    }
    expect(boxToData({ ...SAMPLE_BOXES[0], align: 'left' })).not.toHaveProperty('align')
    expect(boxFromDoc({ ...boxToData(SAMPLE_BOXES[0]), align: 'justify' })).not.toHaveProperty('align')
  })

  it('round-trips an image box, and keeps it in a snapshot though it has no text', () => {
    const image = { ...SAMPLE_BOXES[0], id: 'pic', text: '', image: 'img-1', width: 30, height: 20 }
    const data = boxToData(image)
    expect(boxFromDoc(partDocument('box', data, null, 1, 'uid'))).toEqual(data)
    expect(deckToSnapshot(SAMPLE_SECTIONS, [image]).boxes).toEqual({ pic: data })
    expect(boxFromDoc({ ...data, image: 'not/an id' })).not.toHaveProperty('image')
    expect(partProblem('box', { ...data, image: 'not/an id' })).toMatch(/image/)
  })

  it('round-trips a box with mixed sizes and colours', () => {
    const box = boxToData({ ...SAMPLE_BOXES[0], sizes: 'h0-3', colors: 'g1-2,k3-4' })
    expect(boxFromDoc(partDocument('box', box, null, 1, 'uid'))).toEqual(box)
    expect(box).toMatchObject({ sizes: 'h0-3', colors: 'g1-2,k3-4' })
  })

  it('stamps every document with the schema version, revision and editor', () => {
    expect(partDocument('box', boxToData(SAMPLE_BOXES[0]), null, 7, 'uid')).toMatchObject({
      schemaVersion: 3,
      revision: 7,
      updatedBy: 'uid',
      deleted: false,
    })
  })

  it('keeps the last content in a removed part, so history can bring it back', () => {
    const previous = boxToData(SAMPLE_BOXES[0])
    const stored = partDocument('box', null, previous, 3, 'uid')
    expect(stored).toMatchObject({ ...previous, deleted: true })
    expect(boxFromDoc(stored)).toBeNull()
  })

  it('keeps boxes on screen and sizes within what the rules accept', () => {
    const box = { ...SAMPLE_BOXES[0], x: -0.2, y: 1.4, width: 260, height: 0 }
    expect(boxToData(box)).toMatchObject({ x: 0, y: 1, width: LIMITS.boxSize })
    expect(boxToData(box)).not.toHaveProperty('height')
  })

  it('leaves out the default cursor effect, so a saved section and the same one on screen compare equal', () => {
    const section = { ...SAMPLE_SECTIONS[0], cursorEffect: 'part' as const }
    expect(sectionToData(section)).not.toHaveProperty('cursorEffect')
    expect(sameData(sectionToData(section), sectionToData(SAMPLE_SECTIONS[0]))).toBe(true)
  })

  it('round-trips a video box, and refuses a video that is not a YouTube or Vimeo reference', () => {
    const video = {
      ...SAMPLE_BOXES[0],
      id: 'vid',
      text: '',
      video: 'vimeo:76979871:a1b2c3d4e5@30',
      width: 30,
      height: 16.88,
    }
    const data = boxToData(video)
    expect(boxFromDoc(data)).toEqual(data)
    expect(deckToSnapshot(SAMPLE_SECTIONS, [video]).boxes).toEqual({ vid: data })
    expect(boxFromDoc({ ...data, video: 'https://evil.example.com/x' })).not.toHaveProperty('video')
    expect(partProblem('box', { ...data, video: 'https://evil.example.com/x' })).toMatch(/video/)
    expect(partProblem('box', { ...data, image: 'img-1' })).toMatch(/video/)
  })

  it('saves the model in the middle, or none, for any slide', () => {
    const plain = SAMPLE_SECTIONS[0]
    const placed = {
      ...plain,
      slides: plain.slides.map((s, i) => ({ ...s, side: (['center', 'none', 'left', 'right'] as const)[i % 4] })),
    }
    const stored = storedContent('section', sectionToData(placed))
    expect(stored.slideSides).toEqual(placed.slides.map((s) => (s.side === 'right' ? '' : s.side)))
    expect(sectionFromDoc(stored)?.slides.map((s) => s.side ?? 'right')).toEqual(placed.slides.map((s) => s.side))
    expect(sectionFromDoc({ ...stored, slideSides: placed.slides.map(() => 'top') })?.slides[0]).not.toHaveProperty(
      'side',
    )
  })

  it('saves which side each slide puts the brain on, only when one is on the left', () => {
    const plain = SAMPLE_SECTIONS[0]
    expect(sectionToData({ ...plain, slides: plain.slides.map((s) => ({ ...s, side: 'right' as const })) })).toEqual(
      sectionToData(plain),
    )
    const moved = { ...plain, slides: plain.slides.map((s, i) => (i === 0 ? { ...s, side: 'left' as const } : s)) }
    expect(sectionFromDoc(sectionToData(moved))?.slides[0].side).toBe('left')
    // As written to Firestore: one list entry per slide, and no list at all when none is on the left.
    const stored = storedContent('section', sectionToData(moved))
    expect(stored.slideSides).toEqual(moved.slides.map((_, i) => (i === 0 ? 'left' : '')))
    expect(sectionFromDoc(stored)?.slides.map((s) => s.side)).toEqual(
      moved.slides.map((_, i) => (i === 0 ? 'left' : undefined)),
    )
    expect(storedContent('section', sectionToData(plain))).not.toHaveProperty('slideSides')
  })

  it('saves each slide’s own backdrop, cursor and dots, only for slides that pick one', () => {
    const plain = SAMPLE_SECTIONS[1]
    const own = {
      ...plain,
      slides: [
        {
          ...plain.slides[0],
          backdrop: 'pink' as const,
          cursorEffect: 'ripple' as const,
          particles: 'sparkle' as const,
        },
        { id: 'second', title: 'Second', focus: { parts: [], paths: [] } },
      ],
    }
    const stored = storedContent('section', sectionToData(own))
    expect(stored.slideBackdrops).toEqual(['pink', ''])
    expect(stored.slideCursors).toEqual(['ripple', ''])
    expect(stored.slideParticles).toEqual(['sparkle', ''])
    expect(sectionFromDoc(stored)?.slides).toEqual(sectionToData(own).slides)
    expect(sectionFromDoc(stored)?.slides[1]).not.toHaveProperty('backdrop')
    for (const list of ['slideBackdrops', 'slideCursors', 'slideParticles']) {
      expect(storedContent('section', sectionToData(plain))).not.toHaveProperty(list)
    }
    // Values the app does not know are dropped, so the slide uses its section's.
    expect(sectionFromDoc({ ...stored, slideBackdrops: ['green', ''] })?.slides[0]).not.toHaveProperty('backdrop')
  })

  it('puts ids in a wanted order, keeping ids it leaves out after them', () => {
    expect(arrangeLike(['a', 'b', 'c', 'd'], ['c', 'a', 'x'])).toEqual(['c', 'a', 'b', 'd'])
    expect(arrangeLike(['a', 'b'], [])).toEqual(['a', 'b'])
  })

  it('saves sparkle dots and the pink, black and red & green backdrops, and reads them back', () => {
    expect(sectionToData({ ...SAMPLE_SECTIONS[0], particles: 'plain' })).not.toHaveProperty('particles')
    for (const backdrop of ['pink', 'black', 'festive'] as const) {
      const data = sectionToData({ ...SAMPLE_SECTIONS[0], backdrop, particles: 'sparkle' })
      expect(sectionFromDoc(data)).toMatchObject({ backdrop, particles: 'sparkle' })
    }
    expect(sectionFromDoc({ ...sectionToData(SAMPLE_SECTIONS[0]), backdrop: 'green' })).toBeNull()
  })
})

describe('partProblem', () => {
  it('explains text that is too long, and passes text at the limit', () => {
    const box = boxToData(SAMPLE_BOXES[0])
    expect(partProblem('box', { ...box, text: 'x'.repeat(LIMITS.textLength) })).toBeNull()
    expect(partProblem('box', { ...box, text: 'x'.repeat(LIMITS.textLength + 1) })).toMatch(/5,000/)
  })

  it('explains text that changes size or colour too many times', () => {
    const box = boxToData(SAMPLE_BOXES[0])
    const long = 'h0-1,'.repeat(LIMITS.formatListLength / 5) + 'h0-1'
    expect(partProblem('box', { ...box, sizes: long })).toMatch(/too many times/)
    expect(partProblem('box', { ...box, colors: long })).toMatch(/too many times/)
  })

  it('explains a section with no title or too many slides', () => {
    const section = sectionToData(SAMPLE_SECTIONS[0])
    expect(partProblem('section', { ...section, title: ' ' })).toMatch(/title/)
    const slides = Array.from({ length: 31 }, (_, i) => ({ ...section.slides[0], id: `s${i}` }))
    expect(partProblem('section', { ...section, slides })).toMatch(/30 slides/)
  })
})

describe('snapshots', () => {
  it('round-trips a whole deck, in order, dropping empty boxes', () => {
    const boxes = [...SAMPLE_BOXES, { ...SAMPLE_BOXES[0], id: 'empty', text: '  ' }]
    const snapshot = deckToSnapshot(SAMPLE_SECTIONS, boxes)
    expect(snapshot.boxes).not.toHaveProperty('empty')
    const decoded = decodeSnapshot(encodeSnapshot(snapshot))!
    expect(decoded).toEqual(snapshot)
    const deck = snapshotToDeck(decoded)
    expect(deck.sections.map((s) => s.id)).toEqual(SAMPLE_SECTIONS.map((s) => s.id))
    expect(deck.boxes).toHaveLength(SAMPLE_BOXES.length)
  })

  it('stays well under the size limit for a version', () => {
    expect(encodeSnapshot(deckToSnapshot(SAMPLE_SECTIONS, SAMPLE_BOXES)).length).toBeLessThan(
      LIMITS.snapshotJsonLength / 10,
    )
  })

  it('reads decks saved before models became pluggable: regions are parts, circuits are paths', () => {
    const old = {
      sectionOrder: ['s'],
      sections: {
        s: {
          title: 'Old',
          backdrop: 'blue',
          slides: [{ id: 'a', title: 'A', focus: { regions: ['amygdala'], circuits: ['cstc'] } }],
        },
      },
      boxes: {},
    }
    expect(decodeSnapshot(JSON.stringify(old))?.sections.s.slides[0].focus).toEqual({
      parts: ['amygdala'],
      paths: ['cstc'],
    })
  })

  it('drops ids, poses and duplicates the app would never save', () => {
    const raw = {
      sectionOrder: ['s', 's', 'missing'],
      sections: {
        s: {
          title: 'T',
          backdrop: 'blue',
          slides: [
            {
              id: 'a',
              title: 'A',
              focus: { parts: ['ok', 'not ok', 'ok', 7], paths: [], pose: { yaw: 'left', pitch: 0 } },
            },
          ],
        },
      },
      boxes: {
        'bad id': { slide: 'a', text: 'x', x: 0, y: 0 },
        good: { slide: 'a', text: 'x', x: 0, y: 0, style: 'huge' },
      },
    }
    const snapshot = decodeSnapshot(JSON.stringify(raw))!
    expect(snapshot.sectionOrder).toEqual(['s'])
    expect(snapshot.sections.s.slides[0].focus).toEqual({ parts: ['ok'], paths: [] })
    expect(Object.keys(snapshot.boxes)).toEqual(['good'])
    expect(snapshot.boxes.good.style).toBe('body')
  })

  it('rejects something that is not a snapshot', () => {
    expect(decodeSnapshot('not json')).toBeNull()
    expect(decodeSnapshot('{"sections":[]}')).toBeNull()
  })
})
