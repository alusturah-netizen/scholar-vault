'use client'

import { useState, type ChangeEvent, type DragEvent } from 'react'
import { Download, FileText, FileUp, Trash2 } from 'lucide-react'
import { formatClassTime } from '@/lib/classroom'
import type { ClassroomMaterial } from '@/lib/classroom'

type Props = {
  profileId: string
  isOwner: boolean
  seenAt: number
  materials: ClassroomMaterial[]
  busy: boolean
  onUpload: (file: File) => Promise<boolean>
  onDelete: (material: ClassroomMaterial) => void
}

const ACCEPTED_FILES = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.docx,.pptx,.xlsx'

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function ClassroomFiles({ profileId, isOwner, seenAt, materials, busy, onUpload, onDelete }: Props) {
  const [dragOver, setDragOver] = useState(false)

  async function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) await onUpload(file)
  }

  async function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file) await onUpload(file)
  }

  return (
    <section className="classroom-panel" aria-label="Shared files">
      <label
        className={dragOver ? 'classroom-dropzone is-over' : 'classroom-dropzone'}
        onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => void handleDrop(event)}
      >
        <input type="file" accept={ACCEPTED_FILES} onChange={pickFile} className="classroom-file-input" aria-label="Upload a file to share with your class" disabled={busy} />
        <span className="classroom-dropzone-icon"><FileUp size={18} /></span>
        <span className="classroom-dropzone-copy">
          <b>Share a file with your class</b>
          <small>PDF, image, text, Word, PowerPoint or Excel · up to 10 MB. Drag a file here or browse.</small>
        </span>
        <span className="button button-dark classroom-dropzone-button" aria-hidden="true">{busy ? 'Uploading…' : 'Choose file'}</span>
      </label>

      {materials.length ? (
        <ul className="classroom-file-list">
          {materials.map((item) => {
            const fileUrl = `/api/classroom/materials/${item.id}/file`
            const isImage = item.mime_type.startsWith('image/')
            const fresh = item.uploader_id !== profileId && Date.parse(item.created_at) > seenAt
            const canDelete = item.uploader_id === profileId || isOwner
            const size = formatBytes(item.byte_size)
            return (
              <li className="classroom-file" key={item.id}>
                <a className="classroom-file-thumb" href={fileUrl} target="_blank" rel="noreferrer" aria-label={`Open ${item.file_name}`}>
                  {isImage ? <img src={fileUrl} alt="" loading="lazy" /> : <FileText size={19} />}
                </a>
                <div className="classroom-file-info">
                  <b>{item.file_name}</b>
                  <small>
                    {fresh && <span className="classroom-new">New</span>}
                    {[item.uploader_id === profileId ? 'Shared by you' : 'Shared by a classmate', size, formatClassTime(item.created_at)].filter(Boolean).join(' · ')}
                  </small>
                </div>
                <a className="classroom-icon-action" href={`${fileUrl}?download=1`} aria-label={`Download ${item.file_name}`} title="Download">
                  <Download size={15} />
                </a>
                {canDelete && (
                  <button
                    type="button"
                    className="classroom-icon-action is-danger"
                    aria-label={`Delete ${item.file_name}`}
                    title="Delete file"
                    onClick={() => { if (window.confirm(`Delete ${item.file_name} from this class?`)) onDelete(item) }}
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
          <FileUp size={22} />
          <b>No class files yet</b>
          <span>Notes, slides, photos of the board — anything your class should have to hand.</span>
        </div>
      )}
    </section>
  )
}
