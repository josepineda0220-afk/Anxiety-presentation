import { flushSync } from 'react-dom'
import { motion } from 'motion/react'
import {
  BRAIN_SIDES,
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
import { textShiftFor } from '../TextLayer'
import { useModel } from '../../model/modelStore'
import { Icon, rowMotion, useActiveSlide, type Option } from './parts'
import { ToolMenu } from './ToolMenu'

const SIDE_LABELS: Record<BrainSide, string> = { left: 'Left', center: 'Center', right: 'Right', none: 'None' }

/** What each place does, said of the model by name: "brain" or "model". */
const sideHint = (side: BrainSide, name: string) =>
  side === 'none'
    ? `No ${name} on this slide; the slide is all yours`
    : side === 'center'
      ? `The ${name} in the middle of the slide; the text stays where it is`
      : `The ${name} on the ${side}; the text moves to the other side`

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

/** Opens the deck's 3D model settings: which model, what its parts are called, and what each slide lights. */
function ModelButton() {
  const status = useModel((s) => s.status)
  const onboarded = useModel((s) => s.record?.kind !== 'uploaded' || s.record.onboarded)
  return (
    <button
      type="button"
      className="tool-action"
      title="3D model settings: import a model, name its parts, and choose what glows on each slide"
      aria-haspopup="dialog"
      onClick={() => useModel.getState().setPanel(onboarded ? 'settings' : 'onboarding')}
    >
      <Icon d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z M2.6 4.9L8 8l5.4-3.1 M8 8v6.2" />
      3D model
      {(status === 'error' || !onboarded) && <span className="tool-dot" aria-label="needs attention" />}
    </button>
  )
}

/** The middle row: the section's slides, the 3D model, and this slide's model side, backdrop, cursor and dots. */
export function SlideToolbar() {
  const { slide, sections, activeSection, currentSlide } = useActiveSlide()
  const deck = useDeck.getState()
  const modelName = useModel((s) => (s.model.startsWith('uploaded:') ? 'model' : 'brain'))

  const look = activeSection && slideLook(activeSection, currentSlide)
  // "All slides" has nothing to do when every slide already looks like this one.
  const lookMatchesSection =
    !activeSection || activeSection.slides.every((sl) => sameData(slideLook(activeSection, sl), look))

  // Text in the way moves across to the other side, away from the brain.
  const setSide = (slideId: string, side: BrainSide) => {
    const current = sections.flatMap((sec) => sec.slides).find((sl) => sl.id === slideId)
    if ((current?.side ?? DEFAULT_BRAIN_SIDE) === side) return
    deck.setSlideSide(slideId, side, textShiftFor(slideId, side))
  }

  // A new slide keeps the brain's place, so its starter text, laid out for the left, moves across if
  // the brain is there.
  const addSlide = (sectionId: string) => {
    let added: ReturnType<typeof deck.addSlide> = null
    flushSync(() => {
      added = deck.addSlide(sectionId)
    })
    const slideAdded = added as ReturnType<typeof deck.addSlide>
    if (slideAdded?.side === 'left') deck.setSlideSide(slideAdded.id, 'left', textShiftFor(slideAdded.id, 'left'))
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
          <ModelButton />
          <ToolMenu
            label="Position"
            description={`Where the ${modelName} sits on this slide, or none`}
            value={currentSlide.side ?? DEFAULT_BRAIN_SIDE}
            options={BRAIN_SIDES.map((side) => ({
              value: side,
              label: SIDE_LABELS[side],
              hint: sideHint(side, modelName),
            }))}
            onChange={(side) => setSide(currentSlide.id, side)}
          />

          <span className="tool-sep" />
          <ToolMenu
            label="Backdrop"
            description="Background on this slide"
            value={look.backdrop}
            options={BACKDROPS}
            onChange={(backdrop) => deck.setSlideLook(currentSlide.id, { backdrop })}
            renderValue={(option) => (
              <span className="swatch backdrop-swatch" data-backdrop={option?.value} aria-hidden="true" />
            )}
            renderOption={(option) => (
              <>
                <span className="swatch backdrop-swatch" data-backdrop={option.value} aria-hidden="true" />
                {option.label}
              </>
            )}
          />
          <ToolMenu
            label="Cursor"
            description="Cursor effect on this slide"
            value={look.cursorEffect}
            options={CURSOR_EFFECTS.map((option) => ({ ...option, hint: `On this slide, ${option.hint}` }))}
            onChange={(cursorEffect) => deck.setSlideLook(currentSlide.id, { cursorEffect })}
          />
          <ToolMenu
            label="Dots"
            description="Dots on this slide"
            value={look.particles}
            options={PARTICLES.map((option) => ({ ...option, hint: `On this slide, ${option.hint}` }))}
            onChange={(particles) => deck.setSlideLook(currentSlide.id, { particles })}
          />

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
