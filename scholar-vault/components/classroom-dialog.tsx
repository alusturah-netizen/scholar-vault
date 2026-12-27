'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Check, Copy, FolderOpen, ImagePlus, Maximize2, Megaphone, MessageSquare, Minimize2, Pencil, Users, X } from 'lucide-react'
import ClassroomWhiteboard, { type BoardScene } from '@/components/classroom-whiteboard'
import ClassroomNoticeboard from '@/components/classroom-noticeboard'
import ClassroomChat from '@/components/classroom-chat'
import ClassroomFiles from '@/components/classroom-files'
import ClassroomLibrary from '@/components/classroom-library'
import UserAvatar from '@/components/user-avatar'
import {
  CLASSROOM_BOARD_CLEAR_MARKER,
  CLASSROOM_BUCKET,
  classCoverSrc,
  type ClassAnnouncement,
  type ClassMeeting,
  type ClassRecord,
  type ClassSharedResource,
  type ClassroomMaterial,
  type ClassroomMessage,
  type ResourceRecord,
} from '@/lib/classroom'
import { createClient } from '@/lib/supabase/client'

export type ClassroomData = {
  classRecord: ClassRecord
  announcements: ClassAnnouncement[]
  meetings: ClassMeeting[]
  sharedResources: ClassSharedResource[]
  materials: ClassroomMaterial[]
  messages: ClassroomMessage[]
  scene: BoardScene | null
}

type Props = {
  data: ClassroomData
  profileId: string
  profileName: string
  profileAvatarUrl: string | null
  resources: ResourceRecord[]
  lastSeenAt: string | null
  onClose: () => void
  onSeen: (classId: string, at: string) => void
  onCoverChange: (classRecord: ClassRecord, file: File) => Promise<string | null>
}

type SectionKey = 'noticeboard' | 'chat' | 'files' | 'board' | 'library'

const sections: Array<{ key: SectionKey; label: string; icon: ReactNode; kicker: string; title: string; description: string }> = [
  { key: 'noticeboard', label: 'Noticeboard', icon: <Megaphone size={16} />, kicker: 'STAY IN THE LOOP', title: 'Noticeboard', description: 'Announcements and meeting links from your class owner, all in one place.' },
  { key: 'chat', label: 'Class chat', icon: <MessageSquare size={16} />, kicker: 'TALK IT THROUGH', title: 'Class chat', description: 'A running conversation for questions, ideas and quick wins.' },
  { key: 'files', label: 'Files', icon: <FolderOpen size={16} />, kicker: 'SHARED WITH THE CLASS', title: 'Files', description: 'Notes, slides and images everyone in this class can open.' },
  { key: 'board', label: 'Whiteboard', icon: <Pencil size={16} />, kicker: 'THINK TOGETHER', title: 'Shared whiteboard', description: 'Sketch, annotate and solve on a live board that syncs with the whole class.' },
  { key: 'library', label: 'Vault library', icon: <BookOpen size={16} />, kicker: 'BORROWED FROM THE VAULT', title: 'Vault library', description: 'Resources classmates have pulled in from the Central Vault.' },
]

const MATERIAL_MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const MATERIAL_MAX_BYTES = 10 * 1024 * 1024

type StoredMaterial = { ok: true; material: ClassroomMaterial } | { ok: false; error: string }

export default function ClassroomDialog({ data, profileId, profileName, profileAvatarUrl, resources, lastSeenAt, onClose, onSeen, onCoverChange }: Props) {
  const classRecord = data.classRecord
  const classId = classRecord.id
  const isOwner = classRecord.owner_id === profileId

  const dialogRef = useRef<HTMLElement | null>(null)
  const seenTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false)

  const [announcements, setAnnouncements] = useState(data.announcements)
  const [meetings, setMeetings] = useState(data.meetings)
  const [sharedResources, setSharedResources] = useState(data.sharedResources)
  const [materials, setMaterials] = useState(data.materials)
  const [messages, setMessages] = useState(data.messages)

  const baseline = useMemo(() => (lastSeenAt ? Date.parse(lastSeenAt) : 0), [lastSeenAt])
  const [sectionSeen, setSectionSeen] = useState<Record<SectionKey, number>>({ noticeboard: baseline, chat: baseline, files: baseline, board: baseline, library: baseline })
  const [active, setActive] = useState<SectionKey>(() => {
    if (data.announcements.some((item) => item.author_id !== profileId && Date.parse(item.created_at) > baseline)
      || data.meetings.some((item) => item.created_by !== profileId && Date.parse(item.created_at) > baseline)) return 'noticeboard'
    if (data.messages.some((item) => item.sender_id !== profileId && Date.parse(item.created_at) > baseline)) return 'chat'
    if (data.materials.some((item) => item.uploader_id !== profileId && Date.parse(item.created_at) > baseline)) return 'files'
    if (data.sharedResources.some((item) => item.shared_by !== profileId && Date.parse(item.created_at) > baseline)) return 'library'
    return 'noticeboard'
  })

  const current = sections.find((section) => section.key === active) ?? sections[0]
  const cover = classCoverSrc(classRecord)

  const markSeen = useCallback(async () => {
    const now = new Date().toISOString()
    const { error } = await createClient()
      .from('class_notification_reads')
      .upsert({ class_id: classId, user_id: profileId, last_seen_at: now }, { onConflict: 'class_id,user_id' })
    if (!error) onSeen(classId, now)
  }, [classId, profileId, onSeen])

  const scheduleSeen = useCallback(() => {
    if (seenTimer.current) clearTimeout(seenTimer.current)
    seenTimer.current = setTimeout(() => { void markSeen() }, 1200)
  }, [markSeen])

  useEffect(() => {
    void markSeen()
    return () => { if (seenTimer.current) clearTimeout(seenTimer.current) }
  }, [markSeen])

  useEffect(() => {
    const supabase = createClient()
    const channel = supabase.channel(`classroom-live-${classId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_announcements', filter: `class_id=eq.${classId}` }, (payload) => {
        const row = payload.new as ClassAnnouncement
        setAnnouncements((list) => (list.some((item) => item.id === row.id) ? list : [row, ...list]))
        scheduleSeen()
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'class_announcements' }, (payload) => {
        const deletedId = (payload.old as { id?: string }).id
        if (deletedId) setAnnouncements((list) => list.filter((item) => item.id !== deletedId))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_meetings', filter: `class_id=eq.${classId}` }, (payload) => {
        const row = payload.new as ClassMeeting
        setMeetings((list) => (list.some((item) => item.id === row.id) ? list : [row, ...list]))
        scheduleSeen()
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'class_meetings' }, (payload) => {
        const deletedId = (payload.old as { id?: string }).id
        if (deletedId) setMeetings((list) => list.filter((item) => item.id !== deletedId))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_resources', filter: `class_id=eq.${classId}` }, (payload) => {
        const row = payload.new as ClassSharedResource
        setSharedResources((list) => (list.some((item) => item.resource_id === row.resource_id) ? list : [row, ...list]))
        scheduleSeen()
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'class_resources' }, (payload) => {
        const removed = payload.old as { class_id?: string; resource_id?: string }
        if (removed.class_id === classId && removed.resource_id) {
          setSharedResources((list) => list.filter((item) => item.resource_id !== removed.resource_id))
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_materials', filter: `class_id=eq.${classId}` }, (payload) => {
        const row = payload.new as ClassroomMaterial
        setMaterials((list) => (list.some((item) => item.id === row.id) ? list : [row, ...list]))
        scheduleSeen()
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'class_materials' }, (payload) => {
        const deletedId = (payload.old as { id?: string }).id
        if (deletedId) setMaterials((list) => list.filter((item) => item.id !== deletedId))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_messages', filter: `class_id=eq.${classId}` }, (payload) => {
        const row = payload.new as ClassroomMessage
        if (row.body === CLASSROOM_BOARD_CLEAR_MARKER) return
        setMessages((list) => (list.some((item) => item.id === row.id) ? list : [...list, row]))
        scheduleSeen()
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [classId, scheduleSeen])

  useEffect(() => {
    const handleFullscreenChange = () => setIsBrowserFullscreen(document.fullscreenElement === dialogRef.current)
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus({ preventScroll: true })
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (document.fullscreenElement === dialogRef.current) return
      if (expanded) {
        setExpanded(false)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [expanded, onClose])

  const unreadCounts = useMemo(() => {
    const countNewer = (dates: string[], seenAt: number) => dates.reduce((total, value) => (Date.parse(value) > seenAt ? total + 1 : total), 0)
    return {
      noticeboard: countNewer(announcements.filter((item) => item.author_id !== profileId).map((item) => item.created_at), sectionSeen.noticeboard)
        + countNewer(meetings.filter((item) => item.created_by !== profileId).map((item) => item.created_at), sectionSeen.noticeboard),
      chat: countNewer(messages.filter((item) => item.sender_id !== profileId).map((item) => item.created_at), sectionSeen.chat),
      files: countNewer(materials.filter((item) => item.uploader_id !== profileId).map((item) => item.created_at), sectionSeen.files),
      library: countNewer(sharedResources.filter((item) => item.shared_by !== profileId).map((item) => item.created_at), sectionSeen.library),
      board: 0,
    }
  }, [announcements, meetings, messages, materials, sharedResources, sectionSeen, profileId])

  function latestInSection(section: SectionKey) {
    let latest = 0
    const track = (dates: string[]) => { for (const value of dates) latest = Math.max(latest, Date.parse(value) || 0) }
    if (section === 'noticeboard') track([...announcements.map((item) => item.created_at), ...meetings.map((item) => item.created_at)])
    if (section === 'chat') track(messages.map((item) => item.created_at))
    if (section === 'files') track(materials.map((item) => item.created_at))
    if (section === 'library') track(sharedResources.map((item) => item.created_at))
    return latest
  }

  function openSection(next: SectionKey) {
    if (next === active) return
    setSectionSeen((seen) => ({ ...seen, [active]: Math.max(seen[active], latestInSection(active)) }))
    setActive(next)
    setFeedback('')
  }

  async function run(task: () => Promise<void>, errorMessage: string) {
    setFeedback('')
    setBusy(true)
    try {
      await task()
      return true
    } catch {
      setFeedback(errorMessage)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function toggleFullscreen() {
    const dialog = dialogRef.current
    if (expanded) {
      setExpanded(false)
      if (dialog && document.fullscreenElement === dialog) {
        try { await document.exitFullscreen() } catch { /* the browser already left fullscreen */ }
      }
      return
    }
    setExpanded(true)
    if (dialog) {
      try { await dialog.requestFullscreen() } catch { /* blocked in an embedded frame; the expanded layout still fills the screen */ }
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard?.writeText(classRecord.invite_code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setFeedback(`Copy the invite code manually: ${classRecord.invite_code}`)
    }
  }

  async function changeCover(file: File) {
    setFeedback('')
    setBusy(true)
    try {
      const error = await onCoverChange(classRecord, file)
      if (error) setFeedback(error)
    } finally {
      setBusy(false)
    }
  }

  async function postAnnouncement(title: string, body: string) {
    if (!title || !body) {
      setFeedback('Add a title and a message for the announcement.')
      return false
    }
    return run(async () => {
      const { data: row, error } = await createClient()
        .from('class_announcements')
        .insert({ class_id: classId, author_id: profileId, title: title.slice(0, 180), body: body.slice(0, 4000) })
        .select('id,class_id,author_id,title,body,created_at')
        .single()
      if (error || !row) throw new Error('insert failed')
      setAnnouncements((list) => (list.some((item) => item.id === row.id) ? list : [row as ClassAnnouncement, ...list]))
      scheduleSeen()
    }, 'The announcement could not be posted. Only the class owner can post announcements.')
  }

  async function deleteAnnouncement(id: string) {
    await run(async () => {
      const { error } = await createClient().from('class_announcements').delete().eq('id', id).eq('class_id', classId)
      if (error) throw new Error('delete failed')
      setAnnouncements((list) => list.filter((item) => item.id !== id))
    }, 'That announcement could not be deleted.')
  }

  async function addMeeting(title: string, url: string, startsAt: string) {
    if (!title || !url) {
      setFeedback('Add a meeting title and link.')
      return false
    }
    try {
      if (!['http:', 'https:'].includes(new URL(url).protocol)) throw new Error('protocol')
    } catch {
      setFeedback('Enter a valid HTTP or HTTPS meeting link.')
      return false
    }
    let startsAtIso: string | null = null
    if (startsAt) {
      const when = new Date(startsAt)
      if (Number.isNaN(when.getTime())) {
        setFeedback('Enter a valid meeting date and time.')
        return false
      }
      startsAtIso = when.toISOString()
    }
    return run(async () => {
      const { data: row, error } = await createClient()
        .from('class_meetings')
        .insert({ class_id: classId, created_by: profileId, title: title.slice(0, 180), meeting_url: url, starts_at: startsAtIso })
        .select('id,class_id,created_by,title,meeting_url,starts_at,created_at')
        .single()
      if (error || !row) throw new Error('insert failed')
      setMeetings((list) => (list.some((item) => item.id === row.id) ? list : [row as ClassMeeting, ...list]))
      scheduleSeen()
    }, 'The meeting link could not be added. Check your class access and try again.')
  }

  async function deleteMeeting(id: string) {
    await run(async () => {
      const { error } = await createClient().from('class_meetings').delete().eq('id', id).eq('class_id', classId)
      if (error) throw new Error('delete failed')
      setMeetings((list) => list.filter((item) => item.id !== id))
    }, 'That meeting link could not be deleted.')
  }

  async function sendMessage(body: string) {
    return run(async () => {
      const { data: row, error } = await createClient()
        .from('class_messages')
        .insert({ class_id: classId, sender_id: profileId, body: body.slice(0, 2000) })
        .select('id,class_id,sender_id,body,created_at')
        .single()
      if (error || !row) throw new Error('insert failed')
      setMessages((list) => (list.some((item) => item.id === row.id) ? list : [...list, row as ClassroomMessage]))
      scheduleSeen()
    }, 'Your message could not be sent. Check your class access and try again.')
  }

  async function storeMaterial(file: File, forcedMime?: string): Promise<StoredMaterial> {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    const mimeType = forcedMime ?? MATERIAL_MIME_BY_EXTENSION[extension]
    if (!mimeType || (file.type && file.type !== mimeType)) {
      return { ok: false, error: 'Unsupported file type. Add a PDF, image, text file, Word, PowerPoint or Excel document.' }
    }
    if (file.size < 1) return { ok: false, error: 'That file looks empty.' }
    if (file.size > MATERIAL_MAX_BYTES) return { ok: false, error: 'Files must be 10 MB or smaller.' }

    const supabase = createClient()
    const objectPath = `${classId}/${profileId}/${crypto.randomUUID()}.${extension}`
    const { error: uploadError } = await supabase.storage.from(CLASSROOM_BUCKET).upload(objectPath, file, { contentType: mimeType, upsert: false })
    if (uploadError) return { ok: false, error: 'The file could not be uploaded. Please try again.' }

    const fileName = file.name.trim().slice(0, 160) || `shared-file.${extension}`
    const { data: row, error: insertError } = await supabase
      .from('class_materials')
      .insert({ class_id: classId, uploader_id: profileId, file_name: fileName, object_path: objectPath, mime_type: mimeType, byte_size: file.size })
      .select('id,class_id,uploader_id,file_name,object_path,mime_type,byte_size,created_at')
      .single()
    if (insertError || !row) {
      await supabase.storage.from(CLASSROOM_BUCKET).remove([objectPath])
      return { ok: false, error: 'The file could not be shared with your class.' }
    }
    return { ok: true, material: row as ClassroomMaterial }
  }

  async function uploadMaterial(file: File) {
    setFeedback('')
    setBusy(true)
    try {
      const result = await storeMaterial(file)
      if (!result.ok) {
        setFeedback(result.error)
        return false
      }
      setMaterials((list) => (list.some((item) => item.id === result.material.id) ? list : [result.material, ...list]))
      scheduleSeen()
      return true
    } finally {
      setBusy(false)
    }
  }

  async function sendGif(file: File) {
    setFeedback('')
    if (file.type !== 'image/gif' && !file.name.toLowerCase().endsWith('.gif')) {
      setFeedback('Choose a GIF image to share in the chat.')
      return false
    }
    setBusy(true)
    try {
      const result = await storeMaterial(file, 'image/gif')
      if (!result.ok) {
        setFeedback(result.error)
        return false
      }
      const supabase = createClient()
      const { data: row, error } = await supabase
        .from('class_messages')
        .insert({ class_id: classId, sender_id: profileId, body: `[[classroom-gif:${result.material.id}]]` })
        .select('id,class_id,sender_id,body,created_at')
        .single()
      if (error || !row) {
        await supabase.from('class_materials').delete().eq('id', result.material.id)
        await supabase.storage.from(CLASSROOM_BUCKET).remove([result.material.object_path])
        setFeedback('The GIF could not be sent. Please try again.')
        return false
      }
      setMaterials((list) => (list.some((item) => item.id === result.material.id) ? list : [result.material, ...list]))
      setMessages((list) => (list.some((item) => item.id === row.id) ? list : [...list, row as ClassroomMessage]))
      scheduleSeen()
      return true
    } finally {
      setBusy(false)
    }
  }

  async function deleteMaterial(material: ClassroomMaterial) {
    setFeedback('')
    setBusy(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.from('class_materials').delete().eq('id', material.id).eq('class_id', classId)
      if (error) {
        setFeedback('That file could not be removed.')
        return
      }
      await supabase.storage.from(CLASSROOM_BUCKET).remove([material.object_path])
      setMaterials((list) => list.filter((item) => item.id !== material.id))
    } finally {
      setBusy(false)
    }
  }

  async function shareResource(resourceId: string) {
    return run(async () => {
      const { data: row, error } = await createClient()
        .from('class_resources')
        .insert({ class_id: classId, resource_id: resourceId, shared_by: profileId })
        .select('class_id,resource_id,shared_by,created_at')
        .single()
      if (error || !row) throw new Error('insert failed')
      setSharedResources((list) => (list.some((item) => item.resource_id === row.resource_id) ? list : [row as ClassSharedResource, ...list]))
      scheduleSeen()
    }, 'The resource could not be shared. Check your class access and try again.')
  }

  async function unshareResource(resourceId: string) {
    await run(async () => {
      const { error } = await createClient().from('class_resources').delete().eq('class_id', classId).eq('resource_id', resourceId)
      if (error) throw new Error('delete failed')
      setSharedResources((list) => list.filter((item) => item.resource_id !== resourceId))
    }, 'That resource could not be removed from the class library.')
  }

  return (
    <div
      className={expanded ? 'classroom-backdrop is-expanded' : 'classroom-backdrop'}
      onMouseDown={(event) => { if (event.target === event.currentTarget && !expanded) onClose() }}
    >
      <section
        ref={dialogRef}
        className={expanded ? 'classroom-dialog is-expanded' : 'classroom-dialog'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="classroom-title"
        tabIndex={-1}
      >
        <header className="classroom-hero">
          {cover && <img className="classroom-cover-img" src={cover} alt="" onError={(event) => { event.currentTarget.style.display = 'none' }} />}
          <div className="classroom-hero-shade" />
          <div className="classroom-hero-content">
            <div className="classroom-hero-top">
              <span className="classroom-kicker"><span className="classroom-kicker-dot" /> CLASSROOM</span>
              <div className="classroom-hero-actions">
                {isOwner && (
                  <label className="classroom-hero-btn">
                    <ImagePlus size={14} />
                    <span>{cover ? 'Change cover' : 'Add cover'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      aria-label={cover ? 'Change the class cover image' : 'Add a class cover image'}
                      disabled={busy}
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        event.target.value = ''
                        if (file) void changeCover(file)
                      }}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="classroom-hero-btn classroom-hero-icon"
                  onClick={() => void toggleFullscreen()}
                  aria-label={expanded ? 'Exit fullscreen' : 'Enter fullscreen'}
                  aria-pressed={expanded || isBrowserFullscreen}
                  title={expanded ? 'Exit fullscreen' : 'Fullscreen'}
                >
                  {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
                <button type="button" className="classroom-hero-btn classroom-hero-icon" onClick={onClose} aria-label="Close classroom" title="Close">
                  <X size={16} />
                </button>
              </div>
            </div>
            <h2 id="classroom-title">{classRecord.name}</h2>
            <div className="classroom-hero-meta">
              {classRecord.subject && <span className="classroom-chip"><BookOpen size={12} /> {classRecord.subject}</span>}
              <span className="classroom-chip"><Users size={12} /> {classRecord.school_class || 'Community class'}</span>
              <button type="button" className="classroom-code" onClick={() => void copyInvite()} title="Copy invite code">
                <span>INVITE</span>{classRecord.invite_code}{copied ? <Check size={12} /> : <Copy size={12} />}
              </button>
              {isOwner && <span className="classroom-chip is-owner">Owner</span>}
            </div>
          </div>
        </header>

        {feedback && (
          <div className="classroom-feedback" role="alert">
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback('')} aria-label="Dismiss message"><X size={14} /></button>
          </div>
        )}

        <div className="classroom-body">
          <nav className="classroom-nav" aria-label="Classroom sections">
            {sections.map((section) => {
              const count = section.key === active ? 0 : unreadCounts[section.key]
              return (
                <button
                  key={section.key}
                  type="button"
                  className={section.key === active ? 'classroom-nav-btn is-active' : 'classroom-nav-btn'}
                  aria-current={section.key === active ? 'page' : undefined}
                  onClick={() => openSection(section.key)}
                >
                  {section.icon}
                  <span>{section.label}</span>
                  {count > 0 && <b className="classroom-nav-count">{count > 9 ? '9+' : count} new</b>}
                </button>
              )
            })}
            <div className="classroom-nav-foot">
              <span className="classroom-nav-user"><UserAvatar className="classroom-nav-avatar" userId={profileId} name={profileName} avatarUrl={profileAvatarUrl} size={22} />{profileName}</span>
              <span className="classroom-nav-live"><i /> Live updates on</span>
            </div>
          </nav>

          <div className="classroom-main">
            <header className="classroom-section-head">
              <div>
                <span className="panel-kicker">{current.kicker}</span>
                <h3>{current.title}</h3>
                <p>{current.description}</p>
              </div>
            </header>

            {active === 'noticeboard' && (
              <ClassroomNoticeboard
                profileId={profileId}
                isOwner={isOwner}
                seenAt={sectionSeen.noticeboard}
                announcements={announcements}
                meetings={meetings}
                busy={busy}
                onPostAnnouncement={postAnnouncement}
                onDeleteAnnouncement={(id) => void deleteAnnouncement(id)}
                onAddMeeting={addMeeting}
                onDeleteMeeting={(id) => void deleteMeeting(id)}
              />
            )}
            {active === 'chat' && (
              <ClassroomChat
                profileId={profileId}
                seenAt={sectionSeen.chat}
                messages={messages}
                busy={busy}
                onSend={sendMessage}
                onSendGif={sendGif}
              />
            )}
            {active === 'files' && (
              <ClassroomFiles
                profileId={profileId}
                isOwner={isOwner}
                seenAt={sectionSeen.files}
                materials={materials}
                busy={busy}
                onUpload={uploadMaterial}
                onDelete={(material) => void deleteMaterial(material)}
              />
            )}
            {active === 'board' && (
              <ClassroomWhiteboard classId={classId} profileId={profileId} isOwner={isOwner} initialScene={data.scene} />
            )}
            {active === 'library' && (
              <ClassroomLibrary
                profileId={profileId}
                isOwner={isOwner}
                seenAt={sectionSeen.library}
                sharedResources={sharedResources}
                resources={resources}
                busy={busy}
                onShare={shareResource}
                onUnshare={(resourceId) => void unshareResource(resourceId)}
              />
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
