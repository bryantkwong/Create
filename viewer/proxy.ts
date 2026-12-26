import { NextResponse, type NextRequest } from 'next/server'
import { SHOWCASE } from '@/lib/endpoints'
import { COOKIE, isUnlocked } from '~/lib/gate'

/**
 * Local site: no password, but it answers to this computer's own address only, because it can read all of projects/.
 * Public site: the page, the 3D files, the images and the data all need the password.
 */
export function proxy(request: NextRequest) {
  if (!SHOWCASE) {
    const host = request.headers.get('host') ?? ''
    return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ? NextResponse.next() : new NextResponse('Local only', { status: 403 })
  }
  if (isUnlocked(request.cookies.get(COOKIE)?.value)) return NextResponse.next()
  const { pathname } = request.nextUrl
  if (/^\/(files|data|draco|api)(\/|$)/.test(pathname)) return new NextResponse('Locked', { status: 401, headers: { 'Cache-Control': 'no-store' } })
  // A rewrite keeps the address, so a link to one project still works after unlocking.
  const unlock = request.nextUrl.clone()
  unlock.pathname = '/unlock'
  return NextResponse.rewrite(unlock, { headers: { 'Cache-Control': 'no-store' } })
}

export const config = { matcher: ['/((?!_next/static|api/unlock|icon.svg).*)'] }
