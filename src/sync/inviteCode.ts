/**
 * Guest link passwords, made and checked without Firebase, so tests can use them too.
 *
 * A password is 16 random characters from Crockford's base-32 alphabet (80 bits), made in the
 * owner's browser and shown to them once. Only SHA-256(salt + ':' + password) is stored, in a
 * document no one can read; firestore.rules recomputes it with hashing.sha256() each time a guest
 * joins from a device. The password itself is never logged, kept, or put in a link.
 *
 * Nothing here may call console.* (eslint enforces it), so a password can't end up in a log.
 */

/** Crockford's base 32: no I, L, O or U, so nothing reads as another letter or a word. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const CODE_LENGTH = 16
/** What firestore.rules accepts as a password: keep the two in step. */
export const CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{16}$/

/** A new password. 256 is a multiple of 32, so every character is equally likely. */
export function generateInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('')
}

/** A password in groups of four, to read out or copy: 7KQ4-MZ2X-9TRB-WH6F. */
export function formatInviteCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code
}

/**
 * A password as someone typed it, in the form it was made in: case, spaces and dashes don't
 * matter, and letters that look like digits count as those digits. Null if it can't be one.
 */
export function normalizeInviteCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return CODE_PATTERN.test(code) ? code : null
}

/** A random salt for one invite: 16 bytes, as 22 URL-safe base-64 characters. */
export function newSalt(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** SHA-256 of the salt, a colon and the password, as firestore.rules computes it. */
export async function hashInviteCode(salt: string, code: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${code}`))
  return new Uint8Array(digest)
}

/**
 * The link part of an invite: `/join#<deckId>.<inviteId>`. After the #, so it never reaches a
 * server or a Referer header. The password is never part of it.
 */
export function inviteFragment(deckId: string, inviteId: string): string {
  return `#${deckId}.${inviteId}`
}

/** A deck's guest link, on this site. */
export function guestLink(deckId: string, inviteId: string): string {
  return `${location.origin}/join${inviteFragment(deckId, inviteId)}`
}

export function parseInviteFragment(hash: string): { deckId: string; inviteId: string } | null {
  const match = /^#([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{1,64})$/.exec(hash)
  return match ? { deckId: match[1], inviteId: match[2] } : null
}
