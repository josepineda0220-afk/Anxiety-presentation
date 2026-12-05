import { beforeEach, describe, expect, it, vi } from 'vitest'

// No cloud in unit tests, whatever the local .env sets up.
vi.stubEnv('VITE_FIREBASE_API_KEY', '')

// The store saves to localStorage, which Node does not have.
const saved = new Map<string, string>()
globalThis.localStorage = {
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, value) => void saved.set(key, value),
  removeItem: (key) => void saved.delete(key),
  clear: () => saved.clear(),
  key: (index) => [...saved.keys()][index] ?? null,
  get length() {
    return saved.size
  },
}

const { STARTER_TEXT, imageBoxSize, placeNewBox, shownTextFormat, useDeck } = await import('./deckStore')
const { blankDeck } = await import('../data/sections')
const { getAllSlides, goToSection, goToSlide, stepSlide } = await import('./slides')
const { useStage } = await import('../stage/focusStore')

type Section = import('../data/sections').Section

/**
 * A deck to test with: 9 sections, the first with one slide, the second with two and the rest with
 * three, all on the blue backdrop. Slide ids are "<section>-<slide>".
 */
const SECTIONS: Section[] = Array.from({ length: 9 }, (_, s) => ({
  id: `sec-${s + 1}`,
  title: `Section ${s + 1}`,
  backdrop: 'blue',
  slides: Array.from({ length: s === 0 ? 1 : s === 1 ? 2 : 3 }, (_, i) => ({
    id: `${s + 1}-${i + 1}`,
    title: `Slide ${s + 1}.${i + 1}`,
    focus: { parts: [], paths: [] },
  })),
}))
const SAMPLE_BOX = {
  id: 'sample',
  slide: '1-1',
  text: 'Sample',
  style: 'body',
  color: 'white',
  look: 'clear',
  x: 0.05,
  y: 0.3,
} as const

const deck = () => useDeck.getState()
const only = () => {
  expect(deck().boxes).toHaveLength(1)
  return deck().boxes[0]
}

beforeEach(() => {
  useDeck.setState({
    slide: '1-1',
    sections: structuredClone(SECTIONS),
    inputMode: true,
    canEdit: true,
    selectedId: null,
    editingId: null,
    boxes: [],
    format: { style: 'body', color: 'white', look: 'clear' },
  })
  useStage.setState({
    focus: { parts: [], paths: [] },
    backdrop: 'blue',
    cursorEffect: 'part',
    particles: 'plain',
    side: 'right',
    explore: false,
    shift: 0.17,
  })
})

describe('adding a text box', () => {
  it('puts it on the current slide in the current format, ready to type over', () => {
    deck().setSlide('3')
    deck().applyFormat({ style: 'title', look: 'frosted' })
    deck().addBox()
    const box = only()
    expect(box).toMatchObject({ slide: '3', style: 'title', color: 'white', look: 'frosted', text: STARTER_TEXT.title })
    expect(deck().selectedId).toBe(box.id)
    expect(deck().editingId).toBe(box.id)
  })

  it('steps each new box down so they do not stack', () => {
    deck().addBox()
    deck().updateBox(deck().boxes[0].id, { text: 'First' })
    deck().addBox()
    const [first, second] = deck().boxes
    expect(first).toMatchObject(placeNewBox(0))
    expect(second).toMatchObject(placeNewBox(1))
    expect(second.y).toBeGreaterThan(first.y)
  })

  it('counts only the boxes on this slide when placing', () => {
    deck().addBox()
    deck().setSlide('2')
    deck().addBox()
    expect(deck().boxes[1]).toMatchObject({ slide: '2', ...placeNewBox(0) })
  })
})

describe('finishing an edit', () => {
  it('removes a box that was emptied', () => {
    deck().addBox()
    deck().updateBox(only().id, { text: '  \n ' })
    deck().stopEditing()
    expect(deck().boxes).toHaveLength(0)
    expect(deck().selectedId).toBeNull()
    expect(deck().editingId).toBeNull()
  })

  it('drops trailing blank lines and keeps the box selected', () => {
    deck().addBox()
    const { id } = only()
    deck().updateBox(id, { text: 'Fear vs worry\n\n' })
    deck().stopEditing()
    expect(only().text).toBe('Fear vs worry')
    expect(deck().selectedId).toBe(id)
  })

  it('happens when another box is selected, the slide changes, or input mode ends', () => {
    deck().addBox()
    deck().updateBox(only().id, { text: '' })
    deck().select(null)
    expect(deck().boxes).toHaveLength(0)

    deck().addBox()
    deck().updateBox(only().id, { text: '' })
    deck().setSlide('2')
    expect(deck().boxes).toHaveLength(0)

    deck().addBox()
    deck().setInputMode(false)
    expect(only().text).toBe(STARTER_TEXT.body)
    expect(deck().editingId).toBeNull()
    expect(deck().selectedId).toBeNull()
  })
})

describe('formatting', () => {
  it('restyles the selected box and carries its format to the next one', () => {
    deck().addBox()
    deck().stopEditing()
    deck().applyFormat({ color: 'black' })
    deck().applyFormat({ look: 'frosted' })
    expect(only()).toMatchObject({ style: 'body', color: 'black', look: 'frosted' })
    expect(deck().format).toEqual({ style: 'body', color: 'black', look: 'frosted' })
  })

  it('only sets up the next box when nothing is selected', () => {
    deck().addBox()
    deck().select(null)
    deck().applyFormat({ style: 'heading', color: 'grey' })
    expect(only()).toMatchObject({ style: 'body', color: 'white' })
    expect(deck().format).toEqual({ style: 'heading', color: 'grey', look: 'clear' })
  })
})

describe('alignment', () => {
  it('lines up the selected box’s text, storing nothing for the left', () => {
    deck().addBox()
    deck().stopEditing()
    deck().applyFormat({ align: 'center' })
    expect(only().align).toBe('center')
    expect(deck().format.align).toBe('center')
    deck().applyFormat({ align: 'right' })
    expect(only().align).toBe('right')
    deck().applyFormat({ align: 'left' })
    expect(only()).not.toHaveProperty('align')
    expect(deck().format).not.toHaveProperty('align')
  })

  it('applies to the whole box while typing, leaving its sizes and colours alone', () => {
    deck().addBox()
    deck().typeText(only().id, 'Hello world', 11)
    deck().setTextCursor(only().id, 0, 5)
    deck().applyFormat({ align: 'right' })
    expect(only()).toMatchObject({ align: 'right', text: 'Hello world' })
    expect(only().sizes).toBeUndefined()
    expect(deck().editingId).toBe(only().id)
  })

  it('sets up the next box when nothing is selected', () => {
    deck().applyFormat({ align: 'center' })
    deck().addBox()
    expect(only().align).toBe('center')
    deck().stopEditing()
    deck().select(null)
    deck().applyFormat({ align: 'left' })
    deck().addBox()
    expect(deck().boxes[1]).not.toHaveProperty('align')
  })
})

describe('images', () => {
  const PHOTO = { id: 'img-1', width: 1600, height: 900 }

  it('puts an image on the current slide, selected and not being typed in, in its own shape', () => {
    deck().addImage(PHOTO)
    expect(only()).toMatchObject({ slide: '1-1', image: 'img-1', text: '', ...imageBoxSize(PHOTO) })
    expect(only().width! / only().height!).toBeCloseTo(16 / 9, 2)
    expect(deck().selectedId).toBe(only().id)
    expect(deck().editingId).toBeNull()
  })

  it('fits a tall picture by its height and a wide one by its width', () => {
    expect(imageBoxSize({ width: 500, height: 1000 })).toEqual({ width: 15, height: 30 })
    expect(imageBoxSize({ width: 3000, height: 1000 })).toEqual({ width: 34, height: 11.33 })
  })

  it('goes where it was dropped, kept on screen', () => {
    deck().addImage(PHOTO, { x: 0.4, y: 1.3 })
    expect(only()).toMatchObject({ x: 0.4, y: 1 })
  })

  it('is never typed in, and the text formats leave it alone', () => {
    deck().addImage(PHOTO)
    const before = only()
    deck().startEditing(before.id)
    expect(deck().editingId).toBeNull()
    expect(deck().selectedId).toBe(before.id)
    deck().applyFormat({ style: 'title', color: 'black', look: 'frosted', align: 'center' })
    expect(only()).toBe(before)
  })

  it('stays when editing elsewhere ends, though it has no text', () => {
    deck().addImage(PHOTO)
    deck().addBox()
    deck().stopEditing()
    expect(deck().boxes.map((b) => b.image)).toEqual(['img-1', undefined])
  })

  it('moves and resizes like any box', () => {
    deck().addImage(PHOTO)
    deck().updateBox(only().id, { x: 0.5, width: 20, height: 11.25 })
    expect(only()).toMatchObject({ x: 0.5, width: 20, height: 11.25, image: 'img-1' })
  })
})

describe('videos', () => {
  const VIDEO = { ref: 'youtube:dQw4w9WgXcQ', aspect: 16 / 9 }

  it('puts a video on the current slide, selected, in its own shape', () => {
    deck().addVideo(VIDEO)
    expect(only()).toMatchObject({ slide: '1-1', video: VIDEO.ref, text: '' })
    expect(only()).not.toHaveProperty('image')
    expect(only().width! / only().height!).toBeCloseTo(16 / 9, 2)
    expect(deck().selectedId).toBe(only().id)
    expect(deck().editingId).toBeNull()
  })

  it('makes a portrait video tall, like a picture', () => {
    deck().addVideo({ ref: VIDEO.ref, aspect: 9 / 16 })
    expect(only()).toMatchObject(imageBoxSize({ width: 9, height: 16 }))
  })

  it('is never typed in, and the text formats leave it alone', () => {
    deck().addVideo(VIDEO)
    const before = only()
    deck().startEditing(before.id)
    expect(deck().editingId).toBeNull()
    deck().applyFormat({ style: 'title', color: 'black', look: 'frosted', align: 'center' })
    expect(only()).toBe(before)
  })
})

describe('formatting part of a box', () => {
  /** A box being typed in, with this text and the cursor here. */
  const typing = (text: string, start: number, end = start) => {
    deck().addBox()
    const { id } = only()
    deck().typeText(id, text, text.length)
    deck().setTextCursor(id, start, end)
    return id
  }

  it('changes only the selected text', () => {
    typing('Fear and worry', 0, 4)
    deck().applyFormat({ style: 'heading', color: 'grey' })
    expect(only()).toMatchObject({ style: 'body', sizes: 'h0-4', color: 'white', colors: 'g0-4' })
  })

  it('with nothing selected, applies the pick to what is typed next', () => {
    const id = typing('Fear ', 5)
    deck().applyFormat({ style: 'title' })
    deck().applyFormat({ color: 'black' })
    expect(only()).toMatchObject({ style: 'body', color: 'white' })
    expect(shownTextFormat(deck(), 'style')).toBe('title')
    expect(shownTextFormat(deck(), 'color')).toBe('black')
    // The browser reports the unmoved caret again, which must not drop the pick.
    deck().setTextCursor(id, 5, 5)
    deck().typeText(id, 'Fear now', 8)
    expect(only()).toMatchObject({ sizes: 't5-8', colors: 'k5-8' })
  })

  it('forgets the pick when the caret moves', () => {
    const id = typing('Fear', 4)
    deck().applyFormat({ style: 'title' })
    deck().setTextCursor(id, 1, 1)
    deck().typeText(id, 'F!ear', 2)
    expect(only().sizes).toBeUndefined()
  })

  it('keeps a waiting pick when the box look changes', () => {
    typing('Fear', 4)
    deck().applyFormat({ style: 'title' })
    deck().applyFormat({ look: 'frosted' })
    expect(shownTextFormat(deck(), 'style')).toBe('title')
    expect(deck().format).toEqual({ style: 'title', color: 'white', look: 'frosted' })
  })

  it('restyles the whole box once typing has stopped', () => {
    typing('Fear and worry', 0, 4)
    deck().applyFormat({ style: 'heading' })
    deck().stopEditing()
    expect(shownTextFormat(deck(), 'style')).toBeUndefined()
    deck().applyFormat({ style: 'small' })
    expect(only()).toMatchObject({ style: 'small', sizes: undefined })
  })

  it('trims the formats along with trailing blank lines', () => {
    const id = typing('ab', 0, 1)
    deck().applyFormat({ color: 'grey' })
    deck().typeText(id, 'ab\n\n', 4)
    deck().stopEditing()
    expect(only()).toMatchObject({ text: 'ab', colors: 'g0-1' })
  })
})

describe('switching slides', () => {
  it('keeps every slide’s boxes but clears the selection', () => {
    deck().setSlide('1')
    deck().addBox()
    deck().setSlide('2')
    deck().addBox()
    deck().setSlide('1')
    expect(deck().boxes.map((b) => b.slide)).toEqual(['1', '2'])
    expect(deck().selectedId).toBeNull()
  })
})

describe('what the browser keeps', () => {
  it('keeps only its own format for new boxes, since the deck itself lives in the cloud', () => {
    deck().addBox()
    deck().applyFormat({ style: 'heading' })
    const stored = JSON.parse(localStorage.getItem('deck:format')!).state
    expect(stored).toEqual({ format: { style: 'heading', color: 'white', look: 'clear' } })
  })

  it('drops sections and boxes saved by earlier versions, keeping the format', () => {
    const mine = {
      id: 'mine',
      slide: '2',
      text: 'My notes',
      x: 0.1,
      y: 0.1,
      style: 'body',
      color: 'white',
      look: 'clear',
    }
    const format = { style: 'heading', color: 'grey', look: 'clear' }
    const migrated = useDeck.persist.getOptions().migrate!({ boxes: [mine], sections: [], format }, 3)
    expect(migrated).toEqual({ format })
  })
})

describe('presentation sections and backdrop themes', () => {
  it('starts a new deck with one section and a title slide that names it', () => {
    const { sections, boxes } = blankDeck('Plant cells')
    expect(sections).toHaveLength(1)
    expect(sections[0].slides).toHaveLength(1)
    expect(boxes.map((box) => box.text)).toContain('Plant cells')
    expect(boxes.every((box) => box.slide === sections[0].slides[0].id)).toBe(true)
  })

  it('switches the stage backdrop when a section’s color is changed or navigated to', () => {
    deck().setSectionBackdrop('sec-2', 'purple')
    expect(useStage.getState().backdrop).toBe('blue')

    goToSection('sec-2')
    expect(deck().slide).toBe('2-1')
    expect(useStage.getState().backdrop).toBe('purple')

    // Stepping back into Section 1 transitions back to blue.
    stepSlide(-1)
    expect(deck().slide).toBe('1-1')
    expect(useStage.getState().backdrop).toBe('blue')
  })

  it('switches the cursor effect when a section’s is changed or navigated to', () => {
    // Sections saved before the option existed have no cursorEffect, and move the dots away.
    expect(deck().sections[0].cursorEffect).toBeUndefined()
    expect(getAllSlides()[0].cursorEffect).toBe('part')

    deck().setSectionCursorEffect('sec-2', 'ripple')
    expect(useStage.getState().cursorEffect).toBe('part')

    goToSection('sec-2')
    expect(useStage.getState().cursorEffect).toBe('ripple')

    deck().setSectionCursorEffect('sec-2', 'off')
    expect(useStage.getState().cursorEffect).toBe('off')

    stepSlide(-1)
    expect(useStage.getState().cursorEffect).toBe('part')
  })

  it('switches the dot style when a section’s is changed or navigated to', () => {
    expect(deck().sections[0].particles).toBeUndefined()
    expect(getAllSlides()[0].particles).toBe('plain')

    deck().setSectionParticles('sec-2', 'sparkle')
    deck().setSectionBackdrop('sec-2', 'black')
    expect(useStage.getState().particles).toBe('plain')

    goToSection('sec-2')
    expect(useStage.getState().particles).toBe('sparkle')
    expect(useStage.getState().backdrop).toBe('black')

    stepSlide(-1)
    expect(useStage.getState().particles).toBe('plain')
    expect(useStage.getState().backdrop).toBe('blue')
  })

  it('gives one slide its own backdrop, cursor and dots, while the others keep the section’s', () => {
    goToSection('sec-2')
    const first = deck().slide
    const second = deck().addSlide()!.id
    goToSlide(first)

    deck().setSlideLook(first, { backdrop: 'pink', cursorEffect: 'ripple', particles: 'sparkle' })
    expect(useStage.getState()).toMatchObject({ backdrop: 'pink', cursorEffect: 'ripple', particles: 'sparkle' })

    goToSlide(second)
    expect(useStage.getState()).toMatchObject({ backdrop: 'blue', cursorEffect: 'part', particles: 'plain' })
    goToSlide(first)
    expect(useStage.getState().backdrop).toBe('pink')

    // A slide added after it starts with its look.
    const third = deck().addSlide()!
    expect(third).toMatchObject({ backdrop: 'pink', cursorEffect: 'ripple', particles: 'sparkle' })

    // Picking the section's own value again leaves no trace on the slide.
    deck().setSlideLook(first, { backdrop: 'blue' })
    const firstSlide = deck().sections[1].slides.find((sl) => sl.id === first)!
    expect(firstSlide).not.toHaveProperty('backdrop')
    expect(firstSlide.cursorEffect).toBe('ripple')
  })

  it('gives every slide in a section one slide’s look', () => {
    goToSection('sec-2')
    const first = deck().slide
    const second = deck().addSlide()!.id
    deck().setSlideLook(second, { backdrop: 'black', particles: 'sparkle' })
    deck().setSlideLook(first, { cursorEffect: 'off' })

    deck().applySlideLookToSection(second)
    const section = deck().sections[1]
    expect(section).toMatchObject({ backdrop: 'black', particles: 'sparkle' })
    expect(section).not.toHaveProperty('cursorEffect')
    for (const slide of section.slides) {
      expect(slide).not.toHaveProperty('backdrop')
      expect(slide).not.toHaveProperty('cursorEffect')
      expect(slide).not.toHaveProperty('particles')
    }
    expect(useStage.getState()).toMatchObject({ backdrop: 'black', cursorEffect: 'part', particles: 'sparkle' })
  })

  it('moves a section to a new place', () => {
    const ids = deck().sections.map((s) => s.id)
    deck().moveSection(ids[0], 2)
    expect(deck().sections.map((s) => s.id)).toEqual([ids[1], ids[2], ids[0], ...ids.slice(3)])
    deck().moveSection(ids[0], -5)
    expect(deck().sections.map((s) => s.id)).toEqual(ids)
    deck().moveSection(ids[1], 99)
    expect(deck().sections.at(-1)!.id).toBe(ids[1])
    // Slides follow their section, so stepping through the deck takes the new order.
    expect(getAllSlides().at(-1)!.sectionId).toBe(ids[1])
  })

  it('moves the brain to a slide’s side, and keeps it for slides added after it', () => {
    deck().setSlide('1-1')
    deck().setSlideSide('1-1', 'left')
    expect(useStage.getState().side).toBe('left')
    expect(deck().sections[0].slides[0].side).toBe('left')

    stepSlide(1)
    expect(useStage.getState().side).toBe('right')
    stepSlide(-1)
    expect(useStage.getState().side).toBe('left')

    const added = deck().addSlide()
    expect(added?.side).toBe('left')
    expect(useStage.getState().side).toBe('left')

    // The slide's text moves across with it, kept on screen.
    useDeck.setState({
      boxes: [
        { ...SAMPLE_BOX, id: 'a', slide: '2-1', x: 0.1 },
        { ...SAMPLE_BOX, id: 'b', slide: '2-1', x: 0.7 },
        { ...SAMPLE_BOX, id: 'c', slide: '1-1', x: 0.1 },
      ],
    })
    deck().setSlideSide('2-1', 'left', 0.5)
    expect(deck().boxes.map((b) => b.x)).toEqual([0.6, 1, 0.1])

    // Back to the right leaves no trace, so the slide matches one that was never moved.
    deck().setSlideSide('1-1', 'right')
    expect(deck().sections[0].slides[0]).not.toHaveProperty('side')
  })

  it('puts the model in the middle or takes it away, per slide, and new slides keep that', () => {
    deck().setSlide('1-1')
    deck().setSlideSide('1-1', 'center')
    expect(useStage.getState().side).toBe('center')
    expect(deck().sections[0].slides[0].side).toBe('center')
    expect(deck().addSlide()?.side).toBe('center')

    deck().setSlide('1-1')
    deck().setSlideSide('1-1', 'none')
    expect(useStage.getState().side).toBe('none')
    expect(deck().addSlide()?.side).toBe('none')

    stepSlide(1)
    expect(useStage.getState().side).toBe('right')
  })

  it('gives a new section the cursor effect of the one it was added from', () => {
    deck().setSectionCursorEffect('sec-1', 'ripple')
    const added = deck().addSection('Case Study')
    expect(added.cursorEffect).toBe('ripple')
    expect(useStage.getState().cursorEffect).toBe('ripple')
  })

  it('takes the brain back from the viewer when the slide changes', () => {
    useStage.getState().setExplore(true)
    goToSection('sec-2')
    expect(useStage.getState().explore).toBe(false)
  })

  it('adds and removes sections along with their template boxes', () => {
    const added = deck().addSection('Case Study')
    expect(deck().sections).toHaveLength(10)
    expect(added.title).toBe('Case Study')
    expect(deck().slide).toBe(added.slides[0].id)
    expect(deck().boxes.filter((b) => b.slide === added.slides[0].id).length).toBeGreaterThan(0)

    deck().removeSection(added.id)
    expect(deck().sections).toHaveLength(9)
    expect(deck().boxes.filter((b) => b.slide === added.slides[0].id)).toHaveLength(0)
    expect(deck().slide).toBe('9-1')
  })

  it('adds and removes slides within a section, keeping at least 1 slide per section', () => {
    goToSection('sec-2')
    const added = deck().addSlide('sec-2')!
    expect(deck().sections.find((s) => s.id === 'sec-2')!.slides).toHaveLength(3)
    expect(deck().slide).toBe(added.id)

    deck().removeSlide(added.id)
    expect(deck().sections.find((s) => s.id === 'sec-2')!.slides).toHaveLength(2)

    // Section 1 only has 1 slide; removeSlide will not leave a section empty.
    goToSection('sec-1')
    deck().removeSlide('1-1')
    expect(deck().sections.find((s) => s.id === 'sec-1')!.slides).toHaveLength(1)
  })

  it('steps seamlessly across section boundaries', () => {
    goToSlide('1-1')
    stepSlide(1)
    expect(deck().slide).toBe('2-1')
    expect(getAllSlides().length).toBeGreaterThan(20)
  })

  it('opens Input mode only for someone who may edit, once the deck has loaded', async () => {
    const { useSyncStatus } = await import('../sync/syncStatus')
    deck().setInputMode(false)
    deck().setCanEdit(false)
    deck().requestInputMode()
    expect(deck().inputMode).toBe(false)

    deck().setCanEdit(true)
    deck().requestInputMode()
    expect(deck().inputMode).toBe(false)

    useSyncStatus.setState({
      engine: { phase: 'ready', saving: false, conflicts: [], held: 0, problem: null, lastSavedAt: null },
    })
    deck().requestInputMode()
    expect(deck().inputMode).toBe(true)
    useSyncStatus.setState({ engine: null })
  })

  it('leaves Input mode when the person may no longer edit', () => {
    deck().addBox()
    deck().setCanEdit(false)
    expect(deck().canEdit).toBe(false)
    expect(deck().inputMode).toBe(false)
    expect(deck().editingId).toBeNull()
  })
})

describe('changes from the cloud', () => {
  const remoteBox = {
    slide: '1-1',
    text: 'From someone else',
    x: 0.1,
    y: 0.2,
    style: 'body',
    color: 'white',
    look: 'frosted',
  } as const

  it('loads a whole deck, keeping the current slide and showing its backdrop', () => {
    const sections = structuredClone(SECTIONS)
    sections[0].backdrop = 'purple'
    deck().replaceDeck({ sections, boxes: [{ id: 'cloud-1', ...remoteBox }] })
    expect(deck().boxes.map((b) => b.text)).toEqual(['From someone else'])
    expect(deck().slide).toBe('1-1')
    expect(useStage.getState().backdrop).toBe('purple')
  })

  it('adds, changes and removes one box at a time', () => {
    deck().applyRemotePart('box', 'r1', remoteBox)
    expect(only().text).toBe('From someone else')
    deck().applyRemotePart('box', 'r1', { ...remoteBox, text: 'Changed' })
    expect(only().text).toBe('Changed')
    deck().select('r1')
    deck().applyRemotePart('box', 'r1', null)
    expect(deck().boxes).toHaveLength(0)
    expect(deck().selectedId).toBeNull()
  })

  it('moves to the start of the section when someone removes the slide being shown', () => {
    goToSlide('2-2')
    const sec2 = deck().sections.find((s) => s.id === 'sec-2')!
    const { id: _id, ...data } = { ...sec2, slides: sec2.slides.filter((sl) => sl.id !== '2-2') }
    deck().applyRemotePart('section', 'sec-2', data)
    expect(deck().slide).toBe('2-1')
  })

  it('updates the stage when someone changes the backdrop of the section on screen', () => {
    goToSection('sec-2')
    const { id: _id, ...data } = { ...deck().sections.find((s) => s.id === 'sec-2')!, backdrop: 'purple' as const }
    deck().applyRemotePart('section', 'sec-2', data)
    expect(useStage.getState().backdrop).toBe('purple')
  })

  it('puts sections in the cloud’s order, keeping ones it does not list at the end', () => {
    const ids = deck().sections.map((s) => s.id)
    deck().orderSections([ids[2], ids[0]])
    expect(deck().sections.map((s) => s.id)).toEqual([
      ids[2],
      ids[0],
      ...ids.filter((id) => id !== ids[0] && id !== ids[2]),
    ])
  })
})

describe('opening and closing decks', () => {
  it('starts with no deck open', () => {
    const initial = useDeck.getInitialState()
    expect(initial.sections).toEqual([])
    expect(initial.boxes).toEqual([])
    expect(initial.slide).toBe('')
    expect(initial.canEdit).toBe(false)
  })

  it('empties the deck and puts the stage back to the whole model when a deck closes', () => {
    deck().addBox()
    goToSlide('2-1')
    deck().setSectionBackdrop('sec-2', 'black')
    useStage.getState().setFocus({ parts: ['amygdala'], paths: [] })
    deck().resetDeck()
    expect(deck()).toMatchObject({ sections: [], boxes: [], slide: '', inputMode: false, canEdit: false })
    expect(useStage.getState()).toMatchObject({ focus: { parts: [], paths: [] }, backdrop: 'blue', side: 'right' })
  })

  it('loads a deck into an empty store, starting on its first slide', () => {
    deck().resetDeck()
    deck().replaceDeck(blankDeck('Engines'))
    expect(deck().slide).toBe('slide-1')
    expect(deck().boxes).toHaveLength(2)
  })
})
