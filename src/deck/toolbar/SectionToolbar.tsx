import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { motion } from 'motion/react'
import type { Section } from '../../data/sections'
import { useDeck } from '../deckStore'
import { goToSection } from '../slides'
import { Icon, rowMotion, useActiveSlide } from './parts'

/** The top row: the section tabs, and adding, renaming and removing sections. */
export function SectionToolbar() {
  const { sections, activeSection } = useActiveSlide()
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')

  const startRename = (id: string, title: string) => {
    // Rendered at once, so the field takes focus inside the tap and the on-screen keyboard opens.
    flushSync(() => {
      setRenamingId(id)
      setDraftTitle(title)
    })
  }

  const commitRename = () => {
    if (renamingId && draftTitle.trim()) useDeck.getState().renameSection(renamingId, draftTitle)
    setRenamingId(null)
  }

  const addSection = () => {
    const added = useDeck.getState().addSection()
    // Straight into naming it, with the placeholder name selected to type over.
    startRename(added.id, added.title)
  }

  const removeSection = () => {
    if (!activeSection) return
    const slides = activeSection.slides.length
    const message = `Remove the section "${activeSection.title}" and its ${slides} slide${slides === 1 ? '' : 's'}?`
    if (window.confirm(message)) useDeck.getState().removeSection(activeSection.id)
  }

  return (
    <motion.div
      className="toolbar section-toolbar"
      role="toolbar"
      aria-label="Sections"
      {...rowMotion(0.2)}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
      }}
    >
      <SectionTabs
        sections={sections}
        activeId={activeSection?.id}
        renamingId={renamingId}
        draftTitle={draftTitle}
        onDraftTitle={setDraftTitle}
        onStartRename={startRename}
        onCommitRename={commitRename}
        onCancelRename={() => setRenamingId(null)}
      />

      <span className="tool-sep" />

      <div className="tool-group" aria-label="Manage sections">
        <button type="button" className="tool-action" title="Add a new section" onClick={addSection}>
          <Icon d="M8 3v10 M3 8h10" />
          Section
        </button>
        <button
          type="button"
          className="tool-action"
          disabled={!activeSection}
          title="Rename the current section"
          onClick={() => activeSection && startRename(activeSection.id, activeSection.title)}
        >
          <Icon d="M10.6 2.6l2.8 2.8L5.2 13.6H2.4v-2.8z" />
          Rename
        </button>
        <button
          type="button"
          className="tool-action"
          disabled={sections.length <= 1}
          title="Remove the current section and its slides"
          onClick={removeSection}
        >
          <Icon d="M3 4.5h10 M6.3 4.5V2.8h3.4v1.7 M4.6 4.5l.6 8.7h5.6l.6-8.7" />
          Remove
        </button>
      </div>
    </motion.div>
  )
}

interface SectionTabsProps {
  sections: Section[]
  activeId: string | undefined
  renamingId: string | null
  draftTitle: string
  onDraftTitle: (title: string) => void
  onStartRename: (id: string, title: string) => void
  onCommitRename: () => void
  onCancelRename: () => void
}

/** How far a press must move, in pixels, before it drags a tab instead of tapping it. */
const DRAG_START = { mouse: 5, touch: 10 }
/**
 * Where the row scrolls sideways, a finger has to rest on a tab this long, in milliseconds, before
 * it can drag it. A quicker swipe scrolls the row.
 */
const HOLD_MS = 300

const rowsScroll = () => document.documentElement.dataset.tools === 'scroll'

/** Where a dragged tab would land: before or after the tab nearest the pointer. */
function dropIndex(tabs: { id: string; rect: DOMRect }[], x: number, y: number): number {
  let best = 0
  let bestDistance = Infinity
  tabs.forEach(({ rect }, i) => {
    const dx = x - (rect.left + rect.width / 2)
    // Rows are what matter most when the tabs wrap onto more than one line.
    const dy = (y - (rect.top + rect.height / 2)) * 3
    const distance = dx * dx + dy * dy
    if (distance < bestDistance) {
      bestDistance = distance
      best = x > rect.left + rect.width / 2 ? i + 1 : i
    }
  })
  return best
}

/**
 * The section tabs. A click or tap opens a section; double-clicking (or tapping the open one again)
 * renames it; dragging one, with a mouse or a finger, moves it. Where the row scrolls sideways, a
 * finger holds a tab for a moment before dragging it. Alt with an arrow key moves the focused tab too.
 */
function SectionTabs({
  sections,
  activeId,
  renamingId,
  draftTitle,
  onDraftTitle,
  onStartRename,
  onCommitRename,
  onCancelRename,
}: SectionTabsProps) {
  // The kind of pointer that pressed a tab: a tap on the open tab renames it on a touch screen.
  const tabPointer = useRef('mouse')
  const press = useRef<{ id: string; x: number; y: number; pointerId: number } | null>(null)
  const tabEls = useRef(new Map<string, HTMLElement>())
  /** Set when a drag ends, so the click that follows it does not also open the section. */
  const dragged = useRef(false)
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null)
  /** Whether the press on a tab may drag it: at once, or after a hold where the row scrolls. */
  const armed = useRef(false)
  const holdTimer = useRef(0)
  const groupRef = useRef<HTMLDivElement>(null)

  // Once a held tab is being dragged, the finger moves the tab and does not scroll the row.
  useEffect(() => {
    const group = groupRef.current
    if (!group) return
    const hold = (event: TouchEvent) => {
      if (armed.current && press.current) event.preventDefault()
    }
    group.addEventListener('touchmove', hold, { passive: false })
    return () => {
      group.removeEventListener('touchmove', hold)
      window.clearTimeout(holdTimer.current)
    }
  }, [])

  const startPress = (event: ReactPointerEvent<HTMLButtonElement>, sectionId: string) => {
    press.current = { id: sectionId, x: event.clientX, y: event.clientY, pointerId: event.pointerId }
    window.clearTimeout(holdTimer.current)
    armed.current = event.pointerType === 'mouse' || !rowsScroll()
    if (armed.current) return
    const tab = event.currentTarget
    const pointerId = event.pointerId
    const order = sections.map((sec) => sec.id)
    holdTimer.current = window.setTimeout(() => {
      if (press.current?.pointerId !== pointerId) return
      armed.current = true
      try {
        tab.setPointerCapture(pointerId)
      } catch {
        // The finger has already lifted.
      }
      // The tab lifts at once, so it is clear the hold worked.
      setDrag({ id: sectionId, order })
      navigator.vibrate?.(10)
    }, HOLD_MS)
  }

  const byId = new Map(sections.map((sec) => [sec.id, sec]))
  const shown = drag
    ? drag.order.map((id) => byId.get(id)).filter((sec): sec is Section => sec !== undefined)
    : sections

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = press.current
    if (!start || start.pointerId !== event.pointerId) return
    if (!drag) {
      const limit = event.pointerType === 'mouse' ? DRAG_START.mouse : DRAG_START.touch
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < limit) return
      if (!armed.current) {
        // Moved before the hold was up: a swipe, and the row scrolls.
        window.clearTimeout(holdTimer.current)
        press.current = null
        return
      }
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const order = drag?.order ?? sections.map((sec) => sec.id)
    const others = order.filter((id) => id !== start.id)
    const rects = others.flatMap((id) => {
      const el = tabEls.current.get(id)
      return el ? [{ id, rect: el.getBoundingClientRect() }] : []
    })
    const at = dropIndex(rects, event.clientX, event.clientY)
    const next = [...others.slice(0, at), start.id, ...others.slice(at)]
    if (!drag || next.some((id, i) => id !== drag.order[i])) setDrag({ id: start.id, order: next })
  }

  const endPress = (event: ReactPointerEvent<HTMLButtonElement>, keep: boolean) => {
    const start = press.current
    if (!start || start.pointerId !== event.pointerId) return
    press.current = null
    armed.current = false
    window.clearTimeout(holdTimer.current)
    if (!drag) return
    dragged.current = true
    if (keep) useDeck.getState().moveSection(drag.id, drag.order.indexOf(drag.id))
    setDrag(null)
  }

  return (
    <div className="tool-group section-tabs" aria-label="Sections" ref={groupRef}>
      <span className="tool-label">Section</span>
      {shown.map((sec, index) => {
        const isActive = sec.id === activeId
        if (renamingId === sec.id) {
          return (
            <input
              key={sec.id}
              className="section-rename-input"
              value={draftTitle}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => onDraftTitle(e.target.value)}
              onBlur={onCommitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onCommitRename()
                else if (e.key === 'Escape') onCancelRename()
              }}
            />
          )
        }
        return (
          <motion.button
            key={sec.id}
            layout="position"
            transition={{ type: 'spring', stiffness: 600, damping: 40 }}
            ref={(el) => {
              if (el) tabEls.current.set(sec.id, el)
              else tabEls.current.delete(sec.id)
            }}
            type="button"
            className="tool-section"
            aria-pressed={isActive}
            data-dragging={drag?.id === sec.id || undefined}
            title={`${index + 1}. ${sec.title}. Drag to reorder; double-click, or tap again, to rename`}
            onPointerDown={(event) => {
              tabPointer.current = event.pointerType
              dragged.current = false
              if (event.button === 0) startPress(event, sec.id)
            }}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => endPress(event, true)}
            onPointerCancel={(event) => endPress(event, false)}
            onClick={() => {
              if (dragged.current) {
                dragged.current = false
                return
              }
              if (isActive && tabPointer.current !== 'mouse') onStartRename(sec.id, sec.title)
              else goToSection(sec.id)
            }}
            onDoubleClick={() => {
              if (tabPointer.current === 'mouse') onStartRename(sec.id, sec.title)
            }}
            onKeyDown={(event) => {
              if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
              event.preventDefault()
              useDeck.getState().moveSection(sec.id, index + (event.key === 'ArrowLeft' ? -1 : 1))
            }}
          >
            <span className="section-theme-dot" data-backdrop={sec.backdrop} />
            <span>
              {index + 1}. {sec.title}
            </span>
          </motion.button>
        )
      })}
    </div>
  )
}
