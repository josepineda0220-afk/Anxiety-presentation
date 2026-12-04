import { motion } from 'motion/react'
import { stepSlide } from '../slides'
import {
  AddBoxButton,
  AddImageButton,
  DoneButton,
  EditTextButton,
  Icon,
  ImageProblem,
  SyncBadge,
  rowMotion,
  useActiveSlide,
} from './parts'

/** The tools folded down to one bar: slide arrows, a new text box, and the save state. */
export function CompactToolbar({ onExpand }: { onExpand: () => void }) {
  const { activeSection, slideIndex, sectionIndex } = useActiveSlide()
  return (
    <motion.div
      className="toolbar toolbar-compact"
      role="toolbar"
      aria-label="Input mode"
      {...rowMotion(0.2)}
      onMouseDown={(event) => event.preventDefault()}
    >
      <button type="button" className="tool-fold" title="Show all the tools" aria-expanded={false} onClick={onExpand}>
        <Icon d="M4 10l4-4 4 4" />
        Show tools
      </button>
      {activeSection && (
        <div className="tool-group" aria-label="Slide">
          <button
            type="button"
            className="tool-icon"
            title="Previous slide"
            aria-label="Previous slide"
            onClick={() => stepSlide(-1)}
          >
            <Icon d="M10 3.5L5.5 8l4.5 4.5" />
          </button>
          <span className="tool-where" title={`${activeSection.title}, slide ${slideIndex + 1}`}>
            {sectionIndex + 1}.{slideIndex + 1}
          </span>
          <button
            type="button"
            className="tool-icon"
            title="Next slide"
            aria-label="Next slide"
            onClick={() => stepSlide(1)}
          >
            <Icon d="M6 3.5L10.5 8 6 12.5" />
          </button>
        </div>
      )}
      <span className="tool-sep" />
      <AddBoxButton />
      <AddImageButton />
      <EditTextButton />
      <span className="tool-sep" />
      <ImageProblem />
      <SyncBadge />
      <DoneButton />
    </motion.div>
  )
}
