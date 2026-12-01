import { useEffect, useRef } from 'react'
import { useStage } from '../stage/focusStore'
import { unitPx } from '../viewport'

/**
 * On the Red & Green backdrop, snow settles on what sits in front of the stage. A frosted text box
 * catches it along its top, a clear one on the letters themselves, and the tools along the top of
 * each toolbar. Nothing settles on the brain: flakes just pass in front of it.
 *
 * It is drawn on a 2D canvas over the text and tools, which lets every press through. A light
 * sprinkle of flakes falls in front, and each one that lands adds a little; a slow steady fall
 * fills in the rest, so given a few minutes everything wears a soft white cap.
 *
 * Everything is drawn in the canvas's own frame, measured from the canvas itself. On a phone or
 * tablet the window's inner size follows the pinch zoom and the on-screen keyboard, while the
 * canvas, the text and the tools stay put, so sizing from the window would stretch the snow away
 * from what it sits on.
 */

/** Width of one column of settled snow, in CSS pixels. */
const BIN = 2
/** Seconds for a surface to fill to its deepest. */
const FILL_SECONDS = 150
/** Seconds for the snow to fade in or melt away when the backdrop changes. */
const FADE_SECONDS = 1.2
/** Foreground flakes on a 1920 × 1080 screen; scaled by area. */
const FLAKES_PER_HD = 44

interface Surface {
  /** Settled snow is kept under this key across measurements. */
  key: string
  /** The element the surface moves with. Positions are stored relative to its box. */
  owner: Element
  /** The text box it belongs to, if any, so typing in it can melt the snow. */
  box: HTMLElement | null
  x: number
  y: number
  w: number
  /** Deepest the snow gets here. */
  cap: number
  bins: Float32Array
  /** A little unevenness per column, so the fall doesn't fill flat. */
  grain: Float32Array
}

interface Flake {
  x: number
  y: number
  speed: number
  size: number
  alpha: number
  phase: number
  sway: number
  spin: number
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

interface Placed {
  left: number
  top: number
  opacity: number
  melting: boolean
}

const metricCache = new Map<string, number>()
let metricContext: CanvasRenderingContext2D | null = null

/** How far below the top of a character's content box its ink begins. */
function inkDrop(font: string, ch: string, boxHeight: number) {
  const key = `${font}|${ch}`
  const known = metricCache.get(key)
  if (known !== undefined) return known
  metricContext ??= document.createElement('canvas').getContext('2d')
  let drop = boxHeight * 0.2
  if (metricContext) {
    metricContext.font = font
    const m = metricContext.measureText(ch)
    if (Number.isFinite(m.fontBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxAscent)) {
      drop = Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent)
    }
  }
  metricCache.set(key, drop)
  return drop
}

function fontOf(style: CSSStyleDeclaration) {
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
}

function makeSurface(
  key: string,
  owner: Element,
  box: HTMLElement | null,
  x: number,
  y: number,
  w: number,
  cap: number,
): Surface {
  const count = Math.max(2, Math.round(w / BIN))
  const grain = new Float32Array(count)
  for (let i = 0; i < count; i++) grain[i] = 0.55 + 0.9 * Math.random()
  return { key, owner, box, x, y, w, cap, bins: new Float32Array(count), grain }
}

/** Keeps a surface's settled snow when it is measured again, stretched to its new width. */
function carryOver(next: Surface, previous: Surface | undefined) {
  if (!previous) return
  const from = previous.bins
  const to = next.bins
  for (let i = 0; i < to.length; i++) {
    const at = ((i + 0.5) / to.length) * from.length - 0.5
    const lo = Math.max(0, Math.floor(at))
    const hi = Math.min(from.length - 1, lo + 1)
    const t = Math.min(1, Math.max(0, at - lo))
    to[i] = Math.min(next.cap, from[lo] * (1 - t) + from[hi] * t)
  }
  if (previous.grain.length === next.grain.length) next.grain = previous.grain
}

/** Where snow can land right now: text boxes (by their look) and the toolbars. */
function measure(previous: Map<string, Surface>, texts: Map<string, string>): Surface[] {
  const surfaces: Surface[] = []
  const u = unitPx()

  for (const box of document.querySelectorAll<HTMLElement>('.text-layer .tb[data-box-id]')) {
    const id = box.dataset.boxId!
    // A box holds the text it shows and, hidden until it is typed in, an editable copy.
    const text = [...box.querySelectorAll<HTMLElement>('.tb-text')].find((t) => t.getClientRects().length > 0)
    if (!text) continue
    const boxRect = box.getBoundingClientRect()
    if (boxRect.width === 0) continue

    if (box.dataset.look === 'frosted') {
      // The frosted panel is the shelf: snow along its top, short of the rounded corners.
      const radius = parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0
      const inset = radius * 0.45
      const key = `${id}:panel`
      const surface = makeSurface(
        key,
        box,
        box,
        inset,
        0,
        boxRect.width - inset * 2,
        Math.min(14, Math.max(6, u * 1.1)),
      )
      carryOver(surface, previous.get(key))
      surfaces.push(surface)
      continue
    }

    // A clear box: snow sits on the letters. New words start bare.
    const content = text.textContent ?? ''
    const changed = texts.get(id) !== content
    texts.set(id, content)
    const origin = text.getBoundingClientRect()
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let index = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.nodeValue ?? ''
      const parent = node.parentElement
      if (!parent || value.length === 0) continue
      const style = getComputedStyle(parent)
      const font = fontOf(style)
      const size = parseFloat(style.fontSize) || 13
      for (let i = 0; i < value.length; i++, index++) {
        const code = value.charCodeAt(i)
        const pair = code >= 0xd800 && code <= 0xdbff && i + 1 < value.length
        const ch = value.slice(i, pair ? i + 2 : i + 1)
        if (pair) i++
        if (/\s/.test(ch)) continue
        range.setStart(node, pair ? i - 1 : i)
        range.setEnd(node, i + 1)
        const rect = range.getClientRects()[0]
        if (!rect || rect.width < 1) continue
        const key = `${id}:${index}`
        const surface = makeSurface(
          key,
          text,
          box,
          rect.left - origin.left,
          rect.top + inkDrop(font, ch, rect.height) - origin.top,
          rect.width,
          Math.max(2, size * 0.2),
        )
        if (!changed) carryOver(surface, previous.get(key))
        surfaces.push(surface)
      }
    }
  }

  document.querySelectorAll<HTMLElement>('.toolbar-dock .toolbar').forEach((bar, i) => {
    const rect = bar.getBoundingClientRect()
    if (rect.width === 0) return
    const radius = parseFloat(getComputedStyle(bar).borderTopLeftRadius) || 0
    const inset = radius * 0.45
    // Keyed by which row it is, so folding the tools never hands one row's snow to another.
    const key = `toolbar:${bar.getAttribute('aria-label') ?? i}`
    // Rows sit 8 px apart, so snow on a lower row stops short of the one above.
    const surface = makeSurface(key, bar, null, inset, 0, rect.width - inset * 2, 7)
    carryOver(surface, previous.get(key))
    surfaces.push(surface)
  })

  return surfaces
}

/** A six-armed flake, drawn once and stamped for every foreground flake. */
function makeFlakeSprite() {
  const size = 48
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const c = size / 2
  const r = size * 0.42
  ctx.translate(c, c)
  ctx.strokeStyle = 'rgba(245, 249, 255, 1)'
  ctx.lineCap = 'round'
  ctx.shadowColor = 'rgba(255, 255, 255, 0.8)'
  ctx.shadowBlur = 3
  for (let arm = 0; arm < 6; arm++) {
    ctx.save()
    ctx.rotate((arm * Math.PI) / 3)
    ctx.lineWidth = size * 0.07
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(r, 0)
    ctx.stroke()
    ctx.lineWidth = size * 0.055
    for (const [at, length] of [
      [0.5, 0.32],
      [0.78, 0.18],
    ]) {
      for (const side of [1, -1]) {
        ctx.beginPath()
        ctx.moveTo(r * at, 0)
        ctx.lineTo(r * at + r * length * 0.5, side * r * length * 0.866)
        ctx.stroke()
      }
    }
    ctx.restore()
  }
  return canvas
}

function newFlake(width: number, height: number, anywhere: boolean): Flake {
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -12 - Math.random() * 40,
    speed: 28 + Math.random() * 34,
    size: 5 + Math.random() * 5,
    alpha: 0.5 + Math.random() * 0.35,
    phase: Math.random() * Math.PI * 2,
    sway: 6 + Math.random() * 12,
    spin: (Math.random() - 0.5) * 1.2,
  }
}

/** Opacity of an element, including the fades of the boxes and slides around it. */
function shownOpacity(element: Element) {
  if (element.checkVisibility && !element.checkVisibility({ visibilityProperty: true })) return 0
  let opacity = 1
  for (let at: Element | null = element; at && at !== document.body; at = at.parentElement) {
    opacity *= parseFloat(getComputedStyle(at).opacity) || 0
    if (opacity < 0.01) return 0
    if (at.classList.contains('text-layer') || at.classList.contains('toolbar-dock')) break
  }
  return opacity
}

/** Draws one surface's snow into a path: a soft mound over its columns, resting on the surface. */
function traceCap(path: Path2D, s: Surface, at: Placed, scale: number) {
  const n = s.bins.length
  const step = s.w / n
  const left = at.left + s.x
  const base = at.top + s.y
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, s.bins[i])
  if (peak * scale < 0.35) return
  // The ends round off, so a cap never shows a hard square edge.
  const edge = Math.min(n / 2, 1.6)
  const heightAt = (i: number) => {
    const fromEdge = Math.min(i + 0.5, n - i - 0.5)
    return s.bins[i] * scale * Math.sqrt(Math.min(1, fromEdge / edge))
  }
  // A cap overlaps the top of what it sits on a little, so no gap shows between them.
  const sink = Math.min(s.cap > 5 ? 2 : 1, peak * scale * 0.35)
  path.moveTo(left - 0.5, base + sink)
  path.lineTo(left - 0.5, base)
  let prevX = left
  let prevY = base - heightAt(0)
  path.lineTo(prevX, prevY)
  for (let i = 1; i < n; i++) {
    const x = left + (i + 0.5) * step
    const y = base - heightAt(i)
    path.quadraticCurveTo(prevX, prevY, (prevX + x) / 2, (prevY + y) / 2)
    prevX = x
    prevY = y
  }
  path.quadraticCurveTo(prevX, prevY, left + s.w, base)
  path.lineTo(left + s.w + 0.5, base)
  path.lineTo(left + s.w + 0.5, base + sink)
  path.closePath()
}

export function SnowCover() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const calm = matchMedia('(prefers-reduced-motion: reduce)')
    const sprite = makeFlakeSprite()
    let surfaces: Surface[] = []
    const texts = new Map<string, string>()
    const flakes: Flake[] = []
    // The canvas's own box, in the same client coordinates as everything snow sits on.
    let originX = 0
    let originY = 0
    let width = 0
    let height = 0
    let presence = 0
    let frame = 0
    let running = false
    let last = performance.now()
    let measureTimer = 0

    const fit = () => {
      const ratio = Math.min(devicePixelRatio || 1, 2)
      const box = canvas.getBoundingClientRect()
      originX = box.left
      originY = box.top
      width = box.width
      height = box.height
      canvas.width = Math.max(1, Math.round(width * ratio))
      canvas.height = Math.max(1, Math.round(height * ratio))
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      const want = Math.round(Math.min(70, Math.max(18, (FLAKES_PER_HD * width * height) / (1920 * 1080))))
      while (flakes.length < want) flakes.push(newFlake(width, height, true))
      flakes.length = want
    }

    // A box or a toolbar can change size with nothing else in the page changing.
    const watched = new Set<Element>()
    const sizes = new ResizeObserver(() => soon())

    const remeasure = () => {
      if (!running) return
      const byKey = new Map(surfaces.map((s) => [s.key, s]))
      surfaces = measure(byKey, texts)
      const owners = new Set(surfaces.map((s) => s.box ?? s.owner))
      for (const element of watched) {
        if (owners.has(element)) continue
        sizes.unobserve(element)
        watched.delete(element)
      }
      for (const element of owners) {
        if (watched.has(element)) continue
        sizes.observe(element)
        watched.add(element)
      }
    }
    const soon = () => {
      clearTimeout(measureTimer)
      measureTimer = window.setTimeout(remeasure, 120)
    }

    fit()
    const observer = new MutationObserver(soon)
    observer.observe(document.getElementById('root') ?? document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-look', 'data-style', 'data-size', 'data-mixed', 'data-editing', 'class'],
    })
    const onResize = () => {
      fit()
      soon()
    }
    addEventListener('resize', onResize)
    visualViewport?.addEventListener('resize', onResize)
    visualViewport?.addEventListener('scroll', onResize)
    const canvasSize = new ResizeObserver(onResize)
    canvasSize.observe(canvas)
    // A finger lifting ends a drag, and a fold or a slide change ends in a transition: look again
    // right away rather than waiting for the next sweep.
    const settled = ['pointerup', 'pointercancel', 'transitionend', 'animationend'] as const
    for (const type of settled) document.addEventListener(type, soon, { capture: true, passive: true })
    document.fonts?.ready.then(soon).catch(() => {})
    // Box widths and the tools can change without any of the above, so look again now and then.
    const sweep = window.setInterval(remeasure, 1500)

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const stillFestive = useStage.getState().backdrop === 'festive'
      presence = Math.min(1, Math.max(0, presence + (stillFestive ? dt : -dt) / FADE_SECONDS))
      if (!stillFestive && presence === 0) {
        // Melted away: forget it all and rest until the backdrop comes back.
        ctx.clearRect(0, 0, width, height)
        surfaces = []
        texts.clear()
        running = false
        return
      }
      frame = requestAnimationFrame(tick)
      if (document.hidden) return

      // Some phones move or resize the canvas without an event, as their browser bars slide away.
      const box = canvas.getBoundingClientRect()
      if (Math.abs(box.width - width) > 0.5 || Math.abs(box.height - height) > 0.5) fit()
      originX = box.left
      originY = box.top

      // Where each owner is this frame, so snow rides along with a dragged box or toolbar.
      const placed = new Map<Element, Placed>()
      const place = (s: Surface) => {
        let at = placed.get(s.owner)
        if (!at) {
          const rect = s.owner.getBoundingClientRect()
          const onCanvas =
            rect.width > 0 &&
            rect.right > originX &&
            rect.left < originX + width &&
            rect.bottom > originY &&
            rect.top < originY + height
          at = {
            left: rect.left - originX,
            top: rect.top - originY,
            opacity: s.owner.isConnected && onCanvas ? shownOpacity(s.owner) : 0,
            melting: s.box?.hasAttribute('data-editing') ?? false,
          }
          placed.set(s.owner, at)
        }
        return at
      }

      // The steady fall, and melting where someone is typing.
      for (const s of surfaces) {
        const at = place(s)
        const bins = s.bins
        if (at.melting) {
          const keep = Math.exp(-dt * 4)
          for (let i = 0; i < bins.length; i++) bins[i] *= keep
          continue
        }
        if (!stillFestive || at.opacity < 0.5) continue
        const rate = (s.cap / FILL_SECONDS) * dt
        for (let i = 0; i < bins.length; i++) {
          bins[i] = Math.min(s.cap, bins[i] + rate * s.grain[i] * (1 - (0.5 * bins[i]) / s.cap))
        }
      }

      ctx.clearRect(0, 0, width, height)

      // The tools sit in front of the text. Text they cover catches no snow and shows none, or the
      // snow would seem to rest on the tools where there are no letters.
      const covers: Box[] = []
      for (const bar of document.querySelectorAll('.toolbar-dock .toolbar')) {
        const rect = bar.getBoundingClientRect()
        if (rect.width === 0) continue
        covers.push({
          left: rect.left - originX,
          top: rect.top - originY,
          right: rect.right - originX,
          bottom: rect.bottom - originY,
        })
      }
      const covered = (x: number, y: number) =>
        covers.some((c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom)

      // Foreground flakes: each that lands on a surface adds a little mound there.
      if (!calm.matches) {
        const time = now / 1000
        for (const f of flakes) {
          const before = f.y
          f.y += f.speed * dt
          const x = f.x + Math.sin(time * 0.9 + f.phase) * f.sway
          let landed = false
          if (stillFestive) {
            for (const s of surfaces) {
              const at = place(s)
              if (at.melting || at.opacity < 0.5) continue
              const left = at.left + s.x
              if (x < left || x >= left + s.w) continue
              const i = Math.min(s.bins.length - 1, Math.floor(((x - left) / s.w) * s.bins.length))
              const top = at.top + s.y - s.bins[i]
              if (before < top && f.y >= top) {
                if (s.box && covered(x, top)) continue
                const bins = s.bins
                for (let k = -3; k <= 3; k++) {
                  const j = i + k
                  if (j < 0 || j >= bins.length) continue
                  bins[j] = Math.min(s.cap, bins[j] + 0.45 * Math.exp(-(k * k) / 3))
                }
                landed = true
                break
              }
            }
          }
          if (landed || f.y > height + 12) {
            Object.assign(f, newFlake(width, height, false))
            continue
          }
          ctx.save()
          ctx.globalAlpha = f.alpha * presence
          ctx.translate(x, f.y)
          ctx.rotate(f.phase + time * f.spin)
          ctx.drawImage(sprite, -f.size / 2, -f.size / 2, f.size, f.size)
          ctx.restore()
        }
      }

      // Settled snow: a faint cool shadow under a white cap, faded with whatever it sits on.
      const groups = new Map<Element, Path2D>()
      const onText = new Set<Element>()
      for (const s of surfaces) {
        const at = place(s)
        if (at.opacity < 0.02) continue
        let path = groups.get(s.owner)
        if (!path) groups.set(s.owner, (path = new Path2D()))
        if (s.box) onText.add(s.owner)
        traceCap(path, s, at, presence)
      }
      let outsideTools: Path2D | null = null
      if (covers.length > 0) {
        outsideTools = new Path2D()
        outsideTools.rect(0, 0, width, height)
        for (const c of covers) outsideTools.rect(c.left, c.top, c.right - c.left, c.bottom - c.top)
      }
      for (const [owner, path] of groups) {
        const opacity = placed.get(owner)!.opacity
        const clipped = outsideTools !== null && onText.has(owner)
        if (clipped) {
          ctx.save()
          ctx.clip(outsideTools!, 'evenodd')
        }
        ctx.save()
        // Pale, so it reads as shading in the snow rather than a dark seam under it.
        ctx.globalAlpha = opacity * 0.5
        ctx.translate(0, 0.75)
        ctx.fillStyle = 'rgb(196 212 238)'
        ctx.fill(path)
        ctx.restore()
        ctx.globalAlpha = opacity * 0.96
        ctx.fillStyle = 'rgb(250 252 255)'
        ctx.fill(path)
        if (clipped) ctx.restore()
      }
      ctx.globalAlpha = 1
    }

    // Runs while the backdrop is Red & Green, and on after it changes until the snow has melted.
    const start = () => {
      if (running || useStage.getState().backdrop !== 'festive') return
      running = true
      last = performance.now()
      remeasure()
      frame = requestAnimationFrame(tick)
    }
    start()
    const unsubscribe = useStage.subscribe(start)

    return () => {
      unsubscribe()
      observer.disconnect()
      sizes.disconnect()
      canvasSize.disconnect()
      removeEventListener('resize', onResize)
      visualViewport?.removeEventListener('resize', onResize)
      visualViewport?.removeEventListener('scroll', onResize)
      for (const type of settled) document.removeEventListener(type, soon, { capture: true })
      clearInterval(sweep)
      clearTimeout(measureTimer)
      cancelAnimationFrame(frame)
      running = false
    }
  }, [])

  return <canvas ref={canvasRef} className="snow-cover" aria-hidden="true" />
}
