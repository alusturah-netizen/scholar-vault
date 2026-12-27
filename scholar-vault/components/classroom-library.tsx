'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { ArrowUpRight, BookOpen, FileText, Plus, Trash2 } from 'lucide-react'
import { formatClassTime } from '@/lib/classroom'
import type { ClassSharedResource, ResourceRecord } from '@/lib/classroom'

type Props = {
  profileId: string
  isOwner: boolean
  seenAt: number
  sharedResources: ClassSharedResource[]
  resources: ResourceRecord[]
  busy: boolean
  onShare: (resourceId: string) => Promise<boolean>
  onUnshare: (resourceId: string) => void
}

export default function ClassroomLibrary({ profileId, isOwner, seenAt, sharedResources, resources, busy, onShare, onUnshare }: Props) {
  const [selected, setSelected] = useState('')
  const resourceById = useMemo(() => new Map(resources.map((resource) => [resource.id, resource])), [resources])
  const available = useMemo(
    () => resources.filter((resource) => !sharedResources.some((shared) => shared.resource_id === resource.id)),
    [resources, sharedResources],
  )

  async function submitShare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected) return
    const shared = await onShare(selected)
    if (shared) setSelected('')
  }

  return (
    <section className="classroom-panel" aria-label="Class vault library">
      {sharedResources.length ? (
        <ul className="classroom-link-list">
          {sharedResources.map((item) => {
            const resource = resourceById.get(item.resource_id)
            const fresh = item.shared_by !== profileId && Date.parse(item.created_at) > seenAt
            const canRemove = item.shared_by === profileId || isOwner
            return (
              <li className="classroom-link-row" key={`${item.class_id}:${item.resource_id}`}>
                {resource ? (
                  <a href={resource.resource_url} target="_blank" rel="noreferrer">
                    <span className="classroom-link-icon"><FileText size={17} /></span>
                    <span className="classroom-link-copy">
                      <b>{resource.title}</b>
                      <small>
                        {fresh && <span className="classroom-new">New</span>}
                        {[resource.resource_type, resource.subject || 'General', item.shared_by === profileId ? 'Shared by you' : formatClassTime(item.created_at)].join(' · ')}
                      </small>
                    </span>
                    <ArrowUpRight size={15} />
                  </a>
                ) : (
                  <span className="classroom-link-missing">
                    <span className="classroom-link-icon"><BookOpen size={17} /></span>
                    <span className="classroom-link-copy"><b>Resource unavailable</b><small>It may have been removed from the Central Vault.</small></span>
                  </span>
                )}
                {canRemove && (
                  <button
                    type="button"
                    className="classroom-icon-action is-danger"
                    aria-label={`Remove ${resource?.title ?? 'resource'} from the class library`}
                    title="Remove from class library"
                    onClick={() => { if (window.confirm('Remove this resource from the class library?')) onUnshare(item.resource_id) }}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="classroom-empty">
          <BookOpen size={22} />
          <b>The class library is empty</b>
          <span>Borrow a resource from the Central Vault so everyone in the class can find it in one place.</span>
        </div>
      )}

      {available.length > 0 && (
        <form className="classroom-share-form" onSubmit={submitShare}>
          <select value={selected} onChange={(event) => setSelected(event.target.value)} aria-label="Choose a Vault resource to share">
            <option value="">Choose a Vault resource…</option>
            {available.map((resource) => <option key={resource.id} value={resource.id}>{resource.title}</option>)}
          </select>
          <button className="button button-light" disabled={!selected || busy}><Plus size={14} /> Share</button>
        </form>
      )}
    </section>
  )
}
