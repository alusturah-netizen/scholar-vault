'use client'

import { Fragment, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import { ImagePlus, Send, Users } from 'lucide-react'
import { classroomGifId, formatClassClock } from '@/lib/classroom'
import type { ClassroomMessage } from '@/lib/classroom'

type Props = {
  profileId: string
  seenAt: number
  messages: ClassroomMessage[]
  busy: boolean
  onSend: (body: string) => Promise<boolean>
  onSendGif: (file: File) => Promise<boolean>
}

export default function ClassroomChat({ profileId, seenAt, messages, busy, onSend, onSendGif }: Props) {
  const [draft, setDraft] = useState('')
  const logRef = useRef<HTMLDivElement | null>(null)
  const gifInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTop = log.scrollHeight
  }, [messages.length])

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    const body = draft.trim()
    if (!body || body.length > 2000) return
    const sent = await onSend(body)
    if (sent) setDraft('')
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    void submit()
  }

  async function pickGif(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) await onSendGif(file)
  }

  const firstUnreadIndex = messages.findIndex((item) => item.sender_id !== profileId && Date.parse(item.created_at) > seenAt)

  return (
    <div className="classroom-chat">
      <div className="classroom-chat-log" ref={logRef} role="log" aria-live="polite" aria-label="Class chat messages">
        {messages.length ? messages.map((item, index) => {
          const mine = item.sender_id === profileId
          const gifId = classroomGifId(item.body)
          const fileUrl = gifId ? `/api/classroom/materials/${gifId}/file` : null
          return (
            <Fragment key={item.id}>
              {firstUnreadIndex === index && (
                <div className="classroom-unread-divider" role="separator"><span>New messages</span></div>
              )}
              <article className={mine ? 'classroom-msg is-mine' : 'classroom-msg'}>
                <span className="classroom-msg-meta">
                  <b>{mine ? 'You' : 'Classmate'}</b>
                  <time dateTime={item.created_at}>{formatClassClock(item.created_at)}</time>
                </span>
                {fileUrl ? (
                  <a className="classroom-msg-gif" href={fileUrl} target="_blank" rel="noreferrer" aria-label="Open shared GIF">
                    <img src={fileUrl} alt="Shared GIF" loading="lazy" />
                  </a>
                ) : (
                  <p className="classroom-msg-bubble">{item.body}</p>
                )}
              </article>
            </Fragment>
          )
        }) : (
          <div className="classroom-empty">
            <Users size={22} />
            <b>Start the conversation</b>
            <span>Ask a question, share an idea or encourage a classmate.</span>
          </div>
        )}
      </div>

      <form className="classroom-compose" onSubmit={submit}>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={2}
          maxLength={2000}
          placeholder="Write a message to your class…"
          aria-label="Message your class"
        />
        <div className="classroom-compose-row">
          <input ref={gifInputRef} type="file" accept="image/gif" className="classroom-file-input" onChange={pickGif} tabIndex={-1} aria-label="Attach a GIF" />
          <button type="button" className="classroom-tool-button" onClick={() => gifInputRef.current?.click()} disabled={busy}>
            <ImagePlus size={15} /> GIF
          </button>
          <span className="classroom-compose-hint">Enter to send · Shift + Enter for a new line</span>
          <button className="button button-dark" disabled={busy || !draft.trim()}><Send size={14} /> Send</button>
        </div>
      </form>
    </div>
  )
}
