import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { noteToolbarPress } from '../TextBox'
import { Icon, type Option } from './parts'

/** Only one menu is open at a time: opening one closes the last. */
let closeOpenMenu: (() => void) | null = null

interface ToolMenuProps<T extends string> {
  /** What the tool sets, shown on its button: "Backdrop". */
  label: string
  /** Read out and shown as a tooltip: "Background on this slide". */
  description: string
  /** Undefined when none of the options is on, as for a mix of text sizes. */
  value: T | undefined
  options: (Option<T> & { hint?: string })[]
  onChange: (value: T) => void
  /** How an option looks in the menu. Its label by default. */
  renderOption?: (option: Option<T>) => ReactNode
  /** How the chosen option shows on the button. Its label by default. */
  renderValue?: (option: Option<T> | undefined) => ReactNode
  disabled?: boolean
  /**
   * Makes it a menu of actions rather than a choice: the button shows this instead of the label and
   * the chosen option, and no option is ever checked.
   */
  trigger?: ReactNode
}

/**
 * One toolbar button that opens a small menu of choices, so a tool with several options takes the
 * room of one. The menu is drawn on top of the page, outside the toolbar, so a toolbar that scrolls
 * sideways on a phone does not cut it off. It opens above the button, or below if there is no room.
 */
export function ToolMenu<T extends string>({
  label,
  description,
  value,
  options,
  onChange,
  renderOption = (option) => option.label,
  renderValue = (option) => option?.label ?? 'Mixed',
  disabled,
  trigger,
}: ToolMenuProps<T>) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  /** Opened with Enter or Space, so focus goes into the menu. A tap leaves it in the text box. */
  const byKeyboard = useRef(false)
  const chosen = options.find((option) => option.value === value)

  const close = () => setOpen(false)

  useEffect(() => {
    if (!open) return
    closeOpenMenu?.()
    closeOpenMenu = close
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node
      if (menu.current?.contains(target) || button.current?.contains(target)) return
      close()
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
      button.current?.focus()
    }
    // The menu would be left floating where the button was.
    const onMove = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close()
    }
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', close)
    return () => {
      if (closeOpenMenu === close) closeOpenMenu = null
      window.removeEventListener('pointerdown', onPress, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  // Placed once its size is known: centred over the button, inside the screen.
  useLayoutEffect(() => {
    const anchor = button.current?.getBoundingClientRect()
    const box = menu.current?.getBoundingClientRect()
    if (!open || !anchor || !box || !menu.current) return
    const margin = 8
    const width = document.documentElement.clientWidth
    const left = Math.min(Math.max(margin, anchor.left + anchor.width / 2 - box.width / 2), width - box.width - margin)
    const above = anchor.top - box.height - 6
    const top = above >= margin ? above : anchor.bottom + 6
    Object.assign(menu.current.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' })
    // Keyboard users land on the chosen option.
    if (!byKeyboard.current) return
    const current = menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
    ;(current ?? menu.current?.querySelector<HTMLButtonElement>('button'))?.focus({ preventScroll: true })
  }, [open])

  const choose = (next: T) => {
    onChange(next)
    close()
  }

  // Arrow keys move through the options, as in any menu.
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={trigger ? 'tool-add' : 'tool-menu-button'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={trigger ? description : `${description}: ${chosen?.label ?? 'mixed'}`}
        title={description}
        disabled={disabled}
        onClick={(event) => {
          byKeyboard.current = event.detail === 0
          setOpen((was) => !was)
        }}
      >
        {trigger ?? (
          <>
            <span className="tool-label">{label}</span>
            <span className="tool-menu-value">{renderValue(chosen)}</span>
          </>
        )}
        <Icon d="M5 6.5l3 3 3-3" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="tool-menu"
            role="menu"
            aria-label={description}
            data-keeps-typing
            style={{ visibility: 'hidden', left: 0, top: 0 }}
            // Choosing must not take focus from a box being typed in, just like the toolbar.
            onPointerDownCapture={noteToolbarPress}
            onMouseDown={(event) => event.preventDefault()}
            onKeyDown={onMenuKey}
          >
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                role={trigger ? 'menuitem' : 'menuitemradio'}
                aria-checked={trigger ? undefined : option.value === value}
                title={option.hint}
                onClick={() => choose(option.value)}
              >
                <span className="tool-menu-check" aria-hidden="true">
                  {option.value === value && <Icon d="M3.5 8.5l3 3 6-7" />}
                </span>
                {renderOption(option)}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
