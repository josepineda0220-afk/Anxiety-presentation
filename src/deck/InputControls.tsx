import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { useDeck } from './deckStore'
import { useDeckKeys } from './keys'
import { PasswordGate } from './PasswordGate'
import { ConflictPrompt, HistoryPanel } from './SyncDialogs'
import { Icon } from './toolbar/parts'
import { Toolbar } from './toolbar/Toolbar'

/** Everything for editing: the Input mode button, the password prompt, the tools and the sync dialogs. */
export function InputControls() {
  const inputMode = useDeck((s) => s.inputMode)
  const promptingPassword = useDeck((s) => s.promptingPassword)
  const [showHistory, setShowHistory] = useState(false)
  // Leaving input mode closes the history, so it is not open again next time.
  if (!inputMode && showHistory) setShowHistory(false)
  useDeckKeys()
  return (
    <>
      {!inputMode && <EnterButton />}
      <AnimatePresence>{promptingPassword && <PasswordGate key="password-gate" />}</AnimatePresence>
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

/** True for a few seconds after the pointer moves, so controls stay out of the way while presenting. */
function usePointerActive(ms: number) {
  const [active, setActive] = useState(false)
  useEffect(() => {
    let timer = 0
    const wake = () => {
      setActive(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setActive(false), ms)
    }
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', wake)
    return () => {
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', wake)
      window.clearTimeout(timer)
    }
  }, [ms])
  return active
}

function EnterButton() {
  const active = usePointerActive(2500)
  const unlocked = useDeck((s) => s.unlocked)
  return (
    <button
      type="button"
      className="input-toggle"
      data-active={active || undefined}
      title="Input mode (I)"
      onClick={() => useDeck.getState().requestInputMode()}
    >
      {unlocked ? (
        <Icon d="M10.6 2.6l2.8 2.8L5.2 13.6H2.4v-2.8z M9 4.2l2.8 2.8" />
      ) : (
        <Icon d="M4.5 7V5.2a3.5 3.5 0 0 1 7 0V7 M3.5 7h9v6.5h-9z" />
      )}
      Input mode
    </button>
  )
}
