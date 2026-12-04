import { describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { SAMPLE_BOXES, SAMPLE_SECTIONS } from '../test/fixtures'
import { DeckFileError, MAX_FILE_BYTES, decodeDeckFile, deckFileName, encodeDeckFile } from './deckFile'
import { DEFAULT_MODEL, LIMITS, deckToSnapshot, type ModelRecord } from './schema'

const sampleDeck = () => deckToSnapshot(SAMPLE_SECTIONS, SAMPLE_BOXES)
const json = (value: unknown) => strToU8(JSON.stringify(value))

/** A backup as the single-deck app wrote it before My decks: plain JSON, brain regions and circuits. */
const legacyBackup = () => ({
  format: 'deck-backup',
  formatVersion: 1,
  source: 'old-project/old-deck',
  schemaVersion: 2,
  exportedAt: '2026-12-01T21:52:45.269Z',
  title: 'Old talk',
  counts: { sections: 1, slides: 2, boxes: 2 },
  deck: {
    sectionOrder: ['sec-1'],
    sections: {
      'sec-1': {
        title: 'Outline of Presentation',
        backdrop: 'blue',
        slides: [
          { id: '1-1', title: 'Outline', focus: { regions: ['amygdala', 'hippocampus'], circuits: [] } },
          { id: '1-2', title: 'Loop', focus: { regions: [], circuits: ['cstc'] }, side: 'left' },
        ],
      },
    },
    boxes: {
      a: { slide: '1-1', text: 'Title', x: 0.05, y: 0.05, style: 'title', color: 'white', look: 'clear', width: 44 },
      b: { slide: '1-2', text: 'Body', x: 0.05, y: 0.3, style: 'body', color: 'white', look: 'frosted' },
    },
  },
})

const expectRefused = (bytes: Uint8Array, message: RegExp) => {
  expect(() => decodeDeckFile(bytes)).toThrow(DeckFileError)
  expect(() => decodeDeckFile(bytes)).toThrow(message)
}

describe('images in deck files', () => {
  const withImages = () => {
    const boxes = [
      ...SAMPLE_BOXES,
      { ...SAMPLE_BOXES[0], id: 'pic-1', text: '', image: 'img-1', width: 30, height: 20 },
      { ...SAMPLE_BOXES[0], id: 'pic-2', text: '', image: 'img-gone', width: 30, height: 20 },
    ]
    return deckToSnapshot(SAMPLE_SECTIONS, boxes)
  }
  const image = { id: 'img-1', type: 'image/webp' as const, width: 1600, height: 900, bytes: new Uint8Array([1, 2, 3]) }

  it('round-trips the images a deck shows', () => {
    const deck = withImages()
    const bytes = encodeDeckFile({ title: 'Pictures', model: DEFAULT_MODEL, deck, images: [image] }, 'Decks')
    expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['deck.json', 'images.json', 'images/img-1'])
    const read = decodeDeckFile(bytes)
    expect(read.images).toEqual([image])
    // A box whose image the file lacks stays, and shows as missing.
    expect(read.deck.boxes['pic-2']).toMatchObject({ image: 'img-gone' })
  })

  it('leaves out images that no box shows, or whose kind or size is wrong', () => {
    const deck = withImages()
    const files = unzipSync(encodeDeckFile({ title: 'Pictures', model: DEFAULT_MODEL, deck, images: [image] }, 'Decks'))
    const info = { 'img-1': { type: 'text/html', width: 10, height: 10 }, stray: image }
    const bytes = zipSync({ ...files, 'images.json': json(info), 'images/stray': new Uint8Array([9]) })
    expect(decodeDeckFile(bytes).images).toBeUndefined()
  })
})

describe('deck files', () => {
  it('round-trips a deck through a .deck file', () => {
    const deck = sampleDeck()
    const bytes = encodeDeckFile({ title: 'Cells', model: DEFAULT_MODEL, deck }, 'Decks')
    expect(decodeDeckFile(bytes)).toEqual({ title: 'Cells', model: DEFAULT_MODEL, deck })
  })

  it('is a zip holding deck.json, which says what made it and when', () => {
    const bytes = encodeDeckFile(
      { title: 'Cells', model: DEFAULT_MODEL, deck: sampleDeck() },
      'Decks',
      new Date('2026-12-01T00:00:00Z'),
    )
    const files = unzipSync(bytes)
    expect(Object.keys(files)).toEqual(['deck.json'])
    expect(JSON.parse(new TextDecoder().decode(files['deck.json']))).toMatchObject({
      format: 'deck',
      formatVersion: 1,
      app: 'Decks',
      title: 'Cells',
      exportedAt: '2026-12-01T00:00:00.000Z',
      schemaVersion: 3,
    })
  })

  it('imports a backup from the single-deck app, turning brain regions and circuits into parts and paths', () => {
    const { title, deck } = decodeDeckFile(json(legacyBackup()))
    expect(title).toBe('Old talk')
    expect(deck.sectionOrder).toEqual(['sec-1'])
    expect(deck.sections['sec-1'].slides.map((slide) => slide.focus)).toEqual([
      { parts: ['amygdala', 'hippocampus'], paths: [] },
      { parts: [], paths: ['cstc'] },
    ])
    expect(deck.sections['sec-1'].slides[1].side).toBe('left')
    expect(Object.keys(deck.boxes)).toEqual(['a', 'b'])
  })

  it('accepts a deck.json zipped by hand, or saved without its zip', () => {
    const file = { format: 'deck', formatVersion: 1, title: 'Plain', deck: sampleDeck() }
    expect(decodeDeckFile(json(file)).deck).toEqual(sampleDeck())
    expect(decodeDeckFile(zipSync({ 'deck.json': json(file), 'notes.txt': strToU8('hi') })).deck).toEqual(sampleDeck())
  })

  it('tidies what it reads: boxes on missing slides, empty boxes and out-of-range positions', () => {
    const file = legacyBackup()
    Object.assign(file.deck.boxes, {
      stray: { slide: 'nowhere', text: 'Lost', x: 0, y: 0, style: 'body', color: 'white', look: 'clear' },
      blank: { slide: '1-1', text: '   ', x: 0, y: 0, style: 'body', color: 'white', look: 'clear' },
      far: { slide: '1-1', text: 'Far', x: 4, y: -1, style: 'body', color: 'white', look: 'clear', width: 900 },
    })
    const { deck } = decodeDeckFile(json(file))
    expect(Object.keys(deck.boxes).sort()).toEqual(['a', 'b', 'far'])
    expect(deck.boxes.far).toMatchObject({ x: 1, y: 0, width: LIMITS.boxSize })
  })

  it('gives a deck with no title one, and keeps unknown models out', () => {
    const file = { format: 'deck', formatVersion: 1, title: '  ', model: 'javascript:alert(1)', deck: sampleDeck() }
    expect(decodeDeckFile(json(file))).toMatchObject({ title: 'Imported deck', model: DEFAULT_MODEL })
  })

  it('refuses files that are not decks, with a reason a person can act on', () => {
    expectRefused(strToU8('hello'), /not a deck/)
    expectRefused(json({ format: 'pptx' }), /not a deck/)
    expectRefused(json([1, 2]), /not a deck/)
    expectRefused(zipSync({ 'slides.xml': strToU8('<x/>') }), /no deck.json/)
    expectRefused(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), /damaged/)
    expectRefused(json({ format: 'deck', formatVersion: 1, deck: { nope: true } }), /damaged/)
  })

  it('refuses a file from a newer version of the app', () => {
    expectRefused(json({ format: 'deck', formatVersion: 2, deck: sampleDeck() }), /newer version/)
  })

  it('refuses decks the cloud would refuse, saying why', () => {
    const empty = { format: 'deck', formatVersion: 1, deck: { sectionOrder: [], sections: {}, boxes: {} } }
    expectRefused(json(empty), /no sections/)
    const long = legacyBackup()
    long.deck.boxes.a.text = 'x'.repeat(LIMITS.textLength + 1)
    expectRefused(json(long), /5,000 characters/)
  })

  it('refuses a file too big to be a deck before reading it', () => {
    expectRefused(new Uint8Array(MAX_FILE_BYTES + 1), /too big/)
  })
})

describe('deck files with a model', () => {
  const record: ModelRecord = {
    id: 'm1',
    kind: 'uploaded',
    name: 'rover.glb',
    format: 'glb',
    byteLength: 6,
    chunkCount: 1,
    parts: [
      { id: 'n0', node: 'Body', label: 'Chassis', color: '#22dcc0' },
      { id: 'n3', node: 'Wheel_FL', label: '', color: '' },
    ],
    onboarded: true,
  }
  const modelBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0])

  it('carries an imported model, its parts and their names', () => {
    const deck = sampleDeck()
    const bytes = encodeDeckFile(
      { title: 'Rover', model: 'uploaded:m1', deck, modelRecord: record, modelBytes },
      'Decks',
    )
    expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['deck.json', 'model.bin', 'model.json'])
    const read = decodeDeckFile(bytes)
    expect(read.model).toBe('uploaded:m1')
    expect(read.modelRecord).toEqual(record)
    expect([...read.modelBytes!]).toEqual([...modelBytes])
  })

  it('opens with the brain when the model file is missing or cut short', () => {
    const deck = sampleDeck()
    const noFile = encodeDeckFile({ title: 'Rover', model: 'uploaded:m1', deck, modelRecord: record }, 'Decks')
    expect(decodeDeckFile(noFile)).toEqual({ title: 'Rover', model: DEFAULT_MODEL, deck })
    const short = encodeDeckFile(
      { title: 'Rover', model: 'uploaded:m1', deck, modelRecord: record, modelBytes: modelBytes.slice(0, 3) },
      'Decks',
    )
    expect(decodeDeckFile(short).model).toBe(DEFAULT_MODEL)
  })

  it('keeps the names given to the brain’s parts', () => {
    const brain: ModelRecord = {
      ...record,
      id: 'brain',
      kind: 'builtin',
      name: 'Brain',
      format: '',
      byteLength: 0,
      chunkCount: 0,
      parts: [{ id: 'amygdala', node: 'amygdala', label: 'Alarm', color: '' }],
    }
    const bytes = encodeDeckFile(
      { title: 'Talk', model: DEFAULT_MODEL, deck: sampleDeck(), modelRecord: brain },
      'Decks',
    )
    expect(decodeDeckFile(bytes).modelRecord).toEqual(brain)
  })
})

describe('deck file names', () => {
  it('uses the title, without characters file systems refuse', () => {
    expect(deckFileName('Anxiety: GAD / Panic?')).toBe('Anxiety GAD Panic.deck')
    expect(deckFileName('   ')).toBe('Deck.deck')
    expect(deckFileName('x'.repeat(200))).toBe(`${'x'.repeat(80)}.deck`)
  })
})
