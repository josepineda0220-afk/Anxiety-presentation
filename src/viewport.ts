/**
 * Sizes of the layout viewport, which the fixed text layer, the tools and the snow all cover.
 *
 * `window.innerWidth` and `innerHeight` follow the visual viewport instead: on a phone or tablet
 * they shrink while the page is pinch-zoomed or the on-screen keyboard is open. Anything that
 * converts between pixels and the layout must use these, or it drifts on touch screens.
 *
 * The size is read from a hidden element fixed to the whole screen, exactly like the text layer,
 * rather than from `document.documentElement`. On iPhone Safari the two differ while the browser
 * bars are shown or hidden, and only the fixed box is the one text boxes are positioned in.
 */

let probe: HTMLDivElement | null = null

function fixedProbe(): HTMLDivElement | null {
  if (probe?.isConnected) return probe
  if (typeof document === 'undefined' || !document.body) return null
  probe = document.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;contain:strict'
  document.body.appendChild(probe)
  return probe
}

export function layoutViewport() {
  const box = fixedProbe()
  if (box && box.clientWidth > 0 && box.clientHeight > 0) return { width: box.clientWidth, height: box.clientHeight }
  const { clientWidth: width, clientHeight: height } = document.documentElement
  return { width, height }
}

/** Pixels in one stage unit: 1% of the width of a 16:9 frame fitted in the screen. Sets --u in deck.css. */
export function unitPx() {
  const { width, height } = layoutViewport()
  return Math.min(width, (height * 16) / 9) / 100
}

/**
 * The kind of device, from the shape of its whole screen (not the window, which browser bars and
 * split view change):
 *
 * - `slab`: an ordinary phone, long and narrow (about 2:1 or more).
 * - `fold`: a folding phone such as iPhone Duo, whose screens are both nearly square (about 1.4:1)
 *   and smaller than a tablet's. `cover` is its outside screen, `open` the large inside one.
 * - `tablet`: an iPad or other tablet.
 * - `desktop`: anything driven by a mouse or trackpad.
 */
export type FormFactor = 'slab' | 'fold' | 'tablet' | 'desktop'

/** A screen this narrow, in CSS pixels, on its short side, is a phone's. The smallest iPad is 744. */
const PHONE_SHORT_SIDE = 700
/** Slab phones are 16:9 (1.78) or longer; folding phones' screens are far squarer. */
const SLAB_RATIO = 1.7
/** A folding phone's outside screen is phone-sized; open, it is nearly a small tablet. */
const FOLD_COVER_SHORT_SIDE = 560

export function formFactor(
  screenSize: { width: number; height: number },
  coarse: boolean,
): { form: FormFactor; fold?: 'cover' | 'open' } {
  if (!coarse) return { form: 'desktop' }
  const short = Math.min(screenSize.width, screenSize.height)
  const long = Math.max(screenSize.width, screenSize.height)
  if (!(short > 0) || short >= PHONE_SHORT_SIDE) return { form: 'tablet' }
  if (long / short >= SLAB_RATIO) return { form: 'slab' }
  return { form: 'fold', fold: short < FOLD_COVER_SHORT_SIDE ? 'cover' : 'open' }
}

/**
 * Whether each row of tools should scroll sideways in one line, rather than wrap onto more lines.
 * Slab phones and the outside screen of a folding phone have no room for wrapped rows over the
 * slide, nor does any window under 600 pixels wide or tall: a folding phone open and held sideways,
 * or a split-view window on a tablet. Open and upright, a folding phone wraps them like an iPad.
 */
export function toolsScroll(
  device: ReturnType<typeof formFactor>,
  windowSize: { width: number; height: number },
): boolean {
  if (device.form === 'desktop') return false
  return device.form === 'slab' || device.fold === 'cover' || windowSize.width < 600 || windowSize.height < 600
}

/**
 * Keeps the CSS stage unit (--u) equal to unitPx(), so text drawn by CSS and the sizes worked out in
 * script always agree. CSS alone would use `vh`, which on iPhone Safari is the height with the browser
 * bars hidden: boxes would then resize and move by the wrong amount under a finger.
 *
 * Also marks the root element with the kind of device (`data-form`, `data-fold`) and whether the tools
 * scroll (`data-tools`), for deck.css and app.css. Folding or unfolding a phone updates them.
 */
export function watchViewport() {
  const box = fixedProbe()
  if (!box) return () => {}
  const root = document.documentElement
  const coarse = window.matchMedia('(pointer: coarse)')
  const update = () => {
    root.style.setProperty('--u', `${unitPx()}px`)
    const device = formFactor({ width: screen.width, height: screen.height }, coarse.matches)
    const tools = toolsScroll(device, layoutViewport()) ? 'scroll' : 'wrap'
    if (root.dataset.form !== device.form) root.dataset.form = device.form
    if (device.fold) {
      if (root.dataset.fold !== device.fold) root.dataset.fold = device.fold
    } else if (root.dataset.fold) delete root.dataset.fold
    if (root.dataset.tools !== tools) root.dataset.tools = tools
  }
  coarse.addEventListener('change', update)
  update()
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
  observer?.observe(box)
  window.addEventListener('resize', update)
  window.addEventListener('orientationchange', update)
  return () => {
    observer?.disconnect()
    coarse.removeEventListener('change', update)
    window.removeEventListener('resize', update)
    window.removeEventListener('orientationchange', update)
  }
}
