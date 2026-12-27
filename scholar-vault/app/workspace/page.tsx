import Image from 'next/image'
import { redirect } from 'next/navigation'
import WorkspaceApp from '@/components/workspace-app'
import type { BuddyRequest, StudySession } from '@/components/study-buddies'
import { createClient } from '@/lib/supabase/server'
import { isAllowedPortalEmail } from '@/lib/portal-access'
import {
  CLASSROOM_BOARD_CLEAR_MARKER,
  type ClassActivity,
  type ClassAnnouncement,
  type ClassMeeting,
  type ClassRecord,
  type ClassSharedResource,
  type ClassroomMaterial,
  type ClassroomMessage,
  type ResourceRecord,
} from '@/lib/classroom'

export default async function WorkspacePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !isAllowedPortalEmail(user.email)) redirect('/')

  const [{ data: profile }, { data: resources }, { data: saved }, { data: classes }, { data: buddyRequests }, { data: studySessions }] = await Promise.all([
    supabase.from('profiles').select('id,display_name,account_type,admission_number,avatar_url,username_set_at').eq('id', user.id).maybeSingle(),
    supabase.from('resources').select('id,title,description,resource_type,subject,classes,tags,cover_url,resource_url,visibility,uploader_id,created_at').order('created_at', { ascending: false }).limit(100),
    supabase.from('resource_favourites').select('resource_id').eq('user_id', user.id),
    supabase.from('classes').select('id,name,description,subject,school_class,cover_url,invite_code,owner_id,created_at').order('created_at', { ascending: false }).limit(50),
    supabase.rpc('get_my_study_buddy_requests'),
    supabase.from('study_sessions').select('id,request_id,created_by,title,starts_at,duration_minutes,location,meeting_url,status,created_at').order('starts_at', { ascending: true }).limit(50),
  ])

  if (!profile) return <main className="profile-pending"><Image className="profile-pending-mark" src="/argentum-logo.png" alt="" width={52} height={52} /><h1>Your school profile is getting ready</h1><p>Once your school email is confirmed, Scholar Vault will finish setting up your account. Sign out and back in after confirming.</p><form action="/auth/signout" method="post"><button className="button button-dark" type="submit">Sign out</button></form></main>

  const resourceList = (resources ?? []) as ResourceRecord[]
  const classList = (classes ?? []) as ClassRecord[]
  const classIds = classList.map((item) => item.id)
  let initialActivity: ClassActivity[] = []
  const initialLastSeen: Record<string, string> = {}

  if (classIds.length) {
    const [announcements, meetings, shared, materials, messages, reads] = await Promise.all([
      supabase.from('class_announcements').select('id,class_id,author_id,title,created_at').in('class_id', classIds).order('created_at', { ascending: false }).limit(60),
      supabase.from('class_meetings').select('id,class_id,created_by,title,created_at').in('class_id', classIds).order('created_at', { ascending: false }).limit(40),
      supabase.from('class_resources').select('class_id,resource_id,shared_by,created_at').in('class_id', classIds).order('created_at', { ascending: false }).limit(40),
      supabase.from('class_materials').select('id,class_id,uploader_id,file_name,created_at').in('class_id', classIds).order('created_at', { ascending: false }).limit(40),
      supabase.from('class_messages').select('id,class_id,sender_id,body,created_at').in('class_id', classIds).order('created_at', { ascending: false }).limit(80),
      supabase.from('class_notification_reads').select('class_id,last_seen_at').eq('user_id', user.id),
    ])
    const resourceTitles = new Map(resourceList.map((item) => [item.id, item.title]))
    const items: ClassActivity[] = []
    for (const row of (announcements.data ?? []) as Pick<ClassAnnouncement, 'id' | 'class_id' | 'author_id' | 'title' | 'created_at'>[]) {
      items.push({ key: `announcement:${row.id}`, classId: row.class_id, kind: 'announcement', text: row.title, at: row.created_at, actorId: row.author_id })
    }
    for (const row of (meetings.data ?? []) as Pick<ClassMeeting, 'id' | 'class_id' | 'created_by' | 'title' | 'created_at'>[]) {
      items.push({ key: `meeting:${row.id}`, classId: row.class_id, kind: 'meeting', text: row.title, at: row.created_at, actorId: row.created_by })
    }
    for (const row of (shared.data ?? []) as ClassSharedResource[]) {
      items.push({ key: `resource:${row.class_id}:${row.resource_id}:${row.created_at}`, classId: row.class_id, kind: 'resource', text: resourceTitles.get(row.resource_id) ?? 'A Vault resource', at: row.created_at, actorId: row.shared_by })
    }
    for (const row of (materials.data ?? []) as Pick<ClassroomMaterial, 'id' | 'class_id' | 'uploader_id' | 'file_name' | 'created_at'>[]) {
      items.push({ key: `material:${row.id}`, classId: row.class_id, kind: 'material', text: row.file_name, at: row.created_at, actorId: row.uploader_id })
    }
    for (const row of (messages.data ?? []) as Pick<ClassroomMessage, 'id' | 'class_id' | 'sender_id' | 'body' | 'created_at'>[]) {
      if (row.body === CLASSROOM_BOARD_CLEAR_MARKER) continue
      items.push({ key: `message:${row.id}`, classId: row.class_id, kind: 'message', text: row.body, at: row.created_at, actorId: row.sender_id })
    }
    initialActivity = items.sort((left, right) => Date.parse(right.at) - Date.parse(left.at)).slice(0, 60)
    for (const row of (reads.data ?? []) as { class_id: string; last_seen_at: string }[]) initialLastSeen[row.class_id] = row.last_seen_at
  }

  return <WorkspaceApp
    profile={{ id: profile.id, name: profile.display_name || user.email?.split('@')[0] || 'Scholar', role: profile.account_type, admissionNumber: profile.admission_number, avatarUrl: profile.avatar_url ?? null, hasUsername: Boolean(profile.username_set_at) }}
    initialResources={resourceList}
    initialSaved={(saved ?? []).map((item) => item.resource_id)}
    initialClasses={classList}
    initialBuddyRequests={(buddyRequests ?? []) as BuddyRequest[]}
    initialStudySessions={(studySessions ?? []) as StudySession[]}
    initialActivity={initialActivity}
    initialLastSeen={initialLastSeen}
  />
}
