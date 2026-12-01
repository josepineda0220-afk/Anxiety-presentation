import { useState } from 'react'
import { motion } from 'motion/react'
import { useDockDrag } from '../useDockDrag'
import { CompactToolbar } from './CompactToolbar'
import { DockGrip, Icon } from './parts'
import { SectionToolbar } from './SectionToolbar'
import { SlideToolbar } from './SlideToolbar'
import { TextToolbar } from './TextToolbar'

const COLLAPSED_KEY = 'deck-tools-collapsed'

/** Whether the toolbars are folded away, remembered on this device. */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === '1'
    } catch {
      return false
    }
  })
  const set = (next: boolean) => {
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0')
    } catch {
      // Private browsing: it just won't be remembered.
    }
  }
  return [collapsed, set] as const
}

/**
 * The input mode tools: three rows (sections, this slide, text) that fold down to one bar. The
 * dock can be dragged anywhere on screen.
 */
export function Toolbar({ onShowHistory }: { onShowHistory: () => void }) {
  const [collapsed, setCollapsed] = useCollapsed()
  const { ref, style, handlers } = useDockDrag(collapsed)

  return (
    <div className="toolbar-dock" ref={ref} style={style} {...handlers}>
      <DockGrip />
      {collapsed ? (
        <CompactToolbar onExpand={() => setCollapsed(false)} />
      ) : (
        <>
          <motion.div
            className="toolbar-top"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <p className="toolbar-hint">
              Drag to move boxes or reorder sections · Double-click or tap twice to edit · Use on touchscreen!
            </p>
            <button
              type="button"
              className="tool-fold"
              title="Hide the tools to see more of the slide"
              aria-expanded
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setCollapsed(true)}
            >
              <Icon d="M4 6l4 4 4-4" />
              Hide tools
            </button>
          </motion.div>
          <SectionToolbar />
          <SlideToolbar />
          <TextToolbar onShowHistory={onShowHistory} />
        </>
      )}
    </div>
  )
}
