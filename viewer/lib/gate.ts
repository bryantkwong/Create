import { createHmac, timingSafeEqual } from 'node:crypto'

export const COOKIE = 'showcase'

const same = (a: string, b: string) => {
  const key = 'compare'
  return timingSafeEqual(createHmac('sha256', key).update(a).digest(), createHmac('sha256', key).update(b).digest())
}

/** The cookie's value. Changing the password or the secret locks everyone out again. Null when not set up: stay closed. */
function pass(): string | null {
  const { SITE_PASSWORD, COOKIE_SECRET } = process.env
  if (!SITE_PASSWORD || !COOKIE_SECRET) return null
  return createHmac('sha256', COOKIE_SECRET).update(SITE_PASSWORD).digest('hex')
}

export function isUnlocked(cookie: string | undefined): boolean {
  const expected = pass()
  return expected !== null && cookie !== undefined && same(cookie, expected)
}

/** The cookie for a correct password, else null. */
export function unlock(password: string): string | null {
  const expected = pass()
  return expected !== null && same(password, process.env.SITE_PASSWORD!) ? expected : null
}
