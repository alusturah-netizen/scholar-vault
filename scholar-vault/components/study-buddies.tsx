'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { CalendarDays, Check, Clock3, Search, UserPlus, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import UserAvatar from '@/components/user-avatar'

type Profile = { id: string; name: string; role: string }
export type BuddyRequest = {
  request_id: string
  sender_id: string
  recipient_id: string
  partner_id: string
  partner_name: string
  partner_avatar_url: string | null
  shared_class: string | null
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
}
export type StudySession = {
  id: string
  request_id: string
  created_by: string
  title: string
  starts_at: string
  duration_minutes: number
  location: string
  meeting_url: string | null
  status: 'scheduled' | 'cancelled'
  created_at: string
}
type SearchResult = { user_id: string; display_name: string; account_type: string; shared_class: string; avatar_url: string | null }
type Props = { profile: Profile; initialRequests: BuddyRequest[]; initialSessions: StudySession[] }

export default function StudyBuddies({ profile, initialRequests, initialSessions }: Props) {
  const router = useRouter()
  const [requests, setRequests] = useState(initialRequests)
  const [sessions, setSessions] = useState(initialSessions)
  const [searchText, setSearchText] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [selectedBuddy, setSelectedBuddy] = useState<BuddyRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  useEffect(() => setRequests(initialRequests), [initialRequests])
  useEffect(() => setSessions(initialSessions), [initialSessions])

  const accepted = useMemo(() => requests.filter((request) => request.status === 'accepted'), [requests])
  const pending = useMemo(() => requests.filter((request) => request.status === 'pending'), [requests])
  const upcoming = useMemo(() => sessions.filter((session) => session.status === 'scheduled' && new Date(session.starts_at) >= new Date()).sort((a, b) => a.starts_at.localeCompare(b.starts_at)), [sessions])

  async function refreshRequests() {
    const { data } = await createClient().rpc('get_my_study_buddy_requests')
    if (data) setRequests(data as BuddyRequest[])
    router.refresh()
  }

  async function searchPeople(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = searchText.trim()
    if (query.length < 2) return
    setBusy(true)
    setFeedback('')
    const { data, error } = await createClient().rpc('search_study_buddies', { search_text: query })
    const uniqueResults = new Map<string, SearchResult>()
    for (const person of (data ?? []) as SearchResult[]) if (!uniqueResults.has(person.user_id)) uniqueResults.set(person.user_id, person)
    setResults([...uniqueResults.values()])
    if (error) setFeedback('Classmate search is unavailable right now. Please try again.')
    setBusy(false)
  }

  async function sendRequest(person: SearchResult) {
    setBusy(true)
    setFeedback('')
    const { error } = await createClient().from('study_buddy_requests').insert({ sender_id: profile.id, recipient_id: person.user_id })
    if (error) setFeedback('A request is already open with this classmate, or they are already connected.')
    else {
      setFeedback(`Study buddy request sent to ${person.display_name}.`)
      await refreshRequests()
    }
    setBusy(false)
  }

  async function respond(request: BuddyRequest, status: 'accepted' | 'declined') {
    setBusy(true)
    const { data, error } = await createClient().rpc('respond_to_study_buddy_request', { request_id: request.request_id, next_status: status })
    if (error || !data) setFeedback('That request could not be updated. Please refresh and try again.')
    else await refreshRequests()
    setBusy(false)
  }

  async function createSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedBuddy) return
    const form = new FormData(event.currentTarget)
    const title = String(form.get('title') ?? '').trim()
    const startsAt = new Date(String(form.get('starts_at') ?? ''))
    const duration = Number(form.get('duration_minutes') ?? 60)
    const location = String(form.get('location') ?? '').trim()
    const meetingUrl = String(form.get('meeting_url') ?? '').trim()
    if (!title || Number.isNaN(startsAt.getTime()) || startsAt.getTime() <= Date.now() || !Number.isInteger(duration) || duration < 15 || duration > 240) {
      setFeedback('Choose a title, a future start time, and a duration from 15 to 240 minutes.')
      return
    }
    if (meetingUrl) {
      try { const url = new URL(meetingUrl); if (!['https:', 'http:'].includes(url.protocol)) throw new Error() }
      catch { setFeedback('Use a valid http or https meeting link.'); return }
    }
    setBusy(true)
    setFeedback('')
    const { data, error } = await createClient().from('study_sessions').insert({
      request_id: selectedBuddy.request_id, created_by: profile.id, title, starts_at: startsAt.toISOString(), duration_minutes: duration, location, meeting_url: meetingUrl || null,
    }).select('id,request_id,created_by,title,starts_at,duration_minutes,location,meeting_url,status,created_at').single()
    if (error || !data) setFeedback('The study session could not be scheduled. Try again.')
    else {
      setSessions((current) => [...current, data as StudySession])
      setSelectedBuddy(null)
      setFeedback(`Session scheduled with ${selectedBuddy.partner_name}.`)
      router.refresh()
    }
    setBusy(false)
  }

  async function cancelSession(session: StudySession) {
    const { error } = await createClient().from('study_sessions').update({ status: 'cancelled' }).eq('id', session.id).eq('created_by', profile.id)
    if (error) setFeedback('That session could not be cancelled.')
    else setSessions((current) => current.map((item) => item.id === session.id ? { ...item, status: 'cancelled' } : item))
  }

  function relationshipFor(userId: string) {
    return requests.find((request) => request.partner_id === userId && request.status !== 'declined')
  }

  return (
    <section className="view-section study-buddies-view">
      <div className="view-heading"><div><span className="eyebrow"><span className="eyebrow-dot" /> LEARN WITH A FRIEND</span><h1>Study buddies</h1><p>Find classmates you know and make a plan to study together.</p></div></div>
      {feedback && <div className="buddy-feedback" role="status">{feedback}<button className="icon-button" aria-label="Dismiss message" onClick={() => setFeedback('')}><X size={14} /></button></div>}
      <div className="buddy-layout">
        <div className="buddy-main-column">
          <section className="buddy-panel buddy-search-panel"><div className="buddy-panel-heading"><div><span className="panel-kicker">CLASSMATE FINDER</span><h2>Who are you studying with?</h2><p>Search only shows classmates who share one of your classes.</p></div><span className="buddy-panel-icon"><Search size={18} /></span></div>
            <form className="buddy-search-form" onSubmit={searchPeople}><label className="sr-only" htmlFor="buddy-search">Search by classmate name</label><input id="buddy-search" value={searchText} onChange={(event) => setSearchText(event.target.value)} maxLength={64} minLength={2} placeholder="Search by name…" /><button className="button button-dark" disabled={busy || searchText.trim().length < 2}><Search size={15} /> Search</button></form>
            {results.length > 0 && <ul className="buddy-results">{results.map((person) => {
              const relationship = relationshipFor(person.user_id)
              return <li key={person.user_id}><UserAvatar userId={person.user_id} name={person.display_name} avatarUrl={person.avatar_url} size={36} /><span className="buddy-person-info"><b>{person.display_name}</b><small>{person.shared_class} · {person.account_type === 'teacher' ? 'Teacher' : 'Student'}</small></span>{relationship?.status === 'accepted' ? <span className="buddy-connected"><Check size={14} /> Connected</span> : relationship?.sender_id === profile.id ? <span className="buddy-pending-label">Request sent</span> : relationship ? <span className="buddy-pending-label">Request received</span> : <button className="button button-light buddy-add-button" disabled={busy} onClick={() => void sendRequest(person)}><UserPlus size={14} /> Add</button>}</li>
            })}</ul>}
            {searchText.trim().length >= 2 && results.length === 0 && !busy && <div className="buddy-search-empty">No classmates found. Try a different name.</div>}
          </section>
          {pending.length > 0 && <section className="buddy-panel"><div className="buddy-panel-heading"><div><span className="panel-kicker">YOUR INBOX</span><h2>Study buddy requests</h2></div><span className="buddy-count">{pending.length}</span></div><ul className="buddy-request-list">{pending.map((request) => <li key={request.request_id}><UserAvatar userId={request.partner_id} name={request.partner_name} avatarUrl={request.partner_avatar_url} size={36} /><span className="buddy-person-info"><b>{request.partner_name}</b><small>{request.sender_id === profile.id ? 'Waiting for a reply' : `Classmate${request.shared_class ? ` · ${request.shared_class}` : ''}`}</small></span>{request.recipient_id === profile.id ? <div className="buddy-request-actions"><button className="button button-dark" disabled={busy} onClick={() => void respond(request, 'accepted')}><Check size={14} /> Accept</button><button className="buddy-decline" disabled={busy} onClick={() => void respond(request, 'declined')}>Decline</button></div> : <span className="buddy-pending-label">Pending</span>}</li>)}</ul></section>}
          {accepted.length > 0 && <section className="buddy-panel"><div className="buddy-panel-heading"><div><span className="panel-kicker">YOUR PEOPLE</span><h2>Connected study buddies</h2></div><span className="buddy-count">{accepted.length}</span></div><ul className="buddy-request-list">{accepted.map((request) => <li key={request.request_id}><UserAvatar userId={request.partner_id} name={request.partner_name} avatarUrl={request.partner_avatar_url} size={36} /><span className="buddy-person-info"><b>{request.partner_name}</b><small>{request.shared_class || 'Classmate'}</small></span><button className="button button-light" onClick={() => setSelectedBuddy(request)}><CalendarDays size={14} /> Schedule</button></li>)}</ul></section>}
          {selectedBuddy && <section className="buddy-panel schedule-panel"><div className="buddy-panel-heading"><div><span className="panel-kicker">PLAN A SESSION</span><h2>With {selectedBuddy.partner_name}</h2></div><button className="icon-button" onClick={() => setSelectedBuddy(null)} aria-label="Close session form"><X size={16} /></button></div><form className="schedule-form" onSubmit={createSession}><label>Session title<input name="title" maxLength={160} placeholder="e.g. Chemistry problem set" required /></label><div className="schedule-grid"><label>Starts at<input name="starts_at" type="datetime-local" required /></label><label>Length<select name="duration_minutes" defaultValue="60"><option value="30">30 min</option><option value="60">1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option></select></label></div><label>Where to meet<input name="location" maxLength={240} placeholder="Library, study room…" /></label><label>Meeting link <span className="label-optional">optional</span><input name="meeting_url" type="url" placeholder="https://…" /></label><button className="button button-dark" disabled={busy}><CalendarDays size={15} /> Schedule study session</button></form></section>}
        </div>
        <aside className="buddy-side-column"><section className="buddy-panel upcoming-panel"><div className="buddy-panel-heading"><div><span className="panel-kicker">ON THE CALENDAR</span><h2>Upcoming sessions</h2></div><Clock3 size={18} /></div>{upcoming.length ? <ul className="upcoming-list">{upcoming.map((session) => {
          const buddy = requests.find((request) => request.request_id === session.request_id)
          return <li key={session.id}><time dateTime={session.starts_at}><b>{new Date(session.starts_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</b><span>{new Date(session.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span></time><div className="upcoming-info"><b>{session.title}</b><small>With {buddy?.partner_name || 'your study buddy'} · {session.duration_minutes} min</small>{session.location && <small>{session.location}</small>}{session.meeting_url && isSafeHttpUrl(session.meeting_url) && <a href={session.meeting_url} target="_blank" rel="noreferrer">Open meeting link</a>}</div>{session.created_by === profile.id && <button className="buddy-cancel" onClick={() => void cancelSession(session)} aria-label={`Cancel ${session.title}`}>Cancel</button>}</li>
        })}</ul> : <div className="buddy-empty"><CalendarDays size={21} /><b>Nothing scheduled yet</b><span>Connect with a classmate and choose a time to study.</span></div>}</section><p className="buddy-privacy-note"><Check size={14} /> Buddy search is limited to classmates you share a class with.</p></aside>
      </div>
    </section>
  )
}

function isSafeHttpUrl(value: string) {
  try { return ['http:', 'https:'].includes(new URL(value).protocol) }
  catch { return false }
}
