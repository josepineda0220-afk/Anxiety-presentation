import { describe, expect, it } from 'vitest'
import { Box3, Vector3 } from 'three'
import { planFocus } from '../brain/focus'
import { REGIONS } from '../brain/regions'
import { modelRecordFromDoc, modelRecordToDoc, type ModelRecord } from '../sync/schema'
import { PART_PALETTE, brainCatalog, prettyPartName, uploadedCatalog } from './catalog'

const rover: ModelRecord = {
  id: 'm1',
  kind: 'uploaded',
  name: 'rover.glb',
  format: 'glb',
  byteLength: 1000,
  chunkCount: 1,
  parts: [
    { id: 'n0', node: 'Rover_Body', label: '', color: '' },
    { id: 'n3', node: 'Wheel_FL.001', label: 'Front wheel', color: '#123456' },
    { id: 'n6', node: 'Mesh.003', label: '', color: 'red' },
  ],
  onboarded: false,
}

describe('part names', () => {
  it('turns the names in a file into readable first guesses', () => {
    expect(prettyPartName('Wheel_FL.001', 0)).toBe('Wheel FL')
    expect(prettyPartName('leftLung', 0)).toBe('Left Lung')
    expect(prettyPartName('solar-panel', 0)).toBe('Solar panel')
  })

  it('numbers parts whose names say nothing', () => {
    expect(prettyPartName('', 2)).toBe('Part 3')
    expect(prettyPartName('Mesh.003', 0)).toBe('Part 1')
    expect(prettyPartName('Object_12', 4)).toBe('Part 5')
  })
})

describe('model catalogs', () => {
  it('describes an imported model by its parts, with names and colours people gave them', () => {
    const catalog = uploadedCatalog(rover)
    expect(catalog.parts.map((p) => p.label)).toEqual(['Rover Body', 'Front wheel', 'Part 3'])
    expect(catalog.parts.map((p) => p.color)).toEqual([PART_PALETTE[0], '#123456', PART_PALETTE[2]])
    expect(catalog.part('n3')?.nodes).toEqual(['n3'])
    expect(catalog.paths).toEqual([])
  })

  it('gives the brain’s parts the names and colours a deck chose, and its own for the rest', () => {
    const catalog = brainCatalog({
      ...rover,
      kind: 'builtin',
      parts: [{ id: 'amygdala', node: 'amygdala', label: 'Alarm', color: '#00ff00' }],
    })
    expect(catalog.part('amygdala')).toMatchObject({ label: 'Alarm', color: '#00ff00' })
    expect(catalog.part('insula')?.label).toBe(REGIONS.insula.label)
    expect(catalog.paths.length).toBeGreaterThan(0)
  })

  it('frames the lit parts, and the whole model when a slide lights nothing it knows', () => {
    const catalog = uploadedCatalog(rover)
    const bounds = new Map([
      ['n0', new Box3(new Vector3(-2, -1, -1), new Vector3(2, 1, 1))],
      ['n3', new Box3(new Vector3(1, -1.5, 0.8), new Vector3(1.6, -0.9, 1.4))],
    ])
    const whole = new Box3(new Vector3(-2, -1.5, -1), new Vector3(2, 1, 1.4))
    const lit = planFocus({ parts: ['n3'], paths: [] }, catalog, bounds, 26, whole)
    expect(lit.idle).toBe(false)
    expect([...lit.targets]).toEqual([['n3', '#123456']])
    expect(lit.center.x).toBeCloseTo(1.3)
    // A brain slide shown on this model lights nothing, so the whole model shows.
    const brainSlide = planFocus({ parts: ['amygdala'], paths: ['cstc'] }, catalog, bounds, 26, whole)
    expect(brainSlide.idle).toBe(true)
  })
})

describe('model records', () => {
  it('round-trip through the stored shape, dropping colours that are not colours', () => {
    const { id: _id, ...record } = rover
    const back = modelRecordFromDoc('m1', modelRecordToDoc(record))
    expect(back).toEqual({ ...rover, parts: rover.parts.map((p) => (p.color === 'red' ? { ...p, color: '' } : p)) })
  })

  it('reads nothing from a removed record or one of another kind', () => {
    const { id: _id, ...record } = rover
    expect(modelRecordFromDoc('m1', { ...modelRecordToDoc(record), deleted: true })).toBeNull()
    expect(modelRecordFromDoc('m1', { ...modelRecordToDoc(record), kind: 'other' })).toBeNull()
  })
})
