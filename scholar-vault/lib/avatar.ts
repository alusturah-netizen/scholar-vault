export const AVATAR_BUCKET = 'avatars'
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

const AVATAR_MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

export function avatarSrc(avatarPath: string | null | undefined) {
  if (!avatarPath) return null
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!baseUrl) return null
  const encodedPath = avatarPath.split('/').map(encodeURIComponent).join('/')
  return `${baseUrl}/storage/v1/object/public/${AVATAR_BUCKET}/${encodedPath}`
}

export async function uploadAvatar(file: File, previousPath: string | null): Promise<{ path: string } | { error: string }> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const mimeType = AVATAR_MIME_BY_EXTENSION[extension]
  if (!mimeType || (file.type && file.type !== mimeType)) return { error: 'Choose a PNG, JPG or WebP image for your profile picture.' }
  if (file.size < 1 || file.size > AVATAR_MAX_BYTES) return { error: 'Profile pictures must be smaller than 5 MB.' }

  const { createClient } = await import('@/lib/supabase/client')
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Sign in again to update your profile picture.' }

  const path = `${user.id}/avatar-${crypto.randomUUID()}.${extension}`
  const { error: uploadError } = await supabase.storage.from(AVATAR_BUCKET).upload(path, file, { contentType: mimeType, upsert: false })
  if (uploadError) return { error: 'Your profile picture could not be uploaded. Please try again.' }

  const { data: updated, error: updateError } = await supabase.from('profiles').update({ avatar_url: path }).eq('id', user.id).select('id')
  if (updateError || !updated?.length) {
    await supabase.storage.from(AVATAR_BUCKET).remove([path])
    return { error: 'Your profile picture could not be saved. Please try again.' }
  }
  if (previousPath && previousPath !== path) {
    void supabase.storage.from(AVATAR_BUCKET).remove([previousPath])
  }
  return { path }
}

export async function removeAvatar(previousPath: string | null): Promise<string | null> {
  const { createClient } = await import('@/lib/supabase/client')
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 'Sign in again to update your profile picture.'
  const { data: updated, error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', user.id).select('id')
  if (error || !updated?.length) return 'Your profile picture could not be removed. Please try again.'
  if (previousPath) {
    void supabase.storage.from(AVATAR_BUCKET).remove([previousPath])
  }
  return null
}
