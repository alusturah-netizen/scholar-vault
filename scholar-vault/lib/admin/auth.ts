import 'server-only'

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { NextRequest } from 'next/server'

export const ADMIN_COOKIE_NAME = 'sv_admin_session'
export const ADMIN_SESSION_SECONDS = 60 * 60 * 8

function sessionKey() {
  const secret = process.env.SUPABASE_JWT_SECRET
  if (!secret) throw new Error('Admin session signing is not configured')
  return createHmac('sha256', secret).update('scholar-vault:admin-session:v1').digest()
}

export function pinMatches(candidate: unknown) {
  const expected = process.env.ADMIN_PIN
  if (!expected || !/^\d{4,12}$/.test(expected) || typeof candidate !== 'string' || !/^\d{4,12}$/.test(candidate)) return false
  const submitted = Buffer.from(candidate)
  const configured = Buffer.from(expected)
  return submitted.length === configured.length && timingSafeEqual(submitted, configured)
}

export function createAdminSession() {
  const expiresAt = Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS
  const nonce = randomBytes(24).toString('base64url')
  const payload = `${expiresAt}.${nonce}`
  const signature = createHmac('sha256', sessionKey()).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function adminSessionCookie(request: NextRequest, value: string, maxAge: number) {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const https = (forwardedProto || request.nextUrl.protocol.replace(':', '')) === 'https'
  return {
    name: ADMIN_COOKIE_NAME,
    value,
    httpOnly: true,
    secure: https,
    // The preview runs in a cross-site iframe, where SameSite=Lax/Strict cookies are dropped.
    // Partitioned keeps the cookie scoped to the embedding site instead of a general third-party cookie.
    sameSite: https ? 'none' : 'lax',
    partitioned: https,
    path: '/',
    maxAge,
  } as const
}

export function hasValidAdminRequest(request: NextRequest) {
  const header = request.headers.get('authorization')
  if (header?.startsWith('Bearer ') && hasValidAdminSession(header.slice(7).trim())) return true
  if (!hasValidAdminSession(request.cookies.get(ADMIN_COOKIE_NAME)?.value)) return false
  // Cross-site requests are rejected because the session cookie is SameSite=None for iframe support.
  const site = request.headers.get('sec-fetch-site')
  return site === null || site === 'same-origin' || site === 'none'
}

export function hasValidAdminSession(token: string | undefined) {
  if (!token) return false
  const [expiresAtText, nonce, signature, extra] = token.split('.')
  if (!expiresAtText || !nonce || !signature || extra !== undefined || !/^\d+$/.test(expiresAtText)) return false
  const expiresAt = Number(expiresAtText)
  const now = Math.floor(Date.now() / 1000)
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + ADMIN_SESSION_SECONDS + 60) return false
  try {
    const expected = createHmac('sha256', sessionKey()).update(`${expiresAtText}.${nonce}`).digest()
    const received = Buffer.from(signature, 'base64url')
    return received.length === expected.length && timingSafeEqual(received, expected)
  } catch {
    return false
  }
}
