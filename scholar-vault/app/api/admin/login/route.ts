import { createHmac } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { ADMIN_SESSION_SECONDS, adminSessionCookie, createAdminSession, pinMatches } from '@/lib/admin/auth'
import { createAdminClient } from '@/lib/admin/supabase'

export const dynamic = 'force-dynamic'

async function lockoutSeconds(admin: ReturnType<typeof createAdminClient>, ipHash: string) {
  const { data } = await admin.from('admin_pin_attempts').select('locked_until').eq('ip_hash', ipHash).maybeSingle()
  const lockedUntil = data?.locked_until ? new Date(data.locked_until).getTime() : 0
  return Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000))
}

export async function POST(request: NextRequest) {
  const sessionSecret = process.env.SUPABASE_JWT_SECRET
  if (!process.env.ADMIN_PIN || !sessionSecret) {
    return NextResponse.json({ error: 'Admin access is not configured.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }

  let pin: unknown
  try {
    const body = await request.json()
    pin = body && typeof body === 'object' ? (body as { pin?: unknown }).pin : undefined
  } catch {
    return NextResponse.json({ error: 'Enter the admin PIN.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  const forwarded = request.headers.get('x-forwarded-for')
  const clientIp = forwarded?.split(',').map((value) => value.trim()).filter(Boolean).at(0) || request.headers.get('x-real-ip') || 'unknown'
  const ipHash = createHmac('sha256', sessionSecret).update(clientIp).digest('hex')
  const failed = !pinMatches(pin)
  let allowed: boolean
  let retryAfter = 0
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.rpc('register_admin_pin_attempt', { p_ip_hash: ipHash, p_failed: failed })
    if (error || typeof data !== 'boolean') throw new Error('Rate limiter unavailable')
    allowed = data
    if (!allowed || failed) retryAfter = await lockoutSeconds(admin, ipHash)
  } catch {
    return NextResponse.json({ error: 'Admin sign-in is temporarily unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }

  if (!allowed) return NextResponse.json({ error: 'Too many attempts.', retryAfter }, { status: 429, headers: { 'Cache-Control': 'no-store' } })
  if (failed) return NextResponse.json({ error: 'That PIN could not be verified.', retryAfter }, { status: 401, headers: { 'Cache-Control': 'no-store' } })

  const session = createAdminSession()
  const response = NextResponse.json({ authenticated: true, token: session }, { headers: { 'Cache-Control': 'no-store' } })
  response.cookies.set(adminSessionCookie(request, session, ADMIN_SESSION_SECONDS))
  return response
}
