import { NextResponse, type NextRequest } from 'next/server'
import { COOKIE, unlock } from '~/lib/gate'

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const value = typeof body?.password === 'string' ? unlock(body.password.trim()) : null
  if (!value) {
    await new Promise((r) => setTimeout(r, 600)) // slows down guessing a little
    return NextResponse.json({ ok: false }, { status: 401 })
  }
  const response = NextResponse.json({ ok: true })
  response.cookies.set(COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: request.nextUrl.protocol === 'https:',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  })
  return response
}
