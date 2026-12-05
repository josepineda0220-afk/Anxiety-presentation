/**
 * Videos on slides are YouTube or Vimeo videos, played from those sites: nothing is uploaded. A box
 * keeps a short reference to the video rather than the link someone pasted, so the deck holds no
 * addresses of its own choosing and firestore.rules can check every reference with one pattern:
 *
 *   youtube:<11-character id>[@<start seconds>]
 *   vimeo:<number>[:<hash of an unlisted video>][@<start seconds>]
 *
 * No React or Firebase here, so tests can use it.
 */

/** What the rules accept as a box's video: keep the two in step. */
export const VIDEO_PATTERN = /^(youtube:[A-Za-z0-9_-]{11}|vimeo:[0-9]{1,12}(:[0-9a-f]{6,20})?)(@[0-9]{1,6})?$/

export interface VideoLink {
  /** What the box stores. */
  ref: string
  /** Its shape, width over height: portrait for a YouTube Short, otherwise widescreen. */
  aspect: number
}

const WIDESCREEN = 16 / 9
const PORTRAIT = 9 / 16

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
])

/** A start time as YouTube and Vimeo write it, "90", "90s", "1m30s" or "1h2m3s", in whole seconds. */
function seconds(value: string | null): number {
  if (!value) return 0
  if (/^\d+$/.test(value)) return Number(value)
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value)
  if (!match || !match[0]) return 0
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
}

const withStart = (ref: string, start: number) => (start > 0 && start < 1_000_000 ? `${ref}@${start}` : ref)

function youtube(url: URL): VideoLink | null {
  const host = url.hostname.toLowerCase()
  const path = url.pathname.split('/').filter(Boolean)
  let id: string | undefined
  let portrait = false
  if (host === 'youtu.be') id = path[0]
  else if (YOUTUBE_HOSTS.has(host)) {
    if (path[0] === 'watch') id = url.searchParams.get('v') ?? undefined
    else if (['embed', 'shorts', 'live', 'v'].includes(path[0])) {
      id = path[1]
      portrait = path[0] === 'shorts'
    }
  } else return null
  if (!id || !YOUTUBE_ID.test(id)) return null
  const start = seconds(url.searchParams.get('t') ?? url.searchParams.get('start'))
  return { ref: withStart(`youtube:${id}`, start), aspect: portrait ? PORTRAIT : WIDESCREEN }
}

function vimeo(url: URL): VideoLink | null {
  const host = url.hostname.toLowerCase()
  if (host !== 'vimeo.com' && host !== 'www.vimeo.com' && host !== 'player.vimeo.com') return null
  const path = url.pathname.split('/').filter(Boolean)
  // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/x/123, player.vimeo.com/video/123?h=abcdef
  const at = path.findIndex((part) => /^\d{1,12}$/.test(part))
  if (at < 0) return null
  const id = path[at]
  const hash = url.searchParams.get('h') ?? path[at + 1]
  const ref = hash && /^[0-9a-f]{6,20}$/.test(hash) ? `vimeo:${id}:${hash}` : `vimeo:${id}`
  const start = seconds(/^t=(.+)$/.exec(url.hash.slice(1))?.[1] ?? null)
  return { ref: withStart(ref, start), aspect: WIDESCREEN }
}

/** The video a pasted YouTube or Vimeo link points to, or null if it isn't one. */
export function parseVideoLink(text: string): VideoLink | null {
  const trimmed = text.trim()
  if (!trimmed || /\s/.test(trimmed)) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const link = youtube(url) ?? vimeo(url)
  return link && VIDEO_PATTERN.test(link.ref) ? link : null
}

/**
 * The address of a video's player, to show in a frame on the slide. YouTube's comes from its
 * privacy-enhanced domain, and Vimeo's asks not to track the viewer.
 */
export function videoPlayerUrl(ref: string, { autoplay }: { autoplay: boolean }): string | null {
  if (!VIDEO_PATTERN.test(ref)) return null
  const [video, start] = ref.split('@')
  const [site, id, hash] = video.split(':')
  if (site === 'youtube') {
    const query = new URLSearchParams({ rel: '0', playsinline: '1', autoplay: autoplay ? '1' : '0' })
    if (start) query.set('start', start)
    return `https://www.youtube-nocookie.com/embed/${id}?${query}`
  }
  const query = new URLSearchParams({ dnt: '1', autoplay: autoplay ? '1' : '0' })
  if (hash) query.set('h', hash)
  return `https://player.vimeo.com/video/${id}?${query}${start ? `#t=${start}s` : ''}`
}

/** The link to the video on its own site, for opening it there. */
export function videoPageUrl(ref: string): string | null {
  if (!VIDEO_PATTERN.test(ref)) return null
  const [video, start] = ref.split('@')
  const [site, id, hash] = video.split(':')
  if (site === 'youtube') return `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ''}`
  return `https://vimeo.com/${id}${hash ? `/${hash}` : ''}${start ? `#t=${start}s` : ''}`
}
