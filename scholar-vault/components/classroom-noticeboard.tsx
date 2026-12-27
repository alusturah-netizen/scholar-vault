'use client'

import { useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, CalendarDays, Megaphone, Plus, Trash2, Video } from 'lucide-react'
import { formatClassTime } from '@/lib/classroom'
import type { ClassAnnouncement, ClassMeeting } from '@/lib/classroom'

type Props = {
  profileId: string
  isOwner: boolean
  seenAt: number
  announcements: ClassAnnouncement[]
  meetings: ClassMeeting[]
  busy: boolean
  onPostAnnouncement: (title: string, body: string) => Promise<boolean>
  onDeleteAnnouncement: (id: string) => void
  onAddMeeting: (title: string, url: string, startsAt: string) => Promise<boolean>
  onDeleteMeeting: (id: string) => void
}

export default function ClassroomNoticeboard({ profileId, isOwner, seenAt, announcements, meetings, busy, onPostAnnouncement, onDeleteAnnouncement, onAddMeeting, onDeleteMeeting }: Props) {
  const [meetingOpen, setMeetingOpen] = useState(false)

  const orderedMeetings = [...meetings].sort((left, right) => {
    const leftAt = left.starts_at ? Date.parse(left.starts_at) : Number.MAX_SAFE_INTEGER
    const rightAt = right.starts_at ? Date.parse(right.starts_at) : Number.MAX_SAFE_INTEGER
    return leftAt - rightAt
  })

  async function submitAnnouncement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const posted = await onPostAnnouncement(String(values.get('title') ?? '').trim(), String(values.get('body') ?? '').trim())
    if (posted) form.reset()
  }

  async function submitMeeting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const added = await onAddMeeting(String(values.get('title') ?? '').trim(), String(values.get('meeting_url') ?? '').trim(), String(values.get('starts_at') ?? ''))
    if (added) {
      form.reset()
      setMeetingOpen(false)
    }
  }

  return (
    <div className="classroom-columns">
      <section className="classroom-panel" aria-label="Announcements">
        <header className="classroom-panel-head">
          <span className="classroom-panel-icon"><Megaphone size={16} /></span>
          <div><span className="panel-kicker">NOTICEBOARD</span><h4>Announcements</h4></div>
          {isOwner && <span className="owner-badge">Class owner</span>}
        </header>

        {isOwner && (
          <form className="classroom-form" onSubmit={submitAnnouncement}>
            <input name="title" placeholder="Announcement title" maxLength={180} aria-label="Announcement title" required />
            <textarea name="body" rows={3} placeholder="Share an update with your class…" maxLength={4000} aria-label="Announcement message" required />
            <button className="button button-dark" disabled={busy}>Post announcement <ArrowRight size={14} /></button>
          </form>
        )}

        {announcements.length ? (
          <div className="classroom-notes">
            {announcements.map((item) => {
              const fresh = item.author_id !== profileId && Date.parse(item.created_at) > seenAt
              return (
                <article className="classroom-note" key={item.id}>
                  <header>
                    <div>
                      <b>{item.title}</b>
                      <small>{formatClassTime(item.created_at)}</small>
                    </div>
                    {fresh && <span className="classroom-new">New</span>}
                    {isOwner && (
                      <button
                        type="button"
                        className="classroom-row-action is-danger"
                        aria-label={`Delete announcement ${item.title}`}
                        onClick={() => { if (window.confirm('Delete this announcement?')) onDeleteAnnouncement(item.id) }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </header>
                  <p>{item.body}</p>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="classroom-empty compact">
            <Megaphone size={20} />
            <b>No announcements yet</b>
            <span>{isOwner ? 'Post the first update so your class knows what to expect.' : 'Updates from your class owner will land here.'}</span>
          </div>
        )}
      </section>

      <section className="classroom-panel" aria-label="Class meetings">
        <header className="classroom-panel-head">
          <span className="classroom-panel-icon"><CalendarDays size={16} /></span>
          <div><span className="panel-kicker">MEET UP</span><h4>Class meetings</h4></div>
          {isOwner && (
            <button type="button" className="classroom-row-action" aria-label={meetingOpen ? 'Hide meeting form' : 'Add a meeting link'} aria-expanded={meetingOpen} onClick={() => setMeetingOpen((current) => !current)}>
              <Plus size={15} />
            </button>
          )}
        </header>

        {orderedMeetings.length ? (
          <ul className="classroom-meeting-list">
            {orderedMeetings.map((item) => {
              const fresh = item.created_by !== profileId && Date.parse(item.created_at) > seenAt
              return (
                <li className="classroom-meeting-row" key={item.id}>
                  <a href={item.meeting_url} target="_blank" rel="noreferrer">
                    <span className="classroom-meeting-date">
                      {item.starts_at ? (
                        <>
                          <b>{new Intl.DateTimeFormat('en', { month: 'short' }).format(new Date(item.starts_at))}</b>
                          <i>{new Intl.DateTimeFormat('en', { day: 'numeric' }).format(new Date(item.starts_at))}</i>
                        </>
                      ) : <Video size={15} />}
                    </span>
                    <span className="classroom-meeting-copy">
                      <b>{item.title}</b>
                      <small>{item.starts_at ? formatClassTime(item.starts_at) : 'Link only · join any time'}</small>
                    </span>
                    {fresh && <span className="classroom-new">New</span>}
                    <ArrowUpRight size={15} />
                  </a>
                  {isOwner && (
                    <button
                      type="button"
                      className="classroom-row-action is-danger"
                      aria-label={`Delete meeting ${item.title}`}
                      onClick={() => { if (window.confirm('Delete this meeting link?')) onDeleteMeeting(item.id) }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="classroom-empty compact">
            <CalendarDays size={20} />
            <b>No meetings yet</b>
            <span>{isOwner ? 'Add a video link so your class can study together live.' : 'When your class owner schedules a study session, the link appears here.'}</span>
          </div>
        )}

        {isOwner && meetingOpen && (
          <form className="classroom-form classroom-meeting-form" onSubmit={submitMeeting}>
            <input name="title" placeholder="Meeting title" aria-label="Meeting title" maxLength={180} required />
            <input name="meeting_url" type="url" placeholder="Meeting link (https://…)" aria-label="Meeting link" required />
            <input name="starts_at" type="datetime-local" aria-label="Meeting start time" />
            <button className="button button-light" disabled={busy}><Plus size={14} /> Add meeting link</button>
          </form>
        )}
      </section>
    </div>
  )
}
