export type UserProfile = { id: string; name: string; role: string; admissionNumber: number | null; avatarUrl: string | null; hasUsername: boolean }

export type ResourceRecord = {
  id: string
  title: string
  description: string
  resource_type: string
  subject: string
  classes: string[]
  tags: string[]
  cover_url: string | null
  resource_url: string
  visibility: string
  uploader_id: string
  created_at: string
}

export type ClassRecord = {
  id: string
  name: string
  description: string
  subject: string
  school_class: string | null
  cover_url: string | null
  invite_code: string
  owner_id: string
  created_at: string
}

export type ClassAnnouncement = { id: string; class_id: string; author_id: string; title: string; body: string; created_at: string }
export type ClassMeeting = { id: string; class_id: string; created_by: string; title: string; meeting_url: string; starts_at: string | null; created_at: string }
export type ClassSharedResource = { class_id: string; resource_id: string; shared_by: string; created_at: string }
export type ClassroomMaterial = { id: string; class_id: string; uploader_id: string; file_name: string; object_path: string; mime_type: string; byte_size: number; created_at: string }
export type ClassroomMessage = { id: string; class_id: string; sender_id: string; body: string; created_at: string }

export type ActivityKind = 'announcement' | 'meeting' | 'resource' | 'material' | 'message'
export type ClassActivity = { key: string; classId: string; kind: ActivityKind; text: string; at: string; actorId: string }

export const CLASSROOM_BUCKET = 'classroom-materials'
export const CLASSROOM_BOARD_CLEAR_MARKER = '[[classroom-board-clear]]'
export const CLASSROOM_GIF_PATTERN = /^\[\[classroom-gif:([0-9a-f-]{36})\]\]$/i

export const CLASS_COVER_MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}
export const CLASS_COVER_MAX_BYTES = 5 * 1024 * 1024

export function classCoverSrc(classRecord: Pick<ClassRecord, 'id' | 'cover_url'>) {
  return classRecord.cover_url ? `/api/classroom/cover/${classRecord.id}?v=${encodeURIComponent(classRecord.cover_url)}` : null
}

export function classroomGifId(body: string) {
  const match = CLASSROOM_GIF_PATTERN.exec(body.trim())
  return match ? match[1] : null
}

export function formatClassTime(iso: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}

export function formatClassClock(iso: string) {
  return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
}

export function relativeClassTime(iso: string, now: number) {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return ''
  const gap = Math.max(0, now - then)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (gap < minute) return 'Just now'
  if (gap < hour) return `${Math.floor(gap / minute)}m ago`
  if (gap < day) return `${Math.floor(gap / hour)}h ago`
  if (gap < 2 * day) return 'Yesterday'
  if (gap < 7 * day) return `${Math.floor(gap / day)}d ago`
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(then))
}

export function activitySummary(item: ClassActivity) {
  switch (item.kind) {
    case 'announcement':
      return `New announcement: ${item.text}`
    case 'meeting':
      return `New meeting: ${item.text}`
    case 'resource':
      return `Shared a resource: ${item.text}`
    case 'material':
      return `Uploaded ${item.text}`
    case 'message':
      return classroomGifId(item.text) ? 'Sent a GIF' : `New message: “${item.text.length > 70 ? `${item.text.slice(0, 70)}…` : item.text}”`
  }
}

export async function uploadClassCover(classId: string, userId: string, file: File): Promise<{ path: string } | { error: string }> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const mimeType = CLASS_COVER_MIME_BY_EXTENSION[extension]
  if (!mimeType || (file.type && file.type !== mimeType)) return { error: 'Choose a PNG, JPG or WebP image for the class cover.' }
  if (file.size < 1 || file.size > CLASS_COVER_MAX_BYTES) return { error: 'Class covers must be smaller than 5 MB.' }

  const { createClient } = await import('@/lib/supabase/client')
  const supabase = createClient()
  const path = `${classId}/${userId}/cover-${crypto.randomUUID()}.${extension}`
  const { error: uploadError } = await supabase.storage.from(CLASSROOM_BUCKET).upload(path, file, { contentType: mimeType, upsert: false })
  if (uploadError) return { error: 'The cover image could not be uploaded. Please try again.' }

  const { data: updated, error: updateError } = await supabase.from('classes').update({ cover_url: path }).eq('id', classId).select('id')
  if (updateError || !updated?.length) {
    await supabase.storage.from(CLASSROOM_BUCKET).remove([path])
    return { error: 'Only the class owner can change the cover image.' }
  }
  return { path }
}
