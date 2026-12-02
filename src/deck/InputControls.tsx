import { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { useDeck } from './deckStore'
import { useDeckKeys } from './keys'
import { usePointerActive } from './usePointerActive'
import { useSyncStatus } from '../sync/syncStatus'
import { ConflictPrompt, HistoryPanel } from './SyncDialogs'
import { Icon } from './toolbar/parts'
import { Toolbar } from './toolbar/Toolbar'

/** Everything for editing: the Input mode button, the tools and the sync dialogs. */
export function InputControls() {
  const inputMode = useDeck((s) => s.inputMode)
  const canEdit = useDeck((s) => s.canEdit)
  const [showHistory, setShowHistory] = useState(false)
  // Leaving input mode closes the history, so it is not open again next time.
  if (!inputMode && showHistory) setShowHistory(false)
  useDeckKeys()
  return (
    <>
      {!inputMode && canEdit && <EnterButton />}
      <AnimatePresence>
        {inputMode && <Toolbar key="toolbar" onShowHistory={() => setShowHistory(true)} />}
      </AnimatePresence>
      {/* Dialogs sit outside the toolbar dock, which lets clicks through to the stage. */}
      <AnimatePresence>
        {inputMode && showHistory && <HistoryPanel key="history" onClose={() => setShowHistory(false)} />}
      </AnimatePresence>
      <AnimatePresence>
        <ConflictPrompt key="conflict" />
      </AnimatePresence>
    </>
  )
}

function EnterButton() {
  const active = usePointerActive(2500)
  const ready = useSyncStatus((s) => s.engine?.phase === 'ready')
  return (
    <button
      type="button"
      className="input-toggle"
      data-active={active || undefined}
      title={ready ? 'Input mode (I)' : 'Loading the deck…'}
      disabled={!ready}
      onClick={() => useDeck.getState().requestInputMode()}
    >
      <Icon d="M10.6 2.6l2.8 2.8L5.2 13.6H2.4v-2.8z M9 4.2l2.8 2.8" />
      Input mode
    </button>
  )
}
