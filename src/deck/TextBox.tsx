import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { motion } from 'motion/react'
import { createTapDetector } from '../stage/gestures'
import { isImageBox, isMediaBox, useDeck, type TextBox, type TextStyle } from './deckStore'
import { drawBox, readSelection, readText, showsBox, writeSelection } from './editable'
import { charFormats, formattedLines } from './format'
import { retryImage, useDeckImage } from './images'
import { dragImageSize, dragSize, fitSize, type ResizeHandle } from './resize'
import { videoPageUrl, videoPlayerUrl } from './videoLink'
import { layoutViewport, unitPx } from '../viewport'

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max))

interface Gesture {
  /** The finger or mouse that started it. A second finger is ignored, so the box doesn't jump between them. */
  pointerId: number
  /** The handle being dragged. Left out, the whole box is moving. */
  handle?: ResizeHandle
  pointerX: number
  pointerY: number
  rect: DOMRect
  /** When the press started, in the event's milliseconds. */
  time: number
  moved: boolean
  /** Whether the box was already selected before this press. */
  wasSelected: boolean
}

/** A finger may wander this far, in pixels, and still count as a tap rather than a drag. */
const TAP_SLOP = { mouse: 3, touch: 10 }
/**
 * A finger resting on a box longer than this, in milliseconds, was about to drag it, not tapping it:
 * letting go without moving leaves it selected instead of opening the keyboard.
 */
const TAP_MS = 500

/**
 * Starts typing in a box, from inside the tap or click that asked for it. The box renders as
 * editable straight away and takes focus before the event is over: iOS and Android only open the
 * on-screen keyboard for focus given during the user's own gesture, not a frame later.
 */
export function beginEditing(id: string) {
  flushSync(() => useDeck.getState().startEditing(id))
  const text = document.querySelector<HTMLElement>(`.tb[data-box-id="${CSS.escape(id)}"] .tb-text[contenteditable]`)
  text?.focus({ preventScroll: true })
}

/** Ends typing and puts the on-screen keyboard away. */
export function finishEditing() {
  useDeck.getState().stopEditing()
  const active = document.activeElement
  if (active instanceof HTMLElement && active.isContentEditable) active.blur()
}

type Live = Partial<Pick<TextBox, 'x' | 'y' | 'width' | 'height'>>

/** The widest each size lets a box grow, in stage units. Matches --tb-max in deck.css. */
const MAX_WIDTH: Record<TextStyle, number> = { title: 48, heading: 40, body: 34, small: 34 }

/** The text when it isn't being typed in. A wrapped bullet lines up under its words, not its dot. */
function ShownText({ box }: { box: TextBox }) {
  const mixed = box.sizes !== undefined || box.colors !== undefined
  return (
    <div className="tb-text">
      {formattedLines(box).map((line, index) => (
        <div
          key={index}
          className={line.bullet ? 'tb-bullet' : 'tb-line'}
          data-size={mixed ? line.style : undefined}
          data-color={mixed ? line.color : undefined}
        >
          {mixed
            ? line.segments.map((segment, at) => (
                <span key={at} data-size={segment.style} data-color={segment.color}>
                  {segment.text}
                </span>
              ))
            : line.segments[0]?.text}
        </div>
      ))}
    </div>
  )
}

/** An image box's picture, filling the box. */
function ShownImage({ imageId }: { imageId: string }) {
  const image = useDeckImage(imageId)
  if (image.status === 'ready') return <img className="tb-image" src={image.url} alt="" draggable={false} />
  return (
    <div
      className="tb-image-wait"
      data-status={image.status}
      onDoubleClick={() => retryImage(imageId)}
      title={image.status === 'missing' ? 'Double-click to try again' : undefined}
    >
      {image.status === 'missing' ? 'Image not available' : 'Loading image…'}
    </div>
  )
}

/**
 * A video box's player, from YouTube or Vimeo, filling the box. Presenting, it starts as its slide
 * appears, with the site's own controls, and stops when the slide goes (the slide's boxes go with
 * it). In input mode it waits, and a cover over it lets the box be moved and resized like an image.
 */
function ShownVideo({ videoRef, editing }: { videoRef: string; editing: boolean }) {
  const src = videoPlayerUrl(videoRef, { autoplay: !editing })
  const frame = useRef<HTMLIFrameElement>(null)

  // A click in the player gives it the keyboard, and a presentation clicker's Page Down would then go
  // to the video instead of the deck. Once the pointer leaves the video, the keys come back to the
  // slides; while it is over the video, the player keeps them, so its controls work undisturbed.
  useEffect(() => {
    const element = frame.current
    if (!element) return
    // The page sees no pointer events while the pointer is over the player, so the first one it sees
    // (a move with a mouse, a touch anywhere else on a touchscreen) means the pointer has left it.
    const giveBack = () => {
      if (document.activeElement === element) element.blur()
    }
    document.addEventListener('pointermove', giveBack)
    document.addEventListener('pointerdown', giveBack)
    return () => {
      document.removeEventListener('pointermove', giveBack)
      document.removeEventListener('pointerdown', giveBack)
    }
  }, [src])

  if (!src) return <div className="tb-image-wait">Video not available</div>
  const site = videoRef.startsWith('youtube:') ? 'YouTube' : 'Vimeo'
  return (
    <>
      <iframe
        ref={frame}
        className="tb-video"
        src={src}
        title={`${site} video`}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        // YouTube refuses to play in a frame that doesn't say which site it is on.
        referrerPolicy="strict-origin-when-cross-origin"
        // Players are scripts from another site, kept away from this page and its sign-in.
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
      />
      {editing && (
        <div className="tb-video-cover" title={`${videoPageUrl(videoRef)}\nIt plays when you present this slide.`}>
          <span>{site} video · plays when presenting</span>
        </div>
      )}
    </>
  )
}

/** Redraws the editable text if it differs from the box, leaving the caret where it was. */
function syncEditable(element: HTMLElement, box: TextBox) {
  if (showsBox(element, box)) return
  const held = document.activeElement === element ? readSelection(element) : null
  drawBox(element, box)
  if (held) writeSelection(element, held)
}

/** The caret position under a point, if it falls inside an element. */
function caretRangeAt(x: number, y: number, within: HTMLElement): Range | null {
  // Older Safari only has the second of these.
  const doc: Partial<Pick<Document, 'caretPositionFromPoint' | 'caretRangeFromPoint'>> = document
  let range: Range | null = null
  if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(x, y)
    if (position) {
      range = document.createRange()
      range.setStart(position.offsetNode, position.offset)
    }
  } else if (doc.caretRangeFromPoint) {
    range = doc.caretRangeFromPoint(x, y)
  }
  return range && within.contains(range.startContainer) ? range : null
}

let toolbarPressAt = -Infinity

/**
 * Called when a toolbar press starts. On a touch screen a tap can take focus out of the text before
 * the button acts, which would end the edit and send a size or colour to the whole box.
 */
export function noteToolbarPress() {
  toolbarPressAt = performance.now()
}

const pressingToolbar = () => performance.now() - toolbarPressAt < 1500

function allTextOf(element: HTMLElement) {
  const range = document.createRange()
  range.selectNodeContents(element)
  return range
}

export function TextBoxView({ box }: { box: TextBox }) {
  const inputMode = useDeck((s) => s.inputMode)
  const selected = useDeck((s) => s.selectedId === box.id)
  const editing = useDeck((s) => s.editingId === box.id)
  // An image or a video: no text, and resized in its own shape. `image` covers both from here on.
  const image = isMediaBox(box)
  const video = !isImageBox(box) && box.video !== undefined

  const boxRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  /** True while an input method is assembling a character, when the text must not be redrawn. */
  const composing = useRef(false)
  const gesture = useRef<Gesture | null>(null)
  const caretAt = useRef<{ x: number; y: number } | null>(null)
  const handleTaps = useRef(createTapDetector())
  // A touch screen may also send a double click after a double tap, which is handled already.
  const lastPointer = useRef('mouse')
  // Position and width follow the pointer locally, and are saved once when the drag ends.
  const liveRef = useRef<Live | null>(null)
  const [live, setLiveState] = useState<Live | null>(null)
  const setLive = (next: Live | null) => {
    liveRef.current = next
    setLiveState(next)
  }

  // While editing, the browser owns the text. It is only redrawn when a size or colour changes, or
  // when what was typed landed in a different one than it should have, and the caret is put back.
  useLayoutEffect(() => {
    if (!composing.current && textRef.current) syncEditable(textRef.current, box)
  }, [box, editing])

  // Starting an edit: caret where the double-click was, or the whole text selected to type over.
  useEffect(() => {
    if (!editing) return
    const element = textRef.current!
    element.focus({ preventScroll: true })
    const point = caretAt.current
    caretAt.current = null
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange((point && caretRangeAt(point.x, point.y, element)) || allTextOf(element))
    return () => window.getSelection()?.removeAllRanges()
  }, [editing])

  // The toolbar needs to know what is selected.
  useEffect(() => {
    if (!editing) return
    const report = () => {
      // Out of the text (a tap on the toolbar), the selection there is kept for the toolbar to use.
      if (document.activeElement !== textRef.current) return
      const at = readSelection(textRef.current!)
      if (at) useDeck.getState().setTextCursor(box.id, Math.min(at.anchor, at.focus), Math.max(at.anchor, at.focus))
    }
    report()
    document.addEventListener('selectionchange', report)
    return () => document.removeEventListener('selectionchange', report)
  }, [editing, box.id])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    lastPointer.current = event.pointerType
    if (!inputMode || event.button !== 0) return
    const target = event.target as HTMLElement
    const handle = target.dataset.handle as ResizeHandle | undefined
    // Inside text that is being edited, a press just places the caret.
    if (editing && !handle) return
    if (gesture.current) return
    // Keeps the caret in the text while the box changes size.
    if (handle) event.preventDefault()
    const wasSelected = useDeck.getState().selectedId === box.id
    useDeck.getState().select(box.id)
    gesture.current = {
      pointerId: event.pointerId,
      handle,
      pointerX: event.clientX,
      pointerY: event.clientY,
      rect: boxRef.current!.getBoundingClientRect(),
      time: event.timeStamp,
      moved: false,
      wasSelected,
    }
    ;(handle ? target : event.currentTarget).setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g || g.pointerId !== event.pointerId) return
    const dx = event.clientX - g.pointerX
    const dy = event.clientY - g.pointerY
    if (!g.moved && Math.hypot(dx, dy) < (event.pointerType === 'mouse' ? TAP_SLOP.mouse : TAP_SLOP.touch)) return
    g.moved = true
    const { width, height } = layoutViewport()
    if (g.handle) {
      const drag = { handle: g.handle, rect: g.rect, dx, dy, unit: unitPx(), screen: { width, height } }
      setLive(image ? dragImageSize(drag) : dragSize(drag))
    } else {
      setLive({
        x: clamp(box.x + dx / width, 0, 1 - g.rect.width / width),
        y: clamp(box.y + dy / height, 0, 1 - g.rect.height / height),
      })
    }
  }

  const endGesture = (event: PointerEvent<HTMLDivElement>, save: boolean) => {
    const g = gesture.current
    if (g && g.pointerId !== event.pointerId) return
    const changes = liveRef.current
    gesture.current = null
    setLive(null)
    if (save && g?.moved && changes) useDeck.getState().updateBox(box.id, changes)

    // On a touch screen, where double clicks are unreliable: tapping a box that is already
    // selected starts typing in it, and a double tap on a handle fits the box to its text again.
    if (!save || !g || g.moved || event.pointerType === 'mouse' || image) return
    if (g.handle) {
      if (handleTaps.current.tap({ x: event.clientX, y: event.clientY, time: event.timeStamp })) {
        useDeck.getState().updateBox(box.id, fitSize(g.handle))
      }
    } else if (g.wasSelected && event.timeStamp - g.time < TAP_MS) {
      caretAt.current = { x: event.clientX, y: event.clientY }
      beginEditing(box.id)
    }
  }

  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!inputMode || lastPointer.current !== 'mouse' || image) return
    const handle = (event.target as HTMLElement).dataset.handle as ResizeHandle | undefined
    if (handle) {
      useDeck.getState().updateBox(box.id, fitSize(handle))
      return
    }
    caretAt.current = { x: event.clientX, y: event.clientY }
    beginEditing(box.id)
  }

  const shown = { ...box, ...live }
  const chars = box.sizes || box.colors ? charFormats(box) : null
  const widest = chars ? Math.max(...chars.map(({ style }) => MAX_WIDTH[style])) : undefined
  // Frosted glass is pale for black text and dark otherwise, so it follows most of the text.
  const tone = chars
    ? chars.filter(({ color }) => color === 'black').length * 2 > chars.length
      ? 'black'
      : (chars.find(({ color }) => color !== 'black')?.color ?? 'white')
    : box.color
  return (
    <motion.div
      ref={boxRef}
      className="tb"
      data-box-id={box.id}
      data-kind={video ? 'video' : image ? 'image' : undefined}
      data-style={image ? undefined : box.style}
      data-mixed={chars ? true : undefined}
      data-color={image ? undefined : tone}
      data-look={image ? undefined : box.look}
      data-align={image ? undefined : box.align}
      data-selected={selected || undefined}
      data-editing={editing || undefined}
      data-moving={live?.x !== undefined || undefined}
      data-held={live !== null || undefined}
      style={{
        left: `${shown.x * 100}%`,
        top: `${shown.y * 100}%`,
        ...(widest !== undefined && { ['--tb-max' as string]: widest }),
        ...(shown.width !== undefined && { width: `calc(var(--u) * ${shown.width.toFixed(2)})`, maxWidth: 'none' }),
        // A minimum, so a box always grows to hold its text and nothing is ever cut off. An image is
        // exactly its size.
        ...(shown.height !== undefined && {
          [image ? 'height' : 'minHeight']: `calc(var(--u) * ${shown.height.toFixed(2)})`,
        }),
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endGesture(event, true)}
      onPointerCancel={(event) => endGesture(event, false)}
      onDoubleClick={onDoubleClick}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
    >
      {video ? (
        <ShownVideo videoRef={box.video!} editing={inputMode} />
      ) : image ? (
        <ShownImage imageId={box.image!} />
      ) : (
        <>
          <div
            ref={textRef}
            className="tb-text"
            hidden={!editing}
            contentEditable={editing ? 'plaintext-only' : false}
            spellCheck={editing}
            onInput={(event) => {
              const element = event.currentTarget
              useDeck.getState().typeText(box.id, readText(element), readSelection(element)?.focus)
            }}
            onCompositionStart={() => (composing.current = true)}
            onCompositionEnd={(event) => {
              composing.current = false
              const latest = useDeck.getState().boxes.find((b) => b.id === box.id)
              if (latest) syncEditable(event.currentTarget, latest)
            }}
            onBlur={(event) => {
              const element = event.currentTarget
              const deck = useDeck.getState()
              if (deck.editingId !== box.id) return
              const toToolbar =
                event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-keeps-typing]')
              if (toToolbar || pressingToolbar()) {
                // Still typing: once the button has acted, focus and the selection come back to the text.
                const restore = () => {
                  window.removeEventListener('click', restore)
                  const s = useDeck.getState()
                  if (s.editingId !== box.id || document.activeElement === element) return
                  element.focus({ preventScroll: true })
                  const at = s.textCursor
                  if (at?.boxId === box.id) writeSelection(element, { anchor: at.start, focus: at.end })
                }
                window.addEventListener('click', restore)
                window.setTimeout(restore, 700)
                return
              }
              // Switching to another window is not the end of an edit.
              if (document.hasFocus()) deck.stopEditing()
            }}
          />
          {!editing && <ShownText box={box} />}
        </>
      )}
      {inputMode && selected && image && (
        <div
          className="tb-handle"
          data-handle="both"
          title={`Drag to make the ${video ? 'video' : 'image'} larger or smaller`}
        />
      )}
      {inputMode && selected && !image && (
        <>
          <div
            className="tb-handle"
            data-handle="width"
            title="Drag to set the width. Double-click or double-tap to fit the text."
          />
          <div
            className="tb-handle"
            data-handle="height"
            title="Drag to set the length. Double-click or double-tap to fit the text."
          />
          <div
            className="tb-handle"
            data-handle="both"
            title="Drag to set the length and width. Double-click or double-tap to fit the text."
          />
        </>
      )}
    </motion.div>
  )
}
