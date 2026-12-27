import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import AdminPortal from '@/components/admin-portal'
import { ADMIN_COOKIE_NAME, hasValidAdminSession } from '@/lib/admin/auth'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Resource Desk · Scholar Vault',
  description: 'Secure Scholar Vault resource catalog administration.',
  robots: { index: false, follow: false },
}

export default async function AdminPage() {
  const cookieStore = await cookies()
  const initialAuthenticated = hasValidAdminSession(cookieStore.get(ADMIN_COOKIE_NAME)?.value)
  return <AdminPortal initialAuthenticated={initialAuthenticated} />
}
