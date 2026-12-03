import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface PopMenuItem {
  label: string
  onSelect: () => void
  disabled?: boolean
  /** Shown in the warm red the design uses for its accents: Delete. */
  danger?: boolean
}

/** Only one menu is open at a time: opening one closes the last. */
let closeOpenMenu: (() => void) | null = null

/**
 * A button that opens a small glass menu, as for a deck's Rename, Share, Export, Duplicate and
 * Delete. The menu is drawn on top of the page, so the decks panel, which clips its own contents
 * for its collapse animation, does not cut it off. It opens below the button, or above if there is
 * no room, and lines up with the button's right edge.
 */
export function PopMenu({
  label,
  heading,
  items,
  className,
  children,
}: {
  /** Read out for the button: "More for Human Brain". */
  label: string
  /** A quiet line at the top of the menu, such as the signed-in address. */
  heading?: string
  items: PopMenuItem[]
  className: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const byKeyboard = useRef(false)

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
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

  useLayoutEffect(() => {
    const anchor = button.current?.getBoundingClientRect()
    const box = menu.current?.getBoundingClientRect()
    if (!open || !anchor || !box || !menu.current) return
    const margin = 8
    const width = document.documentElement.clientWidth
    const height = document.documentElement.clientHeight
    const left = Math.min(Math.max(margin, anchor.right - box.width), width - box.width - margin)
    const below = anchor.bottom + 6
    const top = below + box.height <= height - margin ? below : Math.max(margin, anchor.top - box.height - 6)
    Object.assign(menu.current.style, { left: `${left}px`, top: `${top}px`, visibility: 'visible' })
    if (byKeyboard.current) menu.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [open])

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        // A press here is never the start of a swipe on the deck's name.
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          byKeyboard.current = event.detail === 0
          setOpen((was) => !was)
        }}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            className="pop-menu"
            role="menu"
            aria-label={label}
            style={{ visibility: 'hidden', left: 0, top: 0 }}
            onKeyDown={onMenuKey}
          >
            {heading && <div className="pop-menu-heading">{heading}</div>}
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                data-danger={item.danger || undefined}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
