'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Bell, CalendarDays, FileUp, FolderOpen, Megaphone } from 'lucide-react'
import { activitySummary, relativeClassTime, type ClassActivity, type ClassRecord } from '@/lib/classroom'

type Props = {
  items: ClassActivity[]
  classes: ClassRecord[]
  lastSeen: Record<string, string>
  profileId: string
  onOpenClass: (classId: string) => void
  onMarkAllRead: () => void
  variant?: 'topbar' | 'mobile'
}

function KindIcon({ kind }: { kind: ClassActivity['kind'] }) {
  if (kind === 'announcement') return <Megaphone size={14} />
  if (kind === 'meeting') return <CalendarDays size={14} />
  if (kind === 'material') return <FileUp size={14} />
  if (kind === 'resource') return <FolderOpen size={14} />
  return <Bell size={14} />
}

export default function ClassNotifications({ items, classes, lastSeen, profileId, onOpenClass, onMarkAllRead, variant = 'topbar' }: Props) {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)

  const classNames = useMemo(() => new Map(classes.map((item) => [item.id, item.name])), [classes])
  const unreadKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const item of items) {
      if (item.actorId === profileId) continue
      const seenAt = lastSeen[item.classId] ? Date.parse(lastSeen[item.classId]) : 0
      if (Date.parse(item.at) > seenAt) keys.add(item.key)
    }
    return keys
  }, [items, lastSeen, profileId])
  const unreadTotal = unreadKeys.size

  useEffect(() => {
    if (!open) return
    setNow(Date.now())
    function handlePointerDown(event: MouseEvent | TouchEvent) {
      const root = rootRef.current
      if (root && event.target instanceof Node && !root.contains(event.target)) setOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const visible = items.slice(0, 24)

  return (
    <div className={variant === 'mobile' ? 'notify notify-mobile' : 'notify'} ref={rootRef}>
      <button
        type="button"
        className="notify-button"
        aria-label={unreadTotal > 0 ? `Class notifications, ${unreadTotal} unread` : 'Class notifications'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={18} />
        {unreadTotal > 0 && <span className="notify-badge">{unreadTotal > 99 ? '99+' : unreadTotal}</span>}
      </button>
      {open && (
        <div className="notify-panel" role="dialog" aria-label="Class notifications">
          <div className="notify-head">
            <span className="panel-kicker">CLASS PULSE</span>
            <b>{unreadTotal > 0 ? `${unreadTotal} unread` : 'All caught up'}</b>
            {unreadTotal > 0 && (
              <button type="button" onClick={() => { onMarkAllRead(); setOpen(false) }}>Mark all read</button>
            )}
          </div>
          {visible.length > 0 ? (
            <ul className="notify-list">
              {visible.map((item) => {
                const unread = unreadKeys.has(item.key)
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={unread ? 'notify-item is-unread' : 'notify-item is-read'}
                      onClick={() => { setOpen(false); onOpenClass(item.classId) }}
                    >
                      <span className="notify-icon"><KindIcon kind={item.kind} /></span>
                      <span className="notify-copy">
                        <b>{classNames.get(item.classId) ?? 'Your class'}</b>
                        <span>{activitySummary(item)}</span>
                      </span>
                      <time dateTime={item.at}>{now ? relativeClassTime(item.at, now) : ''}</time>
                      {unread && <i className="notify-dot" aria-hidden="true" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="notify-empty">Announcements, meetings, shared files and class chat will show up here the moment they happen.</p>
          )}
        </div>
      )}
    </div>
  )
}
