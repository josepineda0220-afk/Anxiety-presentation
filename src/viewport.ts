/**
 * Sizes of the layout viewport, which the fixed text layer, the tools and the snow all cover.
 *
 * `window.innerWidth` and `innerHeight` follow the visual viewport instead: on a phone or tablet
 * they shrink while the page is pinch-zoomed or the on-screen keyboard is open. Anything that
 * converts between pixels and the layout must use these, or it drifts on touch screens.
 */
export function layoutViewport() {
  const { clientWidth: width, clientHeight: height } = document.documentElement
  return { width, height }
}

/** Pixels in one stage unit: 1% of the width of a 16:9 frame fitted in the screen. Matches --u in deck.css. */
export function unitPx() {
  const { width, height } = layoutViewport()
  return Math.min(width, (height * 16) / 9) / 100
}
