import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useDeck } from '../deck/deckStore'
import type { OnlinePerson } from '../sync/presence'
import { useSession } from '../sync/session'
import { loadPresence } from './cloud'

/** Height of one row of the wheel, in pixels. */
const ROW = 34
const ROLE_LABEL = { owner: 'owner', editor: 'editor', guest: 'guest' } as const

/**
 * Who else has the deck open, for its members. Keeps this member's own presence while the deck is
 * open (see sync/presence.ts), and returns the others.
 */
function useOnlineOthers(): OnlinePerson[] {
  const deckId = useSession((s) => (s.deckStatus === 'ready' && !s.card?.trashed ? s.deckId : null))
  const role = useSession((s) => s.role)
  const uid = useSession((s) => s.user?.uid)
  const [people, setPeople] = useState<OnlinePerson[]>([])

  useEffect(() => {
    if (!deckId || !uid || role === 'viewer') return
    let stop = () => {}
    let stopped = false
    void loadPresence().then(({ watchPresence }) => {
      if (!stopped) stop = watchPresence(deckId, role, setPeople)
    })
    return () => {
      stopped = true
      stop()
      setPeople([])
    }
  }, [deckId, role, uid])

  return people
}

/**
 * On the right edge while editing: the other people who have this deck open, on a wheel like the
 * iPhone's time picker. The row in the middle sits in a highlight; rows above and below tilt away and
 * fade. Hidden when nobody else is here.
 */
export function OnlineNow() {
  const people = useOnlineOthers()
  const editing = useDeck((s) => s.inputMode)
  return (
    <AnimatePresence>
      {editing && people.length > 0 && (
        <motion.aside
          key="online"
          className="online-now"
          aria-label="Online now"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="online-now-header">
            <span className="online-now-dot" aria-hidden="true" />
            Online
            <span className="online-now-count">{people.length}</span>
          </div>
          <Wheel people={people} />
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

function Wheel({ people }: { people: OnlinePerson[] }) {
  const scroller = useRef<HTMLDivElement>(null)
  // One row alone, three for two people, and five once there are more, so every row can reach the middle.
  const rows = Math.min(5, people.length * 2 - 1)
  const pad = ((rows - 1) / 2) * ROW

  // Tilts and fades each row by how far it is from the middle, as a drum would show it.
  const shape = () => {
    const el = scroller.current
    if (!el) return
    const middle = el.scrollTop + el.clientHeight / 2
    for (const row of el.querySelectorAll<HTMLElement>('.online-now-row')) {
      const off = (row.offsetTop + ROW / 2 - middle) / ROW
      const far = Math.min(Math.abs(off), 2.6)
      row.style.transform = `perspective(260px) rotateX(${-off * 22}deg) scale(${1 - far * 0.07})`
      row.style.opacity = String(Math.max(0.12, 1 - far * 0.36))
      row.toggleAttribute('data-centre', Math.abs(off) < 0.5)
    }
  }

  useLayoutEffect(shape, [people, rows])

  const centre = (index: number) => scroller.current?.scrollTo({ top: index * ROW, behavior: 'smooth' })

  return (
    <div className="online-now-wheel" style={{ height: rows * ROW }}>
      <div className="online-now-pill" aria-hidden="true" style={{ top: pad, height: ROW }} />
      <div
        ref={scroller}
        className="online-now-scroller"
        data-fade={rows > 1 || undefined}
        tabIndex={rows > 1 ? 0 : -1}
        onScroll={() => requestAnimationFrame(shape)}
      >
        <ul role="list" style={{ paddingBlock: pad }}>
          {people.map((person, index) => (
            <li
              key={person.uid}
              className="online-now-row"
              style={{ height: ROW }}
              title={`${person.name} (${ROLE_LABEL[person.role]})`}
              onClick={() => centre(index)}
            >
              <span className="online-now-name">{person.name}</span>
              <span className="online-now-role">{ROLE_LABEL[person.role]}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
