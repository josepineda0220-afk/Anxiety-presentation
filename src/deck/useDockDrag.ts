import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createTapDetector } from '../stage/gestures'
import { layoutViewport } from '../viewport'

const OFFSET_KEY = 'deck-tools-offset'
/** Gap kept between the tools and the edge of the screen, in pixels. */
const MARGIN = 8
/** A press that moves less than this is a click, not a drag. */
const DRAG_SLOP = 4
/** Presses on these do their own thing; anywhere else on the tools starts a drag. */
const INTERACTIVE = 'button, input, select, textarea, a, [role="radio"], [draggable="true"]'

interface Offset {
  x: number
  y: number
}

function readOffset(): Offset {
  try {
    const saved = JSON.parse(localStorage.getItem(OFFSET_KEY) ?? 'null') as Partial<Offset> | null
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return { x: saved.x!, y: saved.y! }
  } catch {
    // Unreadable or blocked storage: start from the default place.
  }
  return { x: 0, y: 0 }
}

function saveOffset(offset: Offset) {
  try {
    localStorage.setItem(OFFSET_KEY, JSON.stringify(offset))
  } catch {
    // Private browsing: the position just won't be remembered.
  }
}

/**
 * Lets the tools be dragged anywhere on screen, by their grip or by any empty part of a toolbar.
 * The place is remembered on this device, kept on screen when the window or the tools change
 * size, and a double click or double tap on the grip puts the tools back where they started.
 *
 * `layout` is anything that changes the tools' size, such as whether they are folded away.
 */
export function useDockDrag(layout: unknown) {
  const dockRef = useRef<HTMLDivElement>(null)
  const [offset, setOffsetState] = useState(readOffset)
  const offsetRef = useRef(offset)
  const drag = useRef<{ pointerX: number; pointerY: number; from: Offset; moved: boolean; grip: boolean } | null>(null)
  const taps = useRef(createTapDetector())

  /** The nearest offset to the one asked for that keeps every toolbar fully on screen. */
  const fit = useCallback((wanted: Offset): Offset => {
    const dock = dockRef.current
    if (!dock) return wanted
    const current = offsetRef.current
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (const child of dock.children) {
      const rect = child.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      // Where the child would be with no offset at all.
      left = Math.min(left, rect.left - current.x)
      top = Math.min(top, rect.top - current.y)
      right = Math.max(right, rect.right - current.x)
      bottom = Math.max(bottom, rect.bottom - current.y)
    }
    if (left === Infinity) return wanted
    const { width, height } = layoutViewport()
    const within = (value: number, min: number, max: number) =>
      min > max ? (min + max) / 2 : Math.min(Math.max(value, min), max)
    return {
      x: within(wanted.x, MARGIN - left, width - MARGIN - right),
      y: within(wanted.y, MARGIN - top, height - MARGIN - bottom),
    }
  }, [])

  const setOffset = useCallback((next: Offset) => {
    offsetRef.current = next
    setOffsetState(next)
  }, [])

  // Kept on screen when the tools fold or unfold, and when the window changes size.
  useLayoutEffect(() => {
    const fitted = fit(offsetRef.current)
    if (fitted.x !== offsetRef.current.x || fitted.y !== offsetRef.current.y) setOffset(fitted)
  }, [layout, fit, setOffset])
  useEffect(() => {
    const onResize = () => setOffset(fit(offsetRef.current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [fit, setOffset])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const target = event.target as HTMLElement
    const grip = target.closest('.toolbar-grip') !== null
    if (!grip && target.closest(INTERACTIVE)) return
    drag.current = { pointerX: event.clientX, pointerY: event.clientY, from: offsetRef.current, moved: false, grip }
    target.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = event.clientX - d.pointerX
    const dy = event.clientY - d.pointerY
    if (!d.moved && Math.hypot(dx, dy) < DRAG_SLOP) return
    d.moved = true
    setOffset(fit({ x: d.from.x + dx, y: d.from.y + dy }))
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (d.moved) {
      saveOffset(offsetRef.current)
      taps.current.reset()
    } else if (d.grip && taps.current.tap({ x: event.clientX, y: event.clientY, time: event.timeStamp })) {
      // A double click or double tap on the grip: back to the bottom centre.
      setOffset(fit({ x: 0, y: 0 }))
      saveOffset({ x: 0, y: 0 })
    }
  }

  return {
    ref: dockRef,
    style: { translate: `${offset.x}px ${offset.y}px` },
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  }
}
