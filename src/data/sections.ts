import { IDLE_FOCUS, type Focus } from '../brain/regions'
import type { TextBox } from '../deck/deckStore'

export type BackdropTheme = 'blue' | 'purple' | 'pink' | 'black' | 'festive'

/** Every backdrop, for checking what comes back from storage. */
export const BACKDROP_THEMES: readonly BackdropTheme[] = ['blue', 'purple', 'pink', 'black', 'festive']

/**
 * What the background does around the cursor: the dots move out of its way ('part'), or rings
 * ripple out through the background colour and carry the dots with them ('ripple').
 */
export type CursorEffect = 'part' | 'ripple' | 'off'

/** For sections saved before the option existed. */
export const DEFAULT_CURSOR_EFFECT: CursorEffect = 'part'

/** How the drifting dots look: soft plain specks, or glitter that catches the light and flashes. */
export type ParticleStyle = 'plain' | 'sparkle'

/** For sections saved before the option existed. */
export const DEFAULT_PARTICLE_STYLE: ParticleStyle = 'plain'

/**
 * Where the model sits on a slide: on the left or the right, leaving the other side for text; in the
 * middle; or not shown at all.
 */
export type BrainSide = 'left' | 'right' | 'center' | 'none'

/** Every place the model can be, in the order the toolbar offers them. */
export const BRAIN_SIDES: readonly BrainSide[] = ['left', 'center', 'right', 'none']

/** For slides saved before the option existed: the brain on the right, text on the left. */
export const DEFAULT_BRAIN_SIDE: BrainSide = 'right'

/** How a slide's background looks and behaves. */
export interface SlideLook {
  backdrop: BackdropTheme
  cursorEffect: CursorEffect
  particles: ParticleStyle
}

export interface SlideSpec {
  id: string
  title: string
  focus: Focus
  /** Left out, it is DEFAULT_BRAIN_SIDE. */
  side?: BrainSide
  /** This slide's own background colour. Left out, it is the section's. */
  backdrop?: BackdropTheme
  /** This slide's own cursor effect. Left out, it is the section's. */
  cursorEffect?: CursorEffect
  /** This slide's own dot style. Left out, it is the section's. */
  particles?: ParticleStyle
}

export interface Section {
  id: string
  title: string
  /** The background for slides that do not pick their own. */
  backdrop: BackdropTheme
  /** Left out, it is DEFAULT_CURSOR_EFFECT. */
  cursorEffect?: CursorEffect
  /** Left out, it is DEFAULT_PARTICLE_STYLE. */
  particles?: ParticleStyle
  slides: SlideSpec[]
}

/** The look a section gives slides that do not pick their own. */
export function sectionLook(section: Pick<Section, 'backdrop' | 'cursorEffect' | 'particles'>): SlideLook {
  return {
    backdrop: section.backdrop,
    cursorEffect: section.cursorEffect ?? DEFAULT_CURSOR_EFFECT,
    particles: section.particles ?? DEFAULT_PARTICLE_STYLE,
  }
}

/** What a slide shows: its own choices, and the section's for the rest. */
export function slideLook(
  section: Pick<Section, 'backdrop' | 'cursorEffect' | 'particles'>,
  slide?: SlideSpec,
): SlideLook {
  const base = sectionLook(section)
  return {
    backdrop: slide?.backdrop ?? base.backdrop,
    cursorEffect: slide?.cursorEffect ?? base.cursorEffect,
    particles: slide?.particles ?? base.particles,
  }
}

type SeedBox = Omit<TextBox, 'id' | 'slide'>

/** Left edge of the text column, clear of the brain. */
const LEFT = 0.05
/** Width of the text column, in stage units. */
const COLUMN = 39
/** Where the source line sits. */
const FOOT = 0.915

const title = (text: string): SeedBox => ({
  style: 'title',
  color: 'white',
  look: 'clear',
  text,
  x: LEFT,
  y: 0.05,
  width: COLUMN + 5,
})

const heading = (text: string, y: number): SeedBox => ({
  style: 'heading',
  color: 'white',
  look: 'clear',
  text,
  x: LEFT,
  y,
  width: COLUMN + 5,
})

const card = (text: string, y: number, x = LEFT + 0.008, width = COLUMN): SeedBox => ({
  style: 'body',
  color: 'white',
  look: 'frosted',
  text,
  x,
  y,
  width,
})

const source = (text: string, y = FOOT): SeedBox => ({
  style: 'small',
  color: 'grey',
  look: 'clear',
  text,
  x: LEFT,
  y,
  width: COLUMN + 5,
})

/** Starter template boxes for a newly added slide or section. */
export function makeTemplateSlideBoxes(slideTitle: string, subtitle = 'Section heading'): SeedBox[] {
  return [
    title(slideTitle),
    heading(subtitle, 0.18),
    card(
      'Key Point 1\n' +
        '• Double-click to type your own points\n' +
        '• Drag handles to resize, or add more text boxes from the toolbar',
      0.27,
    ),
    card('Key Point 2\n' + '• Add supporting details or examples\n' + '• Delete or rearrange boxes as needed', 0.54),
    source('Source: add your references here'),
  ]
}

/**
 * A new deck: one section with one title slide. Ids only need to be unique within a deck, since
 * every deck keeps its parts in its own collections.
 */
export function blankDeck(deckTitle: string): { sections: Section[]; boxes: TextBox[] } {
  const slideId = 'slide-1'
  return {
    sections: [
      {
        id: 'sec-1',
        title: 'Introduction',
        backdrop: 'blue',
        slides: [{ id: slideId, title: deckTitle, focus: IDLE_FOCUS }],
      },
    ],
    boxes: [
      { ...title(deckTitle), id: 'box-1', slide: slideId },
      { ...heading('Subtitle', 0.18), id: 'box-2', slide: slideId },
    ],
  }
}
