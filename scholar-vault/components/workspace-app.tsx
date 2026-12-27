'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import Fuse from 'fuse.js'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  Compass,
  FileText,
  Filter,
  FolderHeart,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react'
import RubberSegment from '@/components/rubber-segment'
import ClassroomDialog, { type ClassroomData } from '@/components/classroom-dialog'
import ClassNotifications from '@/components/class-notifications'
import type { BoardScene } from '@/components/classroom-whiteboard'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import StudyBuddies, { type BuddyRequest, type StudySession } from '@/components/study-buddies'
import UserAvatar from '@/components/user-avatar'
import ProfileDialog from '@/components/profile-dialog'
import UsernameDialog from '@/components/username-dialog'
import { validateUsername } from '@/lib/profile'
import {
  CLASSROOM_BOARD_CLEAR_MARKER,
  CLASSROOM_BUCKET,
  classCoverSrc,
  uploadClassCover,
  type ClassActivity,
  type ClassAnnouncement,
  type ClassMeeting,
  type ClassRecord,
  type ClassSharedResource,
  type ClassroomMaterial,
  type ClassroomMessage,
  type ResourceRecord,
  type UserProfile,
} from '@/lib/classroom'
import { createClient } from '@/lib/supabase/client'

type LegacyBoardStroke = { id: string; class_id: string; author_id: string; color: unknown; points: unknown; created_at: string }
type Props = {
  profile: UserProfile
  initialResources: ResourceRecord[]
  initialSaved: string[]
  initialClasses: ClassRecord[]
  initialBuddyRequests: BuddyRequest[]
  initialStudySessions: StudySession[]
  initialActivity: ClassActivity[]
  initialLastSeen: Record<string, string>
}

const tabs = [
  { value: 'dashboard', label: 'Dashboard', icon: <Compass size={16} /> },
  { value: 'backpack', label: 'Backpack', icon: <FolderHeart size={16} /> },
  { value: 'search', label: 'Search', icon: <Search size={16} /> },
  { value: 'classes', label: 'Classes', icon: <Users size={16} /> },
  { value: 'buddies', label: 'Study buddies', icon: <CalendarDays size={16} /> },
]
const resourceKinds = ['Textbook', 'Past questions', 'Study guide', 'Notes', 'Worksheet', 'Video', 'Presentation', 'Other']
const classOptions = ['JSS1', 'JSS2', 'JSS3', 'SS1', 'SS2', 'SS3']

function convertLegacyStroke(stroke: LegacyBoardStroke): ExcalidrawElement | null {
  const rawPoints: unknown[] = Array.isArray(stroke.points) ? stroke.points : []
  const validPoints = rawPoints.filter((point): point is { x: number; y: number } =>
    Boolean(point && typeof point === 'object' && 'x' in point && 'y' in point)
      && typeof (point as { x?: unknown }).x === 'number'
      && typeof (point as { y?: unknown }).y === 'number'
      && Number.isFinite((point as { x: number }).x)
      && Number.isFinite((point as { y: number }).y),
  )
  if (validPoints.length === 0) return null
  const sampleCount = Math.min(validPoints.length, 40)
  const sampledPoints = sampleCount === validPoints.length
    ? validPoints
    : Array.from({ length: sampleCount }, (_, index) => validPoints[Math.round(index * (validPoints.length - 1) / (sampleCount - 1))])
  const scaledPoints = sampledPoints.map((point) => [Math.max(0, Math.min(1, point.x)) * 1400, Math.max(0, Math.min(1, point.y)) * 800] as [number, number])
  const strokeColor = typeof stroke.color === 'string' && /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : '#151b19'
  const minX = Math.min(...scaledPoints.map(([x]) => x))
  const minY = Math.min(...scaledPoints.map(([, y]) => y))
  const maxX = Math.max(...scaledPoints.map(([x]) => x))
  const maxY = Math.max(...scaledPoints.map(([, y]) => y))
  const points = scaledPoints.map(([x, y]) => [x - minX, y - minY] as [number, number])
  if (points.length === 1) points.push([points[0][0], points[0][1]])
  const seed = Array.from(stroke.id).reduce((value, char) => ((value << 5) - value + char.charCodeAt(0)) | 0, 0) >>> 0

  return {
    id: stroke.id, type: 'freedraw', x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY),
    strokeColor, backgroundColor: 'transparent', fillStyle: 'hachure', strokeWidth: 5, strokeStyle: 'solid',
    roundness: null, roughness: 1, opacity: 100, angle: 0, seed, version: 1, versionNonce: seed || 1,
    index: null, isDeleted: false, groupIds: [], frameId: null, boundElements: null, updated: Date.parse(stroke.created_at) || Date.now(),
    link: null, locked: false, points, pressures: points.map(() => 0.5), simulatePressure: false, lastCommittedPoint: null,
    customData: { createdBy: stroke.author_id },
  } as ExcalidrawElement
}

export default function WorkspaceApp({ profile, initialResources, initialSaved, initialClasses, initialBuddyRequests, initialStudySessions, initialActivity, initialLastSeen }: Props) {
  const router = useRouter()
  const [active, setActive] = useState('dashboard')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [selectedClasses, setSelectedClasses] = useState<string[]>([])
  const [savedIds, setSavedIds] = useState(initialSaved)
  const [classes, setClasses] = useState(initialClasses)
  const [classroom, setClassroom] = useState<ClassroomData | null>(null)
  const [activity, setActivity] = useState(initialActivity)
  const [lastSeen, setLastSeen] = useState<Record<string, string>>(initialLastSeen)
  const classesRef = useRef(classes)
  const openClassIdRef = useRef<string | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => setClasses(initialClasses), [initialClasses])
  useEffect(() => setSavedIds(initialSaved), [initialSaved])
  useEffect(() => setActivity(initialActivity), [initialActivity])
  useEffect(() => setLastSeen(initialLastSeen), [initialLastSeen])
  useEffect(() => { classesRef.current = classes }, [classes])
  useEffect(() => { openClassIdRef.current = classroom?.classRecord.id ?? null }, [classroom?.classRecord.id])

  const [modal, setModal] = useState<'class' | 'join' | 'resource' | 'profile' | null>(null)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState({ name: profile.name, avatarUrl: profile.avatarUrl })
  const [needsUsername, setNeedsUsername] = useState(!profile.hasUsername)

  useEffect(() => { setAccount({ name: profile.name, avatarUrl: profile.avatarUrl }) }, [profile.name, profile.avatarUrl])

  const activeProfile = useMemo<UserProfile>(() => ({ ...profile, name: account.name, avatarUrl: account.avatarUrl }), [profile, account])

  async function saveUsername(raw: string) {
    const validated = validateUsername(raw)
    if ('error' in validated) return validated.error
    const { data: updated, error } = await createClient()
      .from('profiles')
      .update({ display_name: validated.value, username_set_at: new Date().toISOString() })
      .eq('id', profile.id)
      .select('id')
    if (error || !updated?.length) return 'We could not save that username. Please try again.'
    setAccount((current) => ({ ...current, name: validated.value }))
    setNeedsUsername(false)
    router.refresh()
    return null
  }

  const resources = initialResources
  const savedResources = useMemo(() => resources.filter((resource) => savedIds.includes(resource.id)), [resources, savedIds])
  const fuse = useMemo(() => new Fuse(resources, { keys: ['title', 'description', 'subject', 'tags', 'resource_type', 'classes'], threshold: 0.42, ignoreLocation: true, minMatchCharLength: 2 }), [resources])
  const matches = useMemo(() => {
    const found = query.trim() ? fuse.search(query.trim()).map((item) => item.item) : resources
    return found.filter((item) => selectedClasses.length === 0 || selectedClasses.some((schoolClass) => item.classes?.includes(schoolClass)))
  }, [fuse, query, resources, selectedClasses])

  useEffect(() => {
    const supabase = createClient()
    const pushActivity = (item: ClassActivity) => {
      if (item.actorId === profile.id) return
      if (openClassIdRef.current === item.classId) return
      if (!classesRef.current.some((entry) => entry.id === item.classId)) return
      setActivity((current) => [item, ...current.filter((existing) => existing.key !== item.key)].slice(0, 80))
    }
    const channel = supabase.channel('workspace-class-activity')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_announcements' }, (payload) => {
        const row = payload.new as ClassAnnouncement
        pushActivity({ key: `announcement:${row.id}`, classId: row.class_id, kind: 'announcement', text: row.title, at: row.created_at, actorId: row.author_id })
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_meetings' }, (payload) => {
        const row = payload.new as ClassMeeting
        pushActivity({ key: `meeting:${row.id}`, classId: row.class_id, kind: 'meeting', text: row.title, at: row.created_at, actorId: row.created_by })
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_resources' }, (payload) => {
        const row = payload.new as ClassSharedResource
        const title = resources.find((resource) => resource.id === row.resource_id)?.title ?? 'A Vault resource'
        pushActivity({ key: `resource:${row.class_id}:${row.resource_id}:${row.created_at}`, classId: row.class_id, kind: 'resource', text: title, at: row.created_at, actorId: row.shared_by })
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_materials' }, (payload) => {
        const row = payload.new as ClassroomMaterial
        pushActivity({ key: `material:${row.id}`, classId: row.class_id, kind: 'material', text: row.file_name, at: row.created_at, actorId: row.uploader_id })
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'class_messages' }, (payload) => {
        const row = payload.new as ClassroomMessage
        if (row.body === CLASSROOM_BOARD_CLEAR_MARKER) return
        pushActivity({ key: `message:${row.id}`, classId: row.class_id, kind: 'message', text: row.body, at: row.created_at, actorId: row.sender_id })
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [profile.id, resources])

  const unreadByClass = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const item of activity) {
      if (item.actorId === profile.id) continue
      const seenAt = lastSeen[item.classId] ? Date.parse(lastSeen[item.classId]) : 0
      if (Date.parse(item.at) > seenAt) counts[item.classId] = (counts[item.classId] ?? 0) + 1
    }
    return counts
  }, [activity, lastSeen, profile.id])
  const unreadTotal = Object.values(unreadByClass).reduce((total, count) => total + count, 0)

  async function markAllRead() {
    const pending = Object.keys(unreadByClass)
    if (!pending.length) return
    const now = new Date().toISOString()
    setFailure('')
    const { error } = await createClient()
      .from('class_notification_reads')
      .upsert(pending.map((classId) => ({ class_id: classId, user_id: profile.id, last_seen_at: now })), { onConflict: 'class_id,user_id' })
    if (error) {
      setFailure('Notifications could not be marked as read. Please try again.')
      return
    }
    setLastSeen((current) => {
      const next = { ...current }
      for (const classId of pending) next[classId] = now
      return next
    })
  }

  async function toggleSaved(resourceId: string) {
    setFailure('')
    const hadSaved = savedIds.includes(resourceId)
    setSavedIds((current) => hadSaved ? current.filter((id) => id !== resourceId) : [...current, resourceId])
    const supabase = createClient()
    const result = hadSaved
      ? await supabase.from('resource_favourites').delete().eq('resource_id', resourceId).eq('user_id', profile.id)
      : await supabase.from('resource_favourites').insert({ user_id: profile.id, resource_id: resourceId })
    if (result.error) {
      setSavedIds((current) => hadSaved ? [...current, resourceId] : current.filter((id) => id !== resourceId))
      setFailure('That change could not be saved. Please try again.')
    }
  }

  const openClassroom = useCallback(async (classRecord: ClassRecord) => {
    setFailure('')
    const supabase = createClient()
    const classId = classRecord.id
    const [announcements, meetings, shared, materials, scene, messages] = await Promise.all([
      supabase.from('class_announcements').select('id,class_id,author_id,title,body,created_at').eq('class_id', classId).order('created_at', { ascending: false }).limit(50),
      supabase.from('class_meetings').select('id,class_id,created_by,title,meeting_url,starts_at,created_at').eq('class_id', classId).order('created_at', { ascending: false }).limit(30),
      supabase.from('class_resources').select('class_id,resource_id,shared_by,created_at').eq('class_id', classId).order('created_at', { ascending: false }).limit(60),
      supabase.from('class_materials').select('id,class_id,uploader_id,file_name,object_path,mime_type,byte_size,created_at').eq('class_id', classId).order('created_at', { ascending: false }).limit(80),
      supabase.from('class_board_scenes').select('class_id,updated_by,elements,files,updated_at').eq('class_id', classId).maybeSingle(),
      supabase.from('class_messages').select('id,class_id,sender_id,body,created_at').eq('class_id', classId).order('created_at', { ascending: true }).limit(80),
    ])
    if (announcements.error || meetings.error || shared.error || materials.error || scene.error || messages.error) {
      setFailure('The classroom could not be loaded. Check your class membership and try again.')
      return
    }
    let boardScene = scene.data as BoardScene | null
    if (!boardScene) {
      const legacy = await supabase.from('class_board_strokes').select('id,class_id,author_id,color,points,created_at').eq('class_id', classId).order('created_at', { ascending: true }).limit(500)
      if (!legacy.error && legacy.data?.length) {
        const elements = (legacy.data as LegacyBoardStroke[]).map(convertLegacyStroke).filter((element): element is ExcalidrawElement => element !== null)
        boardScene = { class_id: classId, updated_by: profile.id, elements, files: {}, updated_at: new Date(0).toISOString() }
      }
    }
    setClassroom({
      classRecord,
      announcements: (announcements.data ?? []) as ClassAnnouncement[],
      meetings: (meetings.data ?? []) as ClassMeeting[],
      sharedResources: (shared.data ?? []) as ClassSharedResource[],
      materials: (materials.data ?? []) as ClassroomMaterial[],
      messages: ((messages.data ?? []) as ClassroomMessage[]).filter((message) => message.body !== CLASSROOM_BOARD_CLEAR_MARKER),
      scene: boardScene,
    })
  }, [profile.id])

  function openClassroomById(classId: string) {
    const found = classesRef.current.find((item) => item.id === classId)
    if (found) void openClassroom(found)
  }

  const closeClassroom = useCallback(() => setClassroom(null), [])
  const markClassSeen = useCallback((classId: string, at: string) => {
    setLastSeen((current) => (current[classId] && Date.parse(current[classId]) >= Date.parse(at) ? current : { ...current, [classId]: at }))
  }, [])

  async function storeClassCover(classRecord: ClassRecord, file: File): Promise<string | null> {
    setFailure('')
    const result = await uploadClassCover(classRecord.id, profile.id, file)
    if ('error' in result) return result.error
    setClasses((current) => current.map((item) => (item.id === classRecord.id ? { ...item, cover_url: result.path } : item)))
    setClassroom((current) => current && current.classRecord.id === classRecord.id ? { ...current, classRecord: { ...current.classRecord, cover_url: result.path } } : current)
    if (classRecord.cover_url && classRecord.cover_url !== result.path) {
      void createClient().storage.from(CLASSROOM_BUCKET).remove([classRecord.cover_url])
    }
    return null
  }

  async function changeCardCover(classRecord: ClassRecord, file: File) {
    setNotice('')
    const error = await storeClassCover(classRecord, file)
    if (error) setFailure(error)
    else setNotice(`Cover updated for ${classRecord.name}.`)
  }

  async function createClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setFailure(''); setNotice('')
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '').trim()
    const description = String(form.get('description') ?? '').trim()
    const subject = String(form.get('subject') ?? '').trim()
    const year = String(form.get('school_class') ?? '').trim()
    const cover = form.get('cover')
    const supabase = createClient()
    const { data, error } = await supabase.rpc('create_class_with_owner', {
      class_name: name,
      class_description: description,
      class_subject: subject,
      class_year: year || null,
      class_cover: null,
      public_visibility: false,
    })
    if (error || !data) setFailure('We could not create that class. Check the details and try again.')
    else {
      let coverProblem = ''
      if (cover instanceof File && cover.size > 0) {
        const uploaded = await uploadClassCover(String(data), profile.id, cover)
        if ('error' in uploaded) coverProblem = ` ${uploaded.error}`
      }
      setNotice(`Your class is ready. Share the invitation code with classmates.${coverProblem}`)
      setModal(null)
      router.refresh()
    }
    setBusy(false)
  }

  async function joinClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setFailure(''); setNotice('')
    const invite = String(new FormData(event.currentTarget).get('invite_code') ?? '').trim()
    const { error } = await createClient().rpc('join_class_by_invite', { invite_code_input: invite })
    if (error) setFailure('We could not find that invitation. Check the code and try again.')
    else { setNotice('You joined the class.'); setModal(null); router.refresh() }
    setBusy(false)
  }

  async function addResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setFailure(''); setNotice('')
    const form = new FormData(event.currentTarget)
    const resourceUrl = String(form.get('resource_url') ?? '').trim()
    try {
      const parsed = new URL(resourceUrl)
      if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('Invalid URL')
    } catch {
      setFailure('Enter a valid web address for the resource.')
      setBusy(false)
      return
    }
    const classesFor = form.getAll('classes').map(String)
    const tags = String(form.get('tags') ?? '').split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, 12)
    const { error } = await createClient().from('resources').insert({
      title: String(form.get('title') ?? '').trim(),
      description: String(form.get('description') ?? '').trim(),
      resource_type: String(form.get('resource_type') ?? 'Other'),
      subject: String(form.get('subject') ?? '').trim(),
      classes: classesFor,
      tags,
      cover_url: String(form.get('cover_url') ?? '').trim() || null,
      resource_url: resourceUrl,
      visibility: String(form.get('visibility') ?? 'school'),
      uploader_id: profile.id,
    })
    if (error) setFailure('We could not publish this resource. Only verified teachers can contribute to the Central Vault.')
    else { setNotice('Resource added to the Central Vault.'); setModal(null); router.refresh() }
    setBusy(false)
  }

  const title = active === 'dashboard' ? 'Your learning space' : active === 'backpack' ? 'Your Backpack' : active === 'search' ? 'Central Vault' : active === 'buddies' ? 'Study buddies' : 'Your classes'
  const welcome = account.name.split(/[ ._-]/)[0]
  const notifications = (
    <ClassNotifications
      items={activity}
      classes={classes}
      lastSeen={lastSeen}
      profileId={profile.id}
      onOpenClass={openClassroomById}
      onMarkAllRead={() => void markAllRead()}
    />
  )

  return (
    <main className="workspace-shell">
      <aside className="workspace-sidebar">
        <a className="brand brand-sidebar" href="/workspace"><Image className="brand-mark" src="/argentum-logo.png" alt="" width={34} height={34} /><span>SCHOLAR <b>VAULT</b></span></a>
        <span className="sidebar-label">YOUR SPACE</span>
        <nav className="sidebar-nav" aria-label="Workspace sections">
          {tabs.map((tab) => (
            <button key={tab.value} className={active === tab.value ? 'sidebar-link active' : 'sidebar-link'} onClick={() => { setActive(tab.value); setFailure(''); setNotice('') }}>
              {tab.icon}
              <span>{tab.label}</span>
              {tab.value === 'backpack' && savedIds.length > 0 && <small>{savedIds.length}</small>}
              {tab.value === 'classes' && unreadTotal > 0 && <small aria-label={`${unreadTotal} unread class updates`}>{unreadTotal > 99 ? '99+' : unreadTotal}</small>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <button type="button" className="sidebar-account" onClick={() => setModal('profile')} aria-label="Open your profile">
              <UserAvatar userId={profile.id} name={account.name} avatarUrl={account.avatarUrl} size={32} />
              <span className="user-name"><b>{account.name}</b><small>{profile.role === 'teacher' ? 'Teacher' : 'Student'}{profile.admissionNumber ? ` · ${profile.admissionNumber}` : ''}</small></span>
            </button>
            <form action="/auth/signout" method="post"><button className="icon-button" aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></form>
          </div>
        </div>
      </aside>

      <div className="workspace-main">
        <header className="workspace-topbar">
          <div className="breadcrumb"><span>Scholar Vault</span><span className="breadcrumb-sep">/</span><b>{title}</b></div>
          <div className="topbar-right">
            {notifications}
            <span className="school-status"><span /> LJC community</span>
            <button type="button" className="top-account" onClick={() => setModal('profile')} aria-label="Open your profile">
              <UserAvatar userId={profile.id} name={account.name} avatarUrl={account.avatarUrl} size={30} />
            </button>
          </div>
        </header>
        <div className="mobile-workspace-brand">
          <a className="brand" href="/workspace"><Image className="brand-mark" src="/argentum-logo.png" alt="" width={34} height={34} /><span>SCHOLAR <b>VAULT</b></span></a>
          <div className="mobile-brand-actions">
            <ClassNotifications
              variant="mobile"
              items={activity}
              classes={classes}
              lastSeen={lastSeen}
              profileId={profile.id}
              onOpenClass={openClassroomById}
              onMarkAllRead={() => void markAllRead()}
            />
            <button className="mobile-nav-toggle" onClick={() => setActive('search')} aria-label="Search resources"><Search size={18} /></button>
          </div>
        </div>

        <div className="workspace-content">
          {failure && <div className="workspace-alert alert-error" role="alert">{failure}<button onClick={() => setFailure('')} aria-label="Dismiss"><X size={15} /></button></div>}
          {notice && <div className="workspace-alert alert-success" role="status"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
          <div className="workspace-switcher">
            <RubberSegment items={tabs} value={active} defaultValue="dashboard" onChange={(value: string) => setActive(value)} aria-label="Scholar Vault sections" size="md" trackColor="#151b19" thumbColor="#b7d957" textColor="#f2f4ef" activeTextColor="#151b19" />
          </div>

          {active === 'dashboard' && (
            <Dashboard
              profile={activeProfile}
              welcome={welcome}
              savedResources={savedResources}
              resources={resources}
              classes={classes}
              unreadByClass={unreadByClass}
              onOpenClass={(classRecord) => void openClassroom(classRecord)}
              onSelect={setActive}
            />
          )}

          {active === 'search' && (
            <section className="view-section">
              <div className="view-heading">
                <div>
                  <span className="eyebrow"><span className="eyebrow-dot" /> FIND SOMETHING GOOD</span>
                  <h1>Central Vault</h1>
                  <p>Study resources, chosen for the way you learn.</p>
                </div>
                {profile.role === 'teacher' && <button className="button button-dark" onClick={() => setModal('resource')}><Plus size={17} /> Add a resource</button>}
              </div>
              <div className="search-toolbar">
                <div className={`vault-search ${searchOpen || query ? 'expanded' : ''}`} onClick={(event) => { if ((event.target as HTMLElement).closest('button')) return; searchInputRef.current?.focus() }}>
                  <Search size={19} />
                  <input ref={searchInputRef} aria-label="Search learning resources" placeholder="Search books, subjects, notes…" value={query} onFocus={() => setSearchOpen(true)} onChange={(event) => setQuery(event.target.value)} />
                  <button className="search-clear" onClick={() => { setQuery(''); setSearchOpen(false) }} aria-label="Clear search"><X size={16} /></button>
                </div>
                <button className={`filter-toggle ${filtersOpen ? 'selected' : ''}`} onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen}>
                  <Filter size={16} /><span>Filter</span>{selectedClasses.length > 0 && <i>{selectedClasses.length}</i>}
                </button>
                <span className="result-count">{matches.length} {matches.length === 1 ? 'resource' : 'resources'}</span>
              </div>
              {filtersOpen && (
                <div className="class-filters">
                  <div><b>Recommended classes</b><span>Select any that apply</span></div>
                  <div className="filter-options">
                    {classOptions.map((item) => (
                      <button key={item} className={selectedClasses.includes(item) ? 'filter-chip selected' : 'filter-chip'} onClick={() => setSelectedClasses((current) => current.includes(item) ? current.filter((value) => value !== item) : [...current, item])}>{item}</button>
                    ))}
                  </div>
                  {selectedClasses.length > 0 && <button className="clear-filters" onClick={() => setSelectedClasses([])}>Clear all</button>}
                </div>
              )}
              <ResourceGrid items={matches} savedIds={savedIds} onSave={toggleSaved} emptyText={query || selectedClasses.length ? 'Try another search or clear the class filters.' : 'Resources added by your teachers will appear here.'} />
            </section>
          )}

          {active === 'backpack' && (
            <section className="view-section">
              <div className="view-heading">
                <div>
                  <span className="eyebrow"><span className="eyebrow-dot" /> YOUR PERSONAL LIBRARY</span>
                  <h1>Your Backpack</h1>
                  <p>A place for the resources you want to keep close.</p>
                </div>
                <button className="button button-light" onClick={() => setActive('search')}><Search size={16} /> Find resources</button>
              </div>
              <div className="backpack-intro">
                <div className="backpack-mark"><Bookmark size={21} /></div>
                <div><b>{savedResources.length} saved {savedResources.length === 1 ? 'resource' : 'resources'}</b><span>Your saved materials stay synced to your school account.</span></div>
                <ArrowDown size={18} />
              </div>
              <ResourceGrid items={savedResources} savedIds={savedIds} onSave={toggleSaved} emptyText="Your Backpack is ready when you are. Explore the Vault and save a resource to get started." />
            </section>
          )}

          {active === 'buddies' ? (
            <StudyBuddies profile={activeProfile} initialRequests={initialBuddyRequests} initialSessions={initialStudySessions} />
          ) : active === 'classes' && (
            <section className="view-section">
              <div className="view-heading">
                <div>
                  <span className="eyebrow"><span className="eyebrow-dot" /> LEARNING TOGETHER</span>
                  <h1>Your classes</h1>
                  <p>Small communities make big ideas possible.</p>
                </div>
                <div className="button-row">
                  <button className="button button-light" onClick={() => setModal('join')}><ArrowDown size={16} /> Join a class</button>
                  <button className="button button-dark" onClick={() => setModal('class')}><Plus size={17} /> Create class</button>
                </div>
              </div>

              {classes.length ? (
                <div className="class-grid">
                  {classes.map((item, index) => {
                    const isOwner = item.owner_id === profile.id
                    const cover = classCoverSrc(item)
                    const unread = unreadByClass[item.id] ?? 0
                    return (
                      <article className="class-card" key={item.id}>
                        <div className="class-cover-wrap">
                          <button
                            type="button"
                            className={`class-cover cover-${index % 4}${cover ? ' has-image' : ''}`}
                            data-crosshair-tone={cover ? 'dark' : undefined}
                            onClick={() => void openClassroom(item)}
                            aria-label={`Open the ${item.name} classroom`}
                          >
                            {cover && <img className="class-cover-img" src={cover} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} />}
                            <span className="class-cover-subject">{item.subject || 'Learning space'}</span>
                            <span className="class-monogram" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>
                            <span className="class-year">{item.school_class || 'Community class'}</span>
                          </button>
                          {unread > 0 && <span className="class-unread">{unread > 9 ? '9+' : unread} new</span>}
                          {isOwner && (
                            <label className="class-cover-edit" title={cover ? 'Change cover image' : 'Add cover image'}>
                              <Camera size={14} />
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                aria-label={`${cover ? 'Change' : 'Add'} cover image for ${item.name}`}
                                onChange={(event) => {
                                  const file = event.target.files?.[0]
                                  event.target.value = ''
                                  if (file) void changeCardCover(item, file)
                                }}
                              />
                            </label>
                          )}
                        </div>
                        <div className="class-card-content">
                          <h2><button type="button" className="class-title-button" onClick={() => void openClassroom(item)}>{item.name}</button></h2>
                          <p>{item.description || 'A space to share ideas and learn together.'}</p>
                          <div className="class-card-meta">
                            <span><Users size={14} /> Learning community</span>
                            <button className="invite-code" onClick={() => navigator.clipboard?.writeText(item.invite_code)} title="Copy invite code"><span>CODE</span>{item.invite_code}</button>
                          </div>
                          <div className="class-card-actions">
                            <button className="class-open-button" onClick={() => void openClassroom(item)}>Open classroom <ArrowRight size={14} /></button>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <div className="empty-state class-empty">
                  <div className="empty-illustration"><Users size={25} /></div>
                  <h2>Your classes start here</h2>
                  <p>Create a space for your group or join classmates with an invitation code.</p>
                  <div className="button-row">
                    <button className="button button-dark" onClick={() => setModal('class')}><Plus size={16} /> Create a class</button>
                    <button className="button button-light" onClick={() => setModal('join')}>Join with a code</button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
        <footer className="workspace-footer"><span>Scholar Vault · Loyola Jesuit College</span><span>Learning has no limits.</span></footer>
      </div>

      {modal && (
        <Modal title={modal === 'class' ? 'Create a class' : modal === 'join' ? 'Join a class' : modal === 'profile' ? 'Your profile' : 'Add a resource'} onClose={() => { setModal(null); setFailure('') }}>
          {modal === 'profile' ? (
            <ProfileDialog
              profile={{ id: profile.id, name: account.name, avatarUrl: account.avatarUrl }}
              onClose={() => setModal(null)}
              onSaved={(changes) => { setAccount(changes); router.refresh() }}
            />
          ) : modal === 'class' ? (
            <form className="modal-form" onSubmit={createClass}>
              <p>Give your learning community a name. You can invite others once it&apos;s ready.</p>
              <label>Class name<input name="name" maxLength={120} placeholder="e.g. Biology revision group" required /></label>
              <label>Subject<input name="subject" maxLength={120} placeholder="e.g. Biology" /></label>
              <label>Class year<select name="school_class"><option value="">Not specified</option>{classOptions.map((year) => <option key={year}>{year}</option>)}</select></label>
              <label>Cover image <span className="label-optional">optional · PNG, JPG or WebP up to 5 MB</span><input name="cover" type="file" accept="image/png,image/jpeg,image/webp" /></label>
              <label>Description<textarea name="description" maxLength={2000} rows={3} placeholder="What will your class learn together?" /></label>
              <div className="modal-actions">
                <button type="button" className="button button-light" onClick={() => setModal(null)}>Cancel</button>
                <button className="button button-dark" disabled={busy}>{busy ? 'Creating…' : 'Create class'}<ArrowRight size={16} /></button>
              </div>
            </form>
          ) : modal === 'join' ? (
            <form className="modal-form" onSubmit={joinClass}>
              <p>Enter the invitation code shared by the class owner.</p>
              <label>Invitation code<input name="invite_code" maxLength={32} placeholder="e.g. 84F2AB19C301" autoCapitalize="characters" required /></label>
              <div className="modal-actions">
                <button type="button" className="button button-light" onClick={() => setModal(null)}>Cancel</button>
                <button className="button button-dark" disabled={busy}>{busy ? 'Joining…' : 'Join class'}<ArrowRight size={16} /></button>
              </div>
            </form>
          ) : (
            <form className="modal-form" onSubmit={addResource}>
              <p>Share a trusted learning resource with the school community.</p>
              <label>Resource title<input name="title" maxLength={180} required /></label>
              <label>Resource link<input name="resource_url" type="url" placeholder="https://…" required /></label>
              <label>Cover image link <span className="label-optional">optional</span><input name="cover_url" type="url" placeholder="https://…" /></label>
              <label>Resource type<select name="resource_type">{resourceKinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
              <label>Subject<input name="subject" maxLength={120} /></label>
              <label>Recommended classes<div className="modal-class-options">{classOptions.map((year) => <label key={year} className="checkbox-label"><input type="checkbox" name="classes" value={year} />{year}</label>)}</div></label>
              <label>Tags <span className="label-optional">comma separated</span><input name="tags" placeholder="algebra, revision, term 2" /></label>
              <label>Description<textarea name="description" maxLength={2000} rows={3} /></label>
              <label>Visibility<select name="visibility"><option value="school">Students and teachers</option><option value="teachers">Teachers only</option></select></label>
              <div className="modal-actions">
                <button type="button" className="button button-light" onClick={() => setModal(null)}>Cancel</button>
                <button className="button button-dark" disabled={busy}>{busy ? 'Publishing…' : 'Publish resource'}<ArrowRight size={16} /></button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {classroom && (
        <ClassroomDialog
          key={classroom.classRecord.id}
          data={classroom}
          profileId={profile.id}
          profileName={account.name}
          profileAvatarUrl={account.avatarUrl}
          resources={resources}
          lastSeenAt={lastSeen[classroom.classRecord.id] ?? null}
          onClose={closeClassroom}
          onSeen={markClassSeen}
          onCoverChange={storeClassCover}
        />
      )}

      {needsUsername && <UsernameDialog initialName={profile.name} onSave={saveUsername} />}
    </main>
  )
}

function Dashboard({
  profile, welcome, savedResources, resources, classes, unreadByClass, onOpenClass, onSelect,
}: {
  profile: UserProfile
  welcome: string
  savedResources: ResourceRecord[]
  resources: ResourceRecord[]
  classes: ClassRecord[]
  unreadByClass: Record<string, number>
  onOpenClass: (classRecord: ClassRecord) => void
  onSelect: (value: string) => void
}) {
  const suggestions = savedResources.length ? savedResources.slice(0, 3) : resources.slice(0, 3)
  return (
    <section className="dashboard-view">
      <div className="dashboard-greeting">
        <div>
          <span className="eyebrow"><span className="eyebrow-dot" /> YOUR SCHOLAR VAULT</span>
          <h1>Good to see you,<br /><em>{welcome}.</em></h1>
          <p>{profile.role === 'student' && profile.admissionNumber ? `Admission ${profile.admissionNumber} · Class assignment is not configured yet.` : profile.role === 'teacher' ? 'Your teaching community is ready to explore.' : 'Make room for your next good idea.'}</p>
        </div>
        <div className="dashboard-date"><span>YOUR SPACE</span><b>{new Intl.DateTimeFormat('en', { weekday: 'long' }).format(new Date())}</b><small>One good thing at a time.</small></div>
      </div>
      <div className="dashboard-quick-actions">
        <button className="quick-action primary-action" onClick={() => onSelect('search')}><span><Search size={19} /></span><b>Explore the Vault</b><small>Find something worth learning</small><ArrowUpRight size={17} /></button>
        <button className="quick-action" onClick={() => onSelect('backpack')}><span><Bookmark size={19} /></span><b>Your Backpack</b><small>{savedResources.length ? `${savedResources.length} resources saved` : 'Your library is waiting'}</small><ArrowUpRight size={17} /></button>
        <button className="quick-action" onClick={() => onSelect('classes')}><span><Users size={19} /></span><b>Learning together</b><small>{classes.length ? `${classes.length} class spaces` : 'Create or join a class'}</small><ArrowUpRight size={17} /></button>
      </div>
      <div className="dashboard-lower">
        <section className="dashboard-panel">
          <div className="panel-heading">
            <div><span className="panel-kicker">KEEP CLOSE</span><h2>{savedResources.length ? 'From your Backpack' : 'Resources to explore'}</h2></div>
            <button className="panel-link" onClick={() => onSelect(savedResources.length ? 'backpack' : 'search')}>{savedResources.length ? 'See all' : 'Browse Vault'} <ArrowRight size={15} /></button>
          </div>
          {suggestions.length ? (
            <div className="recent-list">
              {suggestions.map((item) => (
                <div className="recent-row" key={item.id}>
                  <div className="recent-icon"><FileText size={17} /></div>
                  <div className="recent-text"><b>{item.title}</b><small>{item.resource_type} · {item.subject || 'General'}</small></div>
                  <a href={item.resource_url} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`}><ArrowUpRight size={16} /></a>
                </div>
              ))}
            </div>
          ) : (
            <div className="panel-empty">
              <div className="empty-orbit"><Bookmark size={20} /></div>
              <div>
                <b>{resources.length ? 'Your Backpack is ready.' : 'No resources have been shared yet.'}</b>
                <p>{resources.length ? 'Save useful resources from the Vault and find them here whenever you need them.' : 'Resources shared by your teachers will appear in the Central Vault.'}</p>
                <button className="inline-link" onClick={() => onSelect('search')}>Discover resources <ArrowRight size={14} /></button>
              </div>
            </div>
          )}
        </section>
        <section className="dashboard-panel classes-panel">
          <div className="panel-heading">
            <div><span className="panel-kicker">YOUR PEOPLE</span><h2>Learning together</h2></div>
            <button className="panel-link" onClick={() => onSelect('classes')}>Your classes <ArrowRight size={15} /></button>
          </div>
          {classes.length ? classes.slice(0, 2).map((item, index) => {
            const unread = unreadByClass[item.id] ?? 0
            return (
              <button type="button" className="mini-class mini-class-button" key={item.id} onClick={() => onOpenClass(item)} aria-label={`Open the ${item.name} classroom${unread ? `, ${unread} unread` : ''}`}>
                <span className={`mini-class-mark mini-${index}`}>{item.name.slice(0, 1)}</span>
                <span><b>{item.name}</b><small>{item.subject || 'Learning space'}</small></span>
                {unread > 0 ? <i className="mini-class-unread">{unread > 9 ? '9+' : unread}</i> : <ArrowUpRight size={16} />}
              </button>
            )
          }) : (
            <div className="panel-empty compact">
              <div className="empty-orbit"><Users size={20} /></div>
              <div>
                <b>Good ideas grow together.</b>
                <p>Create a class or join a space with an invitation code.</p>
                <button className="inline-link" onClick={() => onSelect('classes')}>Explore classes <ArrowRight size={14} /></button>
              </div>
            </div>
          )}
        </section>
      </div>
      <div className="dashboard-note">
        <ShieldCheck size={17} /><span>Your account is connected to Loyola Jesuit College.</span><span className="note-divider" />
        <span>{profile.role === 'teacher' ? 'Teacher account' : 'Student account'}</span><span className="note-spacer" />
        <button onClick={() => onSelect('search')}>Browse resources <ArrowRight size={14} /></button>
      </div>
    </section>
  )
}

function ResourceGrid({ items, savedIds, onSave, emptyText }: { items: ResourceRecord[]; savedIds: string[]; onSave: (id: string) => void; emptyText: string }) {
  if (!items.length) return <div className="empty-state resource-empty"><div className="empty-illustration"><BookOpen size={25} /></div><h2>Nothing on this shelf just yet</h2><p>{emptyText}</p></div>
  return (
    <div className="resource-grid">
      {items.map((item, index) => (
        <article className="resource-card" key={item.id}>
          <a className={`resource-art resource-art-${index % 4}`} href={item.resource_url} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`}>
            <span className="resource-art-tag">{item.resource_type}</span>
            {item.cover_url ? <img src={item.cover_url} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.display = 'none' }} /> : <div className="resource-art-mark"><BookOpen size={28} strokeWidth={1.4} /></div>}
            <span className="resource-art-open"><ArrowUpRight size={17} /></span>
          </a>
          <div className="resource-card-body">
            <div className="resource-subject">{item.subject || 'GENERAL STUDIES'}</div>
            <h2><a href={item.resource_url} target="_blank" rel="noreferrer">{item.title}</a></h2>
            <p>{item.description || 'A learning resource shared with the school community.'}</p>
            <div className="resource-card-bottom">
              <div className="resource-class-tags">
                {(item.classes ?? []).slice(0, 3).map((schoolClass) => <span key={schoolClass}>{schoolClass}</span>)}
                {!item.classes?.length && <span>All classes</span>}
              </div>
              <button className={savedIds.includes(item.id) ? 'save-resource saved' : 'save-resource'} onClick={() => onSave(item.id)} aria-label={savedIds.includes(item.id) ? `Remove ${item.title} from Backpack` : `Save ${item.title} to Backpack`} title={savedIds.includes(item.id) ? 'Saved to Backpack' : 'Save to Backpack'}>
                <Bookmark size={17} fill={savedIds.includes(item.id) ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-heading">
        <div className="modal-header">
          <div><span className="panel-kicker">SCHOLAR VAULT</span><h2 id="modal-heading">{title}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
        </div>
        {children}
      </section>
    </div>
  )
}
