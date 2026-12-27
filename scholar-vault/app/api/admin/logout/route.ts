import { NextRequest, NextResponse } from 'next/server'
import { adminSessionCookie, hasValidAdminSession, ADMIN_COOKIE_NAME } from '@/lib/admin/auth'

export async function POST(request: NextRequest) {
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  if (hasValidAdminSession(request.cookies.get(ADMIN_COOKIE_NAME)?.value)) {
    response.cookies.set(adminSessionCookie(request, '', 0))
  }
  return response
}
