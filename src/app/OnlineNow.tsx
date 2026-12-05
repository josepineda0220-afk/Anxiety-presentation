import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useDeck } from '../deck/deckStore'
import { usePointerActive } from '../deck/usePointerActive'
import type { OnlinePerson } from '../sync/presence'
import { useSession } from '../sync/session'
import { loadPresence } from './cloud'

/** Height of one row of the wheel, in pixels: one initial and the space around it. */
const ROW = 38
const ROLE_LABEL = { owner: 'owner', editor: 'editor', guest: 'guest' } as const
/**
 * How long the wheel stays after the pointer last moved or the screen was last touched on this device,
 * or after someone joined or left.
 */
const IDLE_MS = 2500

/** The first letter of a name, as an avatar shows it: J for Jason. */
export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0]
  return first ? first.toLocaleUpperCase() : '?'
}

/** A steady colour for each person, so the same initial keeps the same circle. */
function hueOf(key: string): number {
  let hash = 0
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)!) % 360
  return hash
}

/**
 * Who else has the deck open, for everyone editing it. Keeps this person's own presence while the deck is
 * open (see sync/presence.ts), and returns the others.
 */
function useOnlineOthers(): OnlinePerson[] {
  const deckId = useSession((s) => (s.deckStatus === 'ready' && !s.card?.trashed ? s.deckId : null))
  const role = useSession((s) => s.role)
  const uid = useSession((s) => s.user?.uid)
  // A guest shows once they have given their name.
  const named = useSession((s) => !!s.user?.named)
  const [people, setPeople] = useState<OnlinePerson[]>([])

  useEffect(() => {
    if (!deckId || !uid || !named || role === 'viewer') return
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
  }, [deckId, role, uid, named])

  return people
}

/**
 * On the right edge while editing: the other people who have this deck open, as circles with their
 * initials on a wheel like the iPhone's time picker. The circle in the middle sits in a highlight;
 * the others shrink and fade the further they are from it. Like the deck bar, it shows while the
 * person at this device moves the pointer or touches the screen and fades away when they stop. The
 * one thing from other devices that brings it back is someone joining or leaving, for a moment, so
 * it's noticed; what others do in the deck never does. Hidden when nobody else is here.
 */
export function OnlineNow() {
  const people = useOnlineOthers()
  const editing = useDeck((s) => s.inputMode)
  const moving = usePointerActive(IDLE_MS)
  const joinedOrLeft = useRecentChange(people.map((p) => p.uid).join(' '))
  return (
    <AnimatePresence>
      {editing && people.length > 0 && (
        <motion.div
          key="online"
          className="online-now-place"
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 16 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        >
          <aside
            className="online-now"
            aria-label={`Online now: ${people.map((p) => `${p.name} (${ROLE_LABEL[p.role]})`).join(', ')}`}
            data-active={moving || joinedOrLeft || undefined}
          >
            <Wheel people={people} />
          </aside>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/**
 * True for a moment whenever `key` changes: here, whenever someone joins or leaves. Other changes
 * from other devices don't touch it.
 */
function useRecentChange(key: string): boolean {
  const [recent, setRecent] = useState<string | null>(null)
  useEffect(() => {
    if (!key) return
    const show = window.setTimeout(() => setRecent(key), 0)
    const hide = window.setTimeout(() => setRecent(null), IDLE_MS)
    return () => {
      window.clearTimeout(show)
      window.clearTimeout(hide)
    }
  }, [key])
  return recent !== null
}

function Wheel({ people }: { people: OnlinePerson[] }) {
  const scroller = useRef<HTMLDivElement>(null)
  // One circle alone, three rows for two people, and five once there are more, so every circle can
  // reach the middle.
  const rows = Math.min(5, people.length * 2 - 1)
  const pad = ((rows - 1) / 2) * ROW

  // Shrinks, tilts and fades each circle by how far it is from the middle, as a drum would show it.
  const shape = () => {
    const el = scroller.current
    if (!el) return
    const middle = el.scrollTop + el.clientHeight / 2
    for (const row of el.querySelectorAll<HTMLElement>('.online-now-row')) {
      const off = (row.offsetTop + ROW / 2 - middle) / ROW
      const far = Math.min(Math.abs(off), 2.5)
      row.style.transform = `perspective(200px) rotateX(${-off * 20}deg) scale(${1 - far * 0.14})`
      row.style.opacity = String(Math.max(0.08, 1 - far * 0.45))
      row.toggleAttribute('data-centre', Math.abs(off) < 0.5)
    }
  }

  useLayoutEffect(shape, [people, rows])
  // Open on the middle person, so there are circles above and below the highlight, and again each time
  // the wheel grows (people often arrive one by one); otherwise it stays where the viewer turned it.
  const middle = Math.floor((people.length - 1) / 2)
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = middle * ROW
    // Only when the number of rows changes, not on every arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  const centre = (index: number) => scroller.current?.scrollTo({ top: index * ROW, behavior: 'smooth' })

  return (
    <div className="online-now-wheel" style={{ height: rows * ROW }}>
      <div className="online-now-pill" aria-hidden="true" style={{ top: pad + (ROW - 36) / 2 }} />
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
              <span
                className="online-now-avatar"
                aria-hidden="true"
                style={{ '--hue': hueOf(person.role === 'guest' ? person.name : person.uid) } as CSSProperties}
              >
                {initialOf(person.name)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
