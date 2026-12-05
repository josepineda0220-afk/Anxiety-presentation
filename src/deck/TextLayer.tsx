import { useContext, useEffect, useState } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import { useShallow } from 'zustand/react/shallow'
import { useStage } from '../stage/focusStore'
import { useDeck } from './deckStore'
import { addPictures, hasPictures } from './images'
import { finishEditing, TextBoxView } from './TextBox'
import { parseVideoLink } from './videoLink'
import { DEFAULT_BRAIN_SIDE, type BrainSide } from '../data/sections'
import { BrainSideContext } from './textSide'
import { layoutViewport } from '../viewport'
import './deck.css'

/**
 * The brain's side, a couple of frames late, so a slide coming in is first drawn where its text
 * waits before following the brain in.
 */
function useShownSide() {
  const side = useStage((s) => s.side)
  const [shown, setShown] = useState(side)
  useEffect(() => {
    if (shown === side) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setShown(side))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [side, shown])
  return shown
}

/**
 * In input mode, a picture pasted anywhere goes on the current slide, and so does a YouTube or Vimeo
 * link pasted anywhere but into text.
 */
function usePastePictures(inputMode: boolean) {
  useEffect(() => {
    if (!inputMode) return
    const onPaste = (event: ClipboardEvent) => {
      // Into a form field, a paste is that field's.
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      const files = Array.from(event.clipboardData?.files ?? [])
      if (!hasPictures(files)) {
        // A link pasted while typing is text.
        const video = target?.isContentEditable ? null : parseVideoLink(event.clipboardData?.getData('text') ?? '')
        if (!video) return
        event.preventDefault()
        useDeck.getState().addVideo(video)
        return
      }
      // Into a text box, text that also came with a picture of itself (as a word processor copies
      // it) is pasted as text.
      if (target?.isContentEditable && event.clipboardData?.types.includes('text/plain')) return
      event.preventDefault()
      void addPictures(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [inputMode])
}

/** The text boxes, images and videos over the stage. Each slide has its own, and they crossfade with the brain. */
export function TextLayer() {
  const slide = useDeck((s) => s.slide)
  const inputMode = useDeck((s) => s.inputMode)
  const side = useShownSide()
  usePastePictures(inputMode)
  return (
    <BrainSideContext.Provider value={side}>
      <div
        className="text-layer"
        data-input={inputMode || undefined}
        onPointerDown={(event) => {
          const target = event.target as Element
          // A press anywhere outside the box being typed in ends the typing. A mouse does this by
          // taking focus away; a tap on a touch screen does not, so it is done here.
          if (useDeck.getState().editingId && !target.closest('.tb[data-editing]')) finishEditing()
          // A press on empty space, not on a box, clears the selection.
          if (!target.closest('.tb')) useDeck.getState().select(null)
        }}
        // A picture dropped on the slide lands where it was dropped.
        onDragOver={(event) => {
          if (!inputMode || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }}
        onDrop={(event) => {
          if (!inputMode || !hasPictures(event.dataTransfer.files)) return
          event.preventDefault()
          void addPictures(Array.from(event.dataTransfer.files), { x: event.clientX, y: event.clientY })
        }}
      >
        <AnimatePresence initial={false}>
          <SlideText key={slide} slide={slide} />
        </AnimatePresence>
      </div>
    </BrainSideContext.Provider>
  )
}

/** How far, in screen widths, text travels with the brain when it changes side between slides. */
const GLIDE = 0.3

function SlideText({ slide }: { slide: string }) {
  const boxes = useDeck(useShallow((s) => s.boxes.filter((box) => box.slide === slide)))
  const side = useDeck(
    (s) => s.sections.flatMap((sec) => sec.slides).find((sl) => sl.id === slide)?.side ?? DEFAULT_BRAIN_SIDE,
  )
  const shownSide = useContext(BrainSideContext)
  const present = useIsPresent()

  // Arriving while the brain is still on the other side, this slide's text waits off toward the
  // brain's new side, then follows it in. Leaving, it moves off the same way, ahead of the brain.
  // Text never crosses the brain. A slide that is already showing just stays put, and text only
  // glides between left and right: to or from the middle, or no model, it just fades.
  const [arrived, setArrived] = useState(side === shownSide)
  if (side === shownSide && !arrived) setArrived(true)
  const sideways = isBeside(side) && isBeside(shownSide)
  const travelling = sideways && (!present || !arrived) && side !== shownSide
  const offset = travelling ? (shownSide === 'left' ? -GLIDE : GLIDE) : 0

  // Each box fades itself. Fading this wrapper instead would cut frosted glass off from the stage
  // behind it for the length of the fade.
  return (
    <div
      className="text-slide"
      style={{ pointerEvents: present ? undefined : 'none', translate: `${(offset * 100).toFixed(1)}vw 0` }}
    >
      {boxes.map((box) => (
        <TextBoxView key={box.id} box={box} />
      ))}
    </div>
  )
}

const isBeside = (side: BrainSide) => side === 'left' || side === 'right'

/** The left and right edges, in pixels, of all of a slide's boxes on screen, or null if it has none. */
function textBounds(slideId: string): { left: number; right: number } | null {
  const ids = new Set(
    useDeck
      .getState()
      .boxes.filter((box) => box.slide === slideId)
      .map((box) => box.id),
  )
  let left = Infinity
  let right = -Infinity
  for (const element of document.querySelectorAll<HTMLElement>('.tb[data-box-id]')) {
    if (!ids.has(element.dataset.boxId!)) continue
    left = Math.min(left, element.offsetLeft)
    right = Math.max(right, element.offsetLeft + element.offsetWidth)
  }
  return left === Infinity ? null : { left, right }
}

/**
 * How far, in screen widths, to move a slide's text so it sits mirrored on the other side of the
 * screen: the group's left margin becomes its right margin. The boxes move together, so their
 * layout and reading order stay as they are.
 */
export function mirrorShift(slideId: string): number {
  const bounds = textBounds(slideId)
  return bounds ? (layoutViewport().width - bounds.right - bounds.left) / layoutViewport().width : 0
}

/**
 * How far to move a slide's text when its model moves to `side`: across to the other half if the
 * text is on the half the model is taking, and not at all otherwise (or for a model in the middle,
 * or none).
 */
export function textShiftFor(slideId: string, side: BrainSide): number {
  const bounds = isBeside(side) ? textBounds(slideId) : null
  if (!bounds) return 0
  const middle = (bounds.left + bounds.right) / 2 / layoutViewport().width
  return (side === 'left' ? middle < 0.5 : middle > 0.5) ? mirrorShift(slideId) : 0
}
