const SCHOOL_EMAIL_PATTERN = /^[a-z0-9._%+-]+@loyolajesuit\.org$/i
const ALLOWED_EXTERNAL_EMAIL = 'blacknchopped@gmail.com'

export function isAllowedPortalEmail(email: string | null | undefined): boolean {
  const normalizedEmail = email?.trim().toLowerCase() ?? ''
  return SCHOOL_EMAIL_PATTERN.test(normalizedEmail) || normalizedEmail === ALLOWED_EXTERNAL_EMAIL
}
