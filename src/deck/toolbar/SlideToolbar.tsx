import { flushSync } from 'react-dom'
import { motion } from 'motion/react'
import {
  DEFAULT_BRAIN_SIDE,
  slideLook,
  type BackdropTheme,
  type BrainSide,
  type CursorEffect,
  type ParticleStyle,
} from '../../data/sections'
import { sameData } from '../../sync/schema'
import { useDeck } from '../deckStore'
import { goToSlide } from '../slides'
import { noteToolbarPress } from '../TextBox'
import { mirrorShift } from '../TextLayer'
import { Icon, rowMotion, useActiveSlide, type Option } from './parts'

const BRAIN_SIDES: Option<BrainSide>[] = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
]

const BACKDROPS: Option<BackdropTheme>[] = [
  { value: 'blue', label: 'Blue' },
  { value: 'purple', label: 'Lavender' },
  { value: 'pink', label: 'Pink' },
  { value: 'black', label: 'Black' },
  { value: 'festive', label: 'Red & Green' },
]

const CURSOR_EFFECTS: (Option<CursorEffect> & { hint: string })[] = [
  { value: 'part', label: 'Move away', hint: 'dots move out of the cursor’s way' },
  { value: 'ripple', label: 'Ripple', hint: 'ripples spread through the background from the cursor' },
  { value: 'off', label: 'Off', hint: 'the background ignores the cursor' },
]

const PARTICLES: (Option<ParticleStyle> & { hint: string })[] = [
  { value: 'plain', label: 'Plain', hint: 'the dots are soft plain specks' },
  { value: 'sparkle', label: 'Sparkle', hint: 'the dots glitter and catch the light' },
]

/** The middle row: the section's slides, and this slide's brain side, backdrop, cursor and dots. */
export function SlideToolbar() {
  const { slide, sections, activeSection, currentSlide } = useActiveSlide()
  const deck = useDeck.getState()

  const look = activeSection && slideLook(activeSection, currentSlide)
  // "All slides" has nothing to do when every slide already looks like this one.
  const lookMatchesSection =
    !activeSection || activeSection.slides.every((sl) => sameData(slideLook(activeSection, sl), look))

  // The text moves across to the other side with the brain.
  const setSide = (slideId: string, side: BrainSide) => {
    const current = sections.flatMap((sec) => sec.slides).find((sl) => sl.id === slideId)
    if ((current?.side ?? DEFAULT_BRAIN_SIDE) === side) return
    deck.setSlideSide(slideId, side, mirrorShift(slideId))
  }

  // A new slide keeps the brain's side, so its starter text, laid out for the left, moves across too.
  const addSlide = (sectionId: string) => {
    let added: ReturnType<typeof deck.addSlide> = null
    flushSync(() => {
      added = deck.addSlide(sectionId)
    })
    const slideAdded = added as ReturnType<typeof deck.addSlide>
    if (slideAdded?.side === 'left') deck.setSlideSide(slideAdded.id, 'left', mirrorShift(slideAdded.id))
  }

  return (
    <motion.div
      className="toolbar slide-toolbar"
      role="toolbar"
      aria-label="This slide"
      data-keeps-typing
      {...rowMotion(0.21)}
      onPointerDownCapture={noteToolbarPress}
      onMouseDown={(event) => event.preventDefault()}
    >
      {activeSection && (
        <div className="tool-group" aria-label="Slide">
          <span className="tool-label">Slide</span>
          {activeSection.slides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              className="tool-slide"
              aria-pressed={s.id === slide}
              title={s.title}
              onClick={() => goToSlide(s.id)}
            >
              {idx + 1}
            </button>
          ))}
          <button
            type="button"
            className="tool-icon"
            title="Add slide to this section"
            aria-label="Add slide to this section"
            onClick={() => addSlide(activeSection.id)}
          >
            <Icon d="M8 3.5v9 M3.5 8h9" />
          </button>
          <button
            type="button"
            className="tool-icon"
            disabled={activeSection.slides.length <= 1}
            title="Remove current slide from this section"
            aria-label="Remove current slide from this section"
            onClick={() => deck.removeSlide(slide)}
          >
            <Icon d="M3.5 8h9" />
          </button>
        </div>
      )}

      {activeSection && currentSlide && look && (
        <>
          <span className="tool-sep" />
          <div className="tool-group" role="radiogroup" aria-label="Brain side on this slide">
            <span className="tool-label">Brain</span>
            {BRAIN_SIDES.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={(currentSlide.side ?? DEFAULT_BRAIN_SIDE) === option.value}
                title={`Put the brain on the ${option.label.toLowerCase()} of this slide; the text moves to the other side`}
                onClick={() => setSide(currentSlide.id, option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <span className="tool-sep" />
          <div className="tool-group" role="radiogroup" aria-label="Background on this slide">
            <span className="tool-label">Backdrop</span>
            {BACKDROPS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={look.backdrop === option.value}
                className="tool-swatch"
                aria-label={option.label}
                title={`${option.label} background on this slide`}
                onClick={() => deck.setSlideLook(currentSlide.id, { backdrop: option.value })}
              >
                <span className="swatch backdrop-swatch" data-backdrop={option.value} />
              </button>
            ))}
          </div>

          <span className="tool-sep" />
          <div className="tool-group" role="radiogroup" aria-label="Cursor effect on this slide">
            <span className="tool-label">Cursor</span>
            {CURSOR_EFFECTS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={look.cursorEffect === option.value}
                title={`On this slide, ${option.hint}`}
                onClick={() => deck.setSlideLook(currentSlide.id, { cursorEffect: option.value })}
              >
                {option.label}
              </button>
            ))}
          </div>

          <span className="tool-sep" />
          <div className="tool-group" role="radiogroup" aria-label="Dots on this slide">
            <span className="tool-label">Dots</span>
            {PARTICLES.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={look.particles === option.value}
                title={`On this slide, ${option.hint}`}
                onClick={() => deck.setSlideLook(currentSlide.id, { particles: option.value })}
              >
                {option.label}
              </button>
            ))}
          </div>

          <span className="tool-sep" />
          <button
            type="button"
            className="tool-action"
            disabled={lookMatchesSection}
            title={
              lookMatchesSection
                ? 'Every slide in this section already looks like this one'
                : `Give every slide in "${activeSection.title}" this slide's backdrop, cursor and dots`
            }
            onClick={() => deck.applySlideLookToSection(currentSlide.id)}
          >
            <Icon d="M2.5 4.5h7v7h-7z M6.5 2.5h7v7" />
            All slides
          </button>
        </>
      )}
    </motion.div>
  )
}
