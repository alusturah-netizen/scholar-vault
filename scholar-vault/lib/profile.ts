export const USERNAME_MAX_LENGTH = 32

export function validateUsername(raw: string): { value: string } | { error: string } {
  const value = raw.trim().replace(/\s+/g, ' ')
  if (value.length < 2 || value.length > USERNAME_MAX_LENGTH) {
    return { error: `Usernames need 2 to ${USERNAME_MAX_LENGTH} characters.` }
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]*[A-Za-z0-9]$/.test(value)) {
    return { error: 'Use letters, numbers, spaces, dots, dashes or underscores.' }
  }
  return { value }
}
