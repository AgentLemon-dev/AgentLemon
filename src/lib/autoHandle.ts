import { hasBlockedWord } from './blockedWords'

/**
 * A made-up username for someone who skips choosing one (README section 4,
 * 2026-12-16): three letters from the email, never the whole address, plus
 * four random digits, such as `dan4827`. Falls back to `user` when the email
 * has fewer than three letters or the letters make a blocked word.
 */
export function suggestHandle(
  email: string | null | undefined,
  random: () => number = Math.random,
): string {
  const local = (email ?? '').split('@')[0].toLowerCase()
  let letters = local.replace(/[^a-z]/g, '').slice(0, 3)
  if (letters.length < 3 || hasBlockedWord(letters)) letters = 'user'
  const digits = String(Math.floor(random() * 10000)).padStart(4, '0')
  return letters + digits
}
