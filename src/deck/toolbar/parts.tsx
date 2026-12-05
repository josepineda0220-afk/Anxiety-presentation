import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { useSyncLabel, useSyncStatus, type SyncStatus } from '../../sync/syncStatus'
import { isMediaBox, useDeck } from '../deckStore'
import { addPictures, useImages } from '../images'
import { beginEditing, finishEditing } from '../TextBox'
import { ToolMenu } from './ToolMenu'

/** Pieces shared by the toolbar rows. */

export function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** The small bar on top of the tools that shows they can be dragged. */
export function DockGrip() {
  return (
    <div className="toolbar-grip" title="Drag to move the tools · Double-click to put them back">
      <span />
    </div>
  )
}

/** The section and slide on screen, and where they sit in the deck. */
export function useActiveSlide() {
  const slide = useDeck((s) => s.slide)
  const sections = useDeck((s) => s.sections)
  const activeSection = sections.find((sec) => sec.slides.some((sl) => sl.id === slide)) ?? sections[0]
  const currentSlide = activeSection?.slides.find((sl) => sl.id === slide)
  const slideIndex = activeSection ? activeSection.slides.findIndex((s) => s.id === slide) : -1
  const sectionIndex = activeSection ? sections.indexOf(activeSection) : -1
  return { slide, sections, activeSection, currentSlide, slideIndex, sectionIndex }
}

/** Adds a text box to the current slide and starts typing in it, inside the same tap. */
export function addBox() {
  flushSync(() => useDeck.getState().addBox())
  const id = useDeck.getState().editingId
  if (id) beginEditing(id)
}

export function AddBoxButton() {
  return (
    <button type="button" className="tool-add" onClick={addBox}>
      <Icon d="M8 3v10 M3 8h10" />
      Text box
    </button>
  )
}

type MediaKind = 'image' | 'video'

const MEDIA: (Option<MediaKind> & { hint: string })[] = [
  {
    value: 'image',
    label: 'Image from this device',
    hint: 'A picture from this device. You can also paste one, or drop it on the slide.',
  },
  {
    value: 'video',
    label: 'YouTube or Vimeo video',
    hint: 'Paste a YouTube or Vimeo link. The video plays from there when you present the slide.',
  },
]

/**
 * Puts media on the current slide: pictures from this device (pasting or dropping a picture does
 * too), or a YouTube or Vimeo video by its link (pasting the link on the slide does too).
 */
export function AddMediaButton() {
  const picker = useRef<HTMLInputElement>(null)
  const adding = useImages((s) => s.adding)
  return (
    <>
      <ToolMenu
        label="Media"
        description="Add an image or a video to this slide"
        value={undefined}
        options={MEDIA}
        disabled={adding > 0}
        trigger={
          <>
            <Icon d="M2.5 3.5h11v9h-11z M2.5 10.5l3.2-3.2 2.6 2.6 1.7-1.7 3.5 3.5 M10.4 6.1h.01" />
            {adding > 0 ? 'Adding…' : 'Media'}
          </>
        }
        onChange={(kind) => {
          if (kind === 'image') picker.current?.click()
          else useImages.setState({ askingVideo: true })
        }}
      />
      <input
        ref={picker}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        hidden
        onChange={(event) => {
          const files = event.currentTarget.files
          if (files?.length) void addPictures(Array.from(files))
          event.currentTarget.value = ''
        }}
      />
    </>
  )
}

/** Why the last picture could not be added, until it is dismissed. */
export function ImageProblem() {
  const problem = useImages((s) => s.problem)
  if (!problem) return null
  return (
    <button
      type="button"
      className="tool-problem"
      role="alert"
      title="Dismiss"
      onClick={() => useImages.setState({ problem: null })}
    >
      {problem}
    </button>
  )
}

/** Starts typing in the selected box, or finishes typing. */
export function EditTextButton() {
  const editingId = useDeck((s) => s.editingId)
  // An image or a video has no text to edit.
  const selectedId = useDeck((s) => {
    const box = s.boxes.find((b) => b.id === s.selectedId)
    return box && !isMediaBox(box) ? box.id : null
  })
  if (editingId) {
    return (
      <button type="button" className="tool-action" title="Finish typing (Esc)" onClick={finishEditing}>
        <Icon d="M3.5 8.5l3 3 6-7" />
        Finish
      </button>
    )
  }
  return (
    <button
      type="button"
      className="tool-action"
      disabled={!selectedId}
      title="Edit the selected box's text (Enter)"
      onClick={() => selectedId && beginEditing(selectedId)}
    >
      <Icon d="M10.6 2.6l2.8 2.8L5.2 13.6H2.4v-2.8z" />
      Edit text
    </button>
  )
}

export function DoneButton() {
  return (
    <button
      type="button"
      className="tool-done"
      title="Leave input mode (Esc)"
      onClick={() => useDeck.getState().setInputMode(false)}
    >
      Done
    </button>
  )
}

const STATUS_LABELS: Record<SyncStatus, string> = {
  local: 'View only',
  connecting: 'Connecting…',
  saved: 'Saved',
  saving: 'Saving…',
  conflict: 'Conflict',
  offline: 'Offline',
  error: 'Not saved',
}

/** Whether every change is saved, with a hint on what to do when it is not. */
export function SyncBadge() {
  const status = useSyncLabel()
  const problem = useSyncStatus((s) => s.engine?.problem ?? null)
  const held = useSyncStatus((s) => s.engine?.held ?? 0)

  const hint =
    status === 'offline'
      ? 'You’re offline. Your changes will save when you reconnect.'
      : status === 'error'
        ? problem
        : status === 'conflict'
          ? 'Someone else changed the same part. Choose which version to keep.'
          : held > 0
            ? 'Someone else changed the box you’re typing in. You’ll see both versions when you finish.'
            : status === 'saved'
              ? 'Every change is saved, and everyone sees it live.'
              : null

  return (
    <span className="sync-badge" role="status" aria-live="polite" title={hint ?? undefined}>
      <span className="sync-dot" data-status={held > 0 && status === 'saved' ? 'saving' : status} />
      {held > 0 && (status === 'saved' || status === 'saving') ? 'Edited elsewhere' : STATUS_LABELS[status]}
    </span>
  )
}

export interface Option<T extends string> {
  value: T
  label: string
}

/** Shared motion for each row as the tools appear and go. */
export const rowMotion = (duration: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 14 },
  transition: { duration, ease: 'easeOut' as const },
})
