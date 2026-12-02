/** A small deck for tests, using every kind of slide and box option the app saves. */
import type { Section } from '../data/sections'
import type { TextBox } from '../deck/deckStore'

export const SAMPLE_SECTIONS: Section[] = [
  {
    id: 'sec-1',
    title: 'Outline',
    backdrop: 'blue',
    slides: [{ id: '1-1', title: 'Outline', focus: { parts: [], paths: [] } }],
  },
  {
    id: 'sec-2',
    title: 'Structures',
    backdrop: 'purple',
    cursorEffect: 'ripple',
    slides: [
      { id: '2-1', title: 'Two parts', focus: { parts: ['amygdala', 'insula'], paths: [] } },
      {
        id: '2-2',
        title: 'A loop',
        focus: { parts: [], paths: ['cstc'], pose: { yaw: -0.95, pitch: 0.32 } },
        side: 'left',
      },
    ],
  },
  {
    id: 'sec-3',
    title: 'Season',
    backdrop: 'festive',
    particles: 'sparkle',
    slides: [{ id: '3-1', title: 'Snow', focus: { parts: ['Wheel_FL'], paths: [] }, backdrop: 'pink' }],
  },
]

export const SAMPLE_BOXES: TextBox[] = [
  {
    id: 'b1',
    slide: '1-1',
    text: 'Outline',
    style: 'title',
    color: 'white',
    look: 'clear',
    x: 0.05,
    y: 0.05,
    width: 44,
  },
  {
    id: 'b2',
    slide: '1-1',
    text: 'First point\nSecond point',
    style: 'body',
    color: 'white',
    look: 'frosted',
    x: 0.058,
    y: 0.27,
    width: 39,
    sizes: 'h0-11',
    colors: 'g12-18',
  },
  { id: 'b3', slide: '2-1', text: 'Parts', style: 'heading', color: 'grey', look: 'clear', x: 0.05, y: 0.18 },
  { id: 'b4', slide: '2-2', text: 'A loop', style: 'small', color: 'black', look: 'clear', x: 0.6, y: 0.9, height: 12 },
  { id: 'b5', slide: '3-1', text: '🎄 Snow', style: 'title', color: 'white', look: 'frosted', x: 0.1, y: 0.1 },
]
