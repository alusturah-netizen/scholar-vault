'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import useSWR from 'swr'
import Image from 'next/image'
import { ArrowDownToLine, ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, Database, FileSpreadsheet, KeyRound, LoaderCircle, LogOut, Pencil, Plus, Search, ShieldCheck, Timer, Trash2, Upload, X } from 'lucide-react'
import { RESOURCE_LIMITS, RESOURCE_TYPES, canonicalResourceType, canonicalVisibility } from '@/lib/admin/resources'
import { readXlsxRows } from '@/lib/read-xlsx'
import CodeSlots, { type CodeSlotsStatus } from '@/components/code-slots'

const PIN_LENGTH = 6
const PIN_SUCCESS_SETTLE_MS = 640

type Teacher = { id: string; name: string }
type Resource = {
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
type AdminPayload = { resources: Resource[]; teachers: Teacher[]; offset: number; pageSize: number; hasMore: boolean }
type AdminApiError = Error & { status?: number }
type ImportDraft = {
  title: string
  description: string
  resource_type: string
  subject: string
  classes: string[]
  tags: string[]
  cover_url: string
  resource_url: string
  visibility: string
}
type ImportTable = { headers: string[]; rows: string[][]; mapping: string[] }
type ImportDraftRow = ImportDraft & { sourceRow: number }

const pageSize = 50
const sessionTokenKey = 'sv_admin_session_token'
const fieldLabels: Record<string, string> = {
  title: 'Title', description: 'Description', resource_type: 'Resource type', subject: 'Subject',
  classes: 'Recommended classes', tags: 'Tags / keywords', cover_url: 'Cover image URL',
  resource_url: 'Resource URL', visibility: 'Visibility',
}
const importFields = Object.keys(fieldLabels)
const aliases: Record<string, string[]> = {
  title: ['title', 'name', 'resource title', 'book title', 'book name', 'item title', 'material'],
  description: ['description', 'summary', 'about', 'notes', 'details', 'abstract'],
  resource_type: ['resource type', 'type', 'format', 'category', 'kind', 'file type'],
  subject: ['subject', 'course', 'discipline', 'topic', 'school subject'],
  classes: ['class', 'classes', 'grade', 'grades', 'year', 'year group', 'school class', 'level', 'recommended class', 'recommended classes', 'recommended for', 'recommended year', 'recommended grade'],
  tags: ['tag', 'tags', 'keywords', 'labels', 'search terms'],
  cover_url: ['cover', 'cover image', 'cover url', 'cover image url', 'thumbnail', 'thumbnail url', 'image', 'image url', 'cover art', 'artwork'],
  resource_url: ['resource url', 'url', 'link', 'resource link', 'file url', 'download link', 'source url', 'web link'],
  visibility: ['visibility', 'access', 'audience', 'sharing'],
}

function storedSessionToken() {
  try {
    return window.sessionStorage.getItem(sessionTokenKey) ?? ''
  } catch {
    return ''
  }
}

function rememberSessionToken(token: string) {
  try {
    if (token) window.sessionStorage.setItem(sessionTokenKey, token)
    else window.sessionStorage.removeItem(sessionTokenKey)
  } catch {
    // Storage can be blocked in embedded frames; the in-memory token still covers this tab.
  }
}

function sessionHeaders(token: string, json = false) {
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (json) headers['Content-Type'] = 'application/json'
  return headers
}

async function fetchAdminData(url: string, token: string): Promise<AdminPayload> {
  const response = await fetch(url, { cache: 'no-store', headers: sessionHeaders(token) })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(body.error || 'Could not load the admin table.') as AdminApiError
    error.status = response.status
    throw error
  }
  return body as AdminPayload
}

function normalizeHeader(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
}

function editDistance(left: string, right: string) {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = row[0]
    row[0] = i
    for (let j = 1; j <= right.length; j += 1) {
      const previous = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1))
      diagonal = previous
    }
  }
  return row[right.length]
}

function guessField(header: string) {
  const normalized = normalizeHeader(header)
  if (!normalized) return ''
  const headerWords = normalized.split(' ')
  let bestField = ''
  let bestScore = 0
  for (const [field, fieldAliases] of Object.entries(aliases)) {
    for (const alias of fieldAliases.map(normalizeHeader)) {
      const score = normalized === alias
        ? 1
        : alias.split(' ').every((word) => headerWords.includes(word))
          ? 0.92
          : normalized.includes(alias) || alias.includes(normalized)
            ? Math.min(normalized.length, alias.length) / Math.max(normalized.length, alias.length) * 0.88
            : 1 - editDistance(normalized, alias) / Math.max(normalized.length, alias.length)
      if (score > bestScore) {
        bestScore = score
        bestField = field
      }
    }
  }
  return bestScore >= 0.72 ? bestField : ''
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (character === delimiter && !quoted) {
      row.push(cell.trim())
      cell = ''
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(cell.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += character
    }
    if (rows.length > 5001) throw new Error('This sheet has more than 5,000 rows. Split it into smaller uploads.')
  }
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

async function readTable(file?: File, pasted?: string): Promise<string[][]> {
  if (file) {
    if (file.size > 12 * 1024 * 1024) throw new Error('Keep spreadsheet files under 12 MB.')
    const extension = file.name.split('.').pop()?.toLowerCase()
    if (extension === 'csv' || extension === 'tsv') {
      const text = await file.text()
      return parseDelimited(text, extension === 'tsv' ? '\t' : ',')
    }
    if (extension !== 'xlsx') throw new Error('Use an .xlsx, .csv, or .tsv spreadsheet.')
    return readXlsxRows(await file.arrayBuffer())
  }
  const value = pasted?.trim() ?? ''
  if (!value) throw new Error('Choose a spreadsheet or paste a table first.')
  if (new Blob([value]).size > 2 * 1024 * 1024) throw new Error('Keep pasted tables under 2 MB.')
  const firstLine = value.split(/\r?\n/, 1)[0]
  const tabCount = (firstLine.match(/\t/g) ?? []).length
  const commaCount = (firstLine.match(/,/g) ?? []).length
  return parseDelimited(value, tabCount > commaCount ? '\t' : ',')
}

function toImportDraft(table: ImportTable, row: string[]): ImportDraft {
  const output: Record<string, string> = {}
  for (let index = 0; index < table.headers.length; index += 1) {
    const field = table.mapping[index]
    const value = row[index]?.trim() ?? ''
    if (!field || !value) continue
    if (field === 'classes' || field === 'tags') output[field] = output[field] ? `${output[field]},${value}` : value
    else if (!output[field]) output[field] = value
  }
  const list = (value: string) => [...new Set(value.split(/[,;|\n]/).map((part) => part.trim()).filter(Boolean))].slice(0, 30)
  const classes = list(output.classes ?? '').map((value) => {
    const match = /^(jss|ss)\s*([1-3])$/i.exec(value)
    return match ? `${match[1].toUpperCase()}${match[2]}` : value
  })
  return {
    title: output.title ?? '',
    description: output.description ?? '',
    resource_type: canonicalResourceType(output.resource_type),
    subject: output.subject ?? '',
    classes,
    tags: list(output.tags ?? ''),
    cover_url: output.cover_url ?? '',
    resource_url: output.resource_url ?? '',
    visibility: canonicalVisibility(output.visibility),
  }
}

function importPayload({ title, description, resource_type, subject, classes, tags, cover_url, resource_url, visibility }: ImportDraftRow): ImportDraft {
  return { title, description, resource_type, subject, classes, tags, cover_url, resource_url, visibility }
}

function draftProblem(row: ImportDraft) {
  if (!row.title.trim()) return 'Title is missing'
  if (row.title.trim().length > RESOURCE_LIMITS.title) return `Title is longer than ${RESOURCE_LIMITS.title} characters`
  if (row.description.length > RESOURCE_LIMITS.description) return `Description is longer than ${RESOURCE_LIMITS.description.toLocaleString('en-US')} characters`
  if (row.subject.length > RESOURCE_LIMITS.subject) return `Subject is longer than ${RESOURCE_LIMITS.subject} characters`
  if (!row.resource_url.trim()) return 'Resource URL is missing'
  try {
    const url = new URL(row.resource_url)
    if (!['https:', 'http:'].includes(url.protocol)) return 'Resource URL must use http or https'
  } catch {
    return 'Resource URL is invalid'
  }
  if (row.cover_url) {
    try {
      const url = new URL(row.cover_url)
      if (!['https:', 'http:'].includes(url.protocol)) return 'Cover URL must use http or https'
    } catch {
      return 'Cover URL is invalid'
    }
  }
  return ''
}

function resourceDraft(resource: Resource): ImportDraft {
  return {
    title: resource.title,
    description: resource.description,
    resource_type: resource.resource_type,
    subject: resource.subject,
    classes: resource.classes ?? [],
    tags: resource.tags ?? [],
    cover_url: resource.cover_url ?? '',
    resource_url: resource.resource_url,
    visibility: resource.visibility,
  }
}

function displayDate(value: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value))
}

function formatLockout(seconds: number) {
  const safe = Math.max(0, Math.round(seconds))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

export default function AdminPortal({ initialAuthenticated }: { initialAuthenticated: boolean }) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated)
  const [sessionToken, setSessionToken] = useState('')
  const [offset, setOffset] = useState(0)
  const [pin, setPin] = useState('')
  const [pinStatus, setPinStatus] = useState<CodeSlotsStatus>('idle')
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [lockoutUntil, setLockoutUntil] = useState(0)
  const [lockoutTotal, setLockoutTotal] = useState(0)
  const [lockoutRemaining, setLockoutRemaining] = useState(0)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [editResource, setEditResource] = useState<Resource | null>(null)
  const [file, setFile] = useState<File | undefined>()
  const [dragActive, setDragActive] = useState(false)
  const [pastedTable, setPastedTable] = useState('')
  const [importTable, setImportTable] = useState<ImportTable | null>(null)
  const [importError, setImportError] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [importProgress, setImportProgress] = useState(0)
  const [uploaderId, setUploaderId] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const pinFormRef = useRef<HTMLFormElement>(null)
  const importDialogRef = useRef<HTMLElement | null>(null)
  const editDialogRef = useRef<HTMLElement | null>(null)
  const dataKey = authenticated ? `/api/admin/resources?offset=${offset}` : null
  const { data, error, isLoading, mutate } = useSWR<AdminPayload, AdminApiError>(dataKey, (url: string) => fetchAdminData(url, sessionToken), { revalidateOnFocus: false, shouldRetryOnError: false })

  useEffect(() => {
    const token = storedSessionToken()
    if (!token) return
    setSessionToken(token)
    setAuthenticated(true)
  }, [])

  useEffect(() => {
    if (error?.status !== 401) return
    setSessionToken('')
    rememberSessionToken('')
  }, [error])

  useEffect(() => {
    if (!lockoutUntil) return
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000))
      setLockoutRemaining(remaining)
      if (remaining > 0) return
      setLockoutUntil(0)
      setLoginError('')
      requestAnimationFrame(() => pinFormRef.current?.querySelector<HTMLInputElement>('input')?.focus())
    }
    tick()
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [lockoutUntil])
  const resources = data?.resources ?? []
  const teachers = data?.teachers ?? []
  const selectedUploaderId = uploaderId || teachers[0]?.id || ''

  const filteredResources = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return resources
    return resources.filter((row) => [row.title, row.subject, row.resource_type, row.tags.join(' ')].join(' ').toLowerCase().includes(term))
  }, [resources, search])

  const preparedRows = useMemo(() => {
    if (!importTable) return []
    return importTable.rows
      .map((row, index) => ({ ...toImportDraft(importTable, row), sourceRow: index + 2 }))
      .filter((row) => row.title || row.resource_url)
  }, [importTable])
  const readyRows = preparedRows.filter((row) => !draftProblem(row))
  const invalidRows = preparedRows.filter((row) => draftProblem(row))
  const invalidSummary = invalidRows.slice(0, 3).map((row) => `row ${row.sourceRow}: ${draftProblem(row)}`).join(' · ')
  const hasCoreFields = Boolean(importTable?.mapping.includes('title') && importTable.mapping.includes('resource_url'))

  useEffect(() => {
    if (!importOpen && !editResource) return
    const dialog = importOpen ? importDialogRef.current : editDialogRef.current
    if (!dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]'))
    const first = focusable()[0]
    const preferredFocus = dialog.querySelector<HTMLElement>('textarea, input:not([type="file"]), button:not([disabled])')
    ;(preferredFocus ?? first ?? dialog).focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (importOpen) setImportOpen(false)
        if (editResource) setEditResource(null)
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const last = items[items.length - 1]
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault()
        ;(event.shiftKey ? last : items[0]).focus()
      } else if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        items[0].focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [importOpen, editResource])

  function startPinLockout(seconds: number) {
    if (seconds <= 0) return
    setLockoutTotal(seconds)
    setLockoutRemaining(seconds)
    setLockoutUntil(Date.now() + seconds * 1000)
  }

  async function submitPin(code: string) {
    if (code.length !== PIN_LENGTH || loginBusy || lockoutRemaining > 0) return
    setLoginBusy(true)
    setLoginError('')
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: code }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        if (typeof body.retryAfter === 'number') startPinLockout(body.retryAfter)
        throw new Error(typeof body.error === 'string' && body.error ? body.error : 'That PIN could not be verified.')
      }
      const token = typeof body.token === 'string' ? body.token : ''
      setLockoutUntil(0)
      setLockoutRemaining(0)
      setPinStatus('success')
      await new Promise((resolve) => setTimeout(resolve, PIN_SUCCESS_SETTLE_MS))
      setSessionToken(token)
      rememberSessionToken(token)
      setAuthenticated(true)
      setOffset(0)
      setPin('')
      setPinStatus('idle')
    } catch (cause) {
      setLoginError(cause instanceof Error ? cause.message : 'That PIN could not be verified.')
      setPinStatus('error')
    } finally {
      setLoginBusy(false)
    }
  }

  function handlePinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitPin(pin)
  }

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST', headers: sessionHeaders(sessionToken) }).catch(() => undefined)
    setSessionToken('')
    rememberSessionToken('')
    setAuthenticated(false)
    setOffset(0)
    setSearch('')
    setNotice('')
    setLoginError('')
    setLockoutUntil(0)
    setLockoutTotal(0)
    setLockoutRemaining(0)
    setPin('')
    setPinStatus('idle')
  }

  async function openImport() {
    setImportError('')
    setImportBusy(false)
    setImportProgress(0)
    setImportTable(null)
    setFile(undefined)
    setDragActive(false)
    setPastedTable('')
    setImportOpen(true)
  }

  function acceptSpreadsheetFile(nextFile?: File) {
    if (!nextFile) return
    const extension = nextFile.name.split('.').pop()?.toLowerCase() ?? ''
    if (!['xlsx', 'csv', 'tsv'].includes(extension)) {
      setImportError('Use an .xlsx, .csv, or .tsv spreadsheet.')
      return
    }
    if (nextFile.size > 12 * 1024 * 1024) {
      setImportError('Keep spreadsheet files under 12 MB.')
      return
    }
    setImportError('')
    setFile(nextFile)
    setPastedTable('')
    setImportTable(null)
  }

  async function reviewImport() {
    setImportError('')
    try {
      const matrix = await readTable(file, pastedTable)
      if (matrix.length < 2) throw new Error('Add a header row and at least one resource row.')
      const headers = matrix[0].slice(0, 40).map((header) => String(header ?? '').trim())
      if (headers.every((header) => !header)) throw new Error('The first row should contain column names.')
      const mapping = headers.map(guessField)
      const used = new Set<string>()
      for (let index = 0; index < mapping.length; index += 1) {
        if (!mapping[index]) continue
        if (used.has(mapping[index])) mapping[index] = ''
        else used.add(mapping[index])
      }
      setImportTable({ headers, rows: matrix.slice(1, 5001).map((row) => row.slice(0, headers.length)), mapping })
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : 'The table could not be read.')
    }
  }

  function setColumnMapping(index: number, field: string) {
    setImportTable((current) => {
      if (!current) return current
      const mapping = [...current.mapping]
      if (field) mapping.forEach((mapped, mappedIndex) => { if (mapped === field) mapping[mappedIndex] = '' })
      mapping[index] = field
      return { ...current, mapping }
    })
  }

  async function uploadRows() {
    if (!selectedUploaderId || readyRows.length === 0) return
    setImportBusy(true)
    setImportError('')
    setImportProgress(0)
    let imported = 0
    let duplicatesSkipped = 0
    try {
      for (let index = 0; index < readyRows.length; index += pageSize) {
        const chunk = readyRows.slice(index, index + pageSize)
        const response = await fetch('/api/admin/resources', {
          method: 'POST',
          headers: sessionHeaders(sessionToken, true),
          body: JSON.stringify({ rows: chunk.map(importPayload), uploaderId: selectedUploaderId }),
        })
        const body = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(body.error || 'The next batch could not be imported.')
        imported += body.imported ?? chunk.length
        duplicatesSkipped += body.duplicatesSkipped ?? 0
        setImportProgress(index + chunk.length)
      }
      setNotice(`${imported.toLocaleString()} resources added${duplicatesSkipped ? `; ${duplicatesSkipped.toLocaleString()} duplicates skipped` : ''}.`)
      setImportOpen(false)
      setOffset(0)
      await mutate()
    } catch (cause) {
      setImportError(`${cause instanceof Error ? cause.message : 'Import paused.'}${imported ? ` ${imported.toLocaleString()} rows were already added. Re-import the full table to retry; existing links are skipped.` : ''}`)
    } finally {
      setImportBusy(false)
    }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editResource) return
    setEditBusy(true)
    setNotice('')
    const form = new FormData(event.currentTarget)
    const values = {
      title: String(form.get('title') ?? ''),
      description: String(form.get('description') ?? ''),
      resource_type: String(form.get('resource_type') ?? ''),
      subject: String(form.get('subject') ?? ''),
      resource_url: String(form.get('resource_url') ?? ''),
      cover_url: String(form.get('cover_url') ?? ''),
      visibility: String(form.get('visibility') ?? ''),
      classes: String(form.get('classes') ?? ''),
      tags: String(form.get('tags') ?? ''),
    }
    try {
      const response = await fetch('/api/admin/resources', { method: 'PATCH', headers: sessionHeaders(sessionToken, true), body: JSON.stringify({ id: editResource.id, values }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || 'That resource could not be saved.')
      setEditResource(null)
      setNotice('Resource changes saved.')
      await mutate()
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'That resource could not be saved.')
    } finally {
      setEditBusy(false)
    }
  }

  async function deleteResource(resource: Resource) {
    if (!window.confirm(`Remove “${resource.title}” from the master table? This cannot be undone.`)) return
    setNotice('')
    const response = await fetch('/api/admin/resources', { method: 'DELETE', headers: sessionHeaders(sessionToken, true), body: JSON.stringify({ id: resource.id }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) setNotice(body.error || 'That resource could not be removed.')
    else {
      setNotice('Resource removed from the master table.')
      await mutate()
    }
  }

  if (!authenticated) {
    const pinLocked = lockoutRemaining > 0
    const lockoutPercent = Math.min(100, (lockoutRemaining / Math.max(lockoutTotal, 1)) * 100)
    return (
      <main className="admin-login-page">
        <a className="admin-wordmark" href="/"><Image className="admin-mark" src="/argentum-logo.png" alt="" width={37} height={37} /><span>SCHOLAR <b>VAULT</b></span></a>
        <section className="admin-login-card" aria-labelledby="admin-login-title">
          <div className="admin-login-icon"><KeyRound size={22} /></div>
          <span className="admin-eyebrow">PRIVATE WORKSPACE</span>
          <h1 id="admin-login-title">Back room access</h1>
          <p>The resource desk for keeping your school&apos;s library in order.</p>
          <form onSubmit={handlePinSubmit} className="admin-pin-form" ref={pinFormRef}>
            <span className="admin-pin-label">Admin PIN</span>
            <CodeSlots
              length={PIN_LENGTH}
              value={pin}
              onChange={(code) => {
                setPin(code)
                if (loginError && code) setLoginError('')
                if (pinStatus === 'error' && !code) setPinStatus('idle')
              }}
              onComplete={(code) => void submitPin(code)}
              status={pinStatus}
              disabled={pinLocked}
              mask
              autoFocus
              ariaLabel="Admin PIN"
              accentColor="var(--admin-green)"
              inkColor="#151b19"
              slotColor="#e8ebe2"
              digitColor="#151b19"
              dangerColor="#a8281c"
            />
            {loginError && <p className="admin-form-error" role="alert">{loginError}</p>}
            {pinLocked && (
              <div className="admin-pin-lockout">
                <p className="sr-only" role="status">{`PIN entry locked. Try again in ${lockoutTotal} seconds.`}</p>
                <div className="admin-pin-lockout-head" aria-hidden="true">
                  <span><Timer size={12} /> RETRY IN</span>
                  <b>{formatLockout(lockoutRemaining)}</b>
                </div>
                <span className="admin-pin-lockout-track" aria-hidden="true"><span className="admin-pin-lockout-fill" style={{ width: `${lockoutPercent}%` }} /></span>
              </div>
            )}
            <button className="admin-primary-button" type="submit" disabled={loginBusy || pinLocked || pin.length !== PIN_LENGTH}>{loginBusy ? <><LoaderCircle size={16} className="admin-spin" /> Checking access</> : <>Open the portal <ArrowRight size={16} /></>}</button>
          </form>
          <div className="admin-secure-note"><ShieldCheck size={16} /><span>Protected admin session · no school email required</span></div>
        </section>
        <span className="admin-login-foot">SCHOLAR VAULT <i /> LOYOLA JESUIT COLLEGE</span>
      </main>
    )
  }

  const displayError = error?.status === 401 ? 'Your admin session expired. Sign in again to continue.' : error?.message

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <a className="admin-wordmark" href="/"><Image className="admin-mark" src="/argentum-logo.png" alt="" width={37} height={37} /><span>SCHOLAR <b>VAULT</b><small>RESOURCE DESK</small></span></a>
        <div className="admin-topbar-actions"><span className="admin-session-pill"><i /> PRIVATE ADMIN</span><button className="admin-logout-button" onClick={logout}><LogOut size={16} /><span>Lock portal</span></button></div>
      </header>
      <div className="admin-main">
        <div className="admin-page-heading">
          <div><span className="admin-eyebrow">VAULT OPERATIONS <i /> MASTER CATALOG</span><h1>Resource desk</h1><p>Shape the collection. Import what you have, keep the catalog tidy.</p></div>
          <button className="admin-primary-button admin-import-open" onClick={openImport}><Upload size={16} /> Import a table</button>
        </div>
        {notice && <div className="admin-notice" role="status"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message"><X size={15} /></button></div>}
        <section className="admin-stats-row" aria-label="Catalog overview">
          <div className="admin-stat"><span>ON THIS PAGE</span><b>{resources.length.toLocaleString()}</b><small>catalog entries</small></div>
          <div className="admin-stat"><span>IMPORT FORMAT</span><b className="admin-stat-copy">XLSX · CSV · PASTE</b><small>column order can vary</small></div>
          <div className="admin-stat admin-stat-note"><Database size={18} /><span>Every saved row joins the shared Scholar Vault master catalog.</span></div>
        </section>
        <section className="admin-table-card" aria-label="Master resource table">
          <div className="admin-table-toolbar"><div><span className="admin-eyebrow">THE COLLECTION</span><h2>Master table</h2></div><label className="admin-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this page" aria-label="Search resources on this page" /></label></div>
          {displayError && <div className="admin-table-error" role="alert"><CircleAlert size={17} /><span>{displayError}</span>{error?.status === 401 && <button className="admin-inline-button" onClick={logout}>Return to PIN entry</button>}</div>}
          <div className="admin-grid-scroll">
            <table className="admin-grid">
              <thead><tr><th className="admin-row-number">#</th><th>RESOURCE</th><th>TYPE</th><th>SUBJECT</th><th>RECOMMENDED CLASSES</th><th>LINK</th><th>UPDATED</th><th aria-label="Row actions" /></tr></thead>
              <tbody>
                {isLoading && !resources.length ? <tr><td colSpan={8} className="admin-empty"><LoaderCircle size={18} className="admin-spin" />Opening the catalog…</td></tr> : filteredResources.length ? filteredResources.map((resource, index) => (
                  <tr key={resource.id}>
                    <td className="admin-row-number">{offset + index + 1}</td>
                    <td><div className="admin-resource-title">{resource.cover_url && <img src={resource.cover_url} alt="" loading="lazy" />}<span><b>{resource.title}</b><small>{resource.tags.slice(0, 2).join(' · ') || resource.description || 'No description added'}</small></span></div></td>
                    <td><span className="admin-type-pill">{resource.resource_type}</span></td>
                    <td>{resource.subject || <span className="admin-dash">—</span>}</td>
                    <td>{resource.classes.slice(0, 3).join(', ') || <span className="admin-dash">—</span>}</td>
                    <td><a className="admin-row-link" href={resource.resource_url} target="_blank" rel="noreferrer" aria-label={`Open ${resource.title} in a new tab`}><ArrowDownToLine size={14} />Open</a></td>
                    <td className="admin-date">{displayDate(resource.created_at)}</td>
                    <td><div className="admin-row-actions"><button onClick={() => setEditResource(resource)} aria-label={`Edit ${resource.title}`} title="Edit"><Pencil size={15} /></button><button onClick={() => deleteResource(resource)} aria-label={`Remove ${resource.title}`} title="Remove"><Trash2 size={15} /></button></div></td>
                  </tr>
                )) : <tr><td colSpan={8} className="admin-empty">{search ? 'No rows on this page match that search.' : 'No resources in this part of the catalog yet.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="admin-table-footer"><span>{offset + 1}–{offset + resources.length} <i /> {search ? 'matching this page' : 'catalog rows'}</span><div><button className="admin-page-button" onClick={() => setOffset(Math.max(0, offset - pageSize))} disabled={offset === 0 || isLoading}><ArrowLeft size={15} /> Previous</button><button className="admin-page-button" onClick={() => setOffset(offset + pageSize)} disabled={!data?.hasMore || isLoading}>Next <ArrowRight size={15} /></button></div></div>
        </section>
        <footer className="admin-footer"><span>Scholar Vault · Resource desk</span><span>Changes apply to the shared catalog.</span></footer>
      </div>

      {importOpen && (
        <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !importBusy) setImportOpen(false) }}>
          <section ref={importDialogRef} className="admin-import-modal" role="dialog" aria-modal="true" aria-labelledby="import-heading" aria-describedby="import-description" tabIndex={-1}>
            <header className="admin-modal-header"><div><span className="admin-eyebrow">BULK CATALOG INTAKE</span><h2 id="import-heading">Bring a table in</h2><p id="import-description">Column names can differ. We&apos;ll match what we recognize, then let you review it.</p></div><button className="admin-icon-button" onClick={() => setImportOpen(false)} aria-label="Close import" disabled={importBusy}><X size={18} /></button></header>
            <div className="admin-import-body">
              <label
                className={`admin-file-drop${dragActive ? ' is-dragging' : ''}`}
                onDragEnter={(event) => { event.preventDefault(); setDragActive(true) }}
                onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragActive(true) }}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false) }}
                onDrop={(event) => { event.preventDefault(); setDragActive(false); acceptSpreadsheetFile(event.dataTransfer.files?.[0]) }}
              >
                <input ref={fileRef} type="file" accept=".xlsx,.csv,.tsv" onChange={(event: ChangeEvent<HTMLInputElement>) => { const chosen = event.target.files?.[0]; event.target.value = ''; acceptSpreadsheetFile(chosen) }} />
                <FileSpreadsheet size={21} />
                <span><b>{file?.name || 'Drop an Excel or CSV file here, or browse'}</b><small>.xlsx, .csv and .tsv · first worksheet · up to 12 MB</small></span>
                <span className="admin-choose-file">Browse</span>
              </label>
              <div className="admin-or-divider"><span>OR PASTE FROM A SPREADSHEET</span></div>
              <textarea className="admin-paste-area" value={pastedTable} onChange={(event) => { setPastedTable(event.target.value); setFile(undefined); setImportTable(null) }} placeholder={'Paste cells directly from Excel or Sheets\nTitle\tType\tSubject\tRecommended classes\tResource link\tCover image'} rows={4} aria-label="Paste spreadsheet rows" />
              {!importTable && <button className="admin-secondary-button" onClick={reviewImport}><Search size={15} /> Review columns</button>}
              {importTable && <>
                <div className="admin-mapping-heading"><div><b>Review column matching</b><small>Choose what each heading means; unmapped columns are ignored.</small></div><span>{preparedRows.length.toLocaleString()} rows</span></div>
                <div className="admin-mapping-list">{importTable.headers.map((header, index) => <label className="admin-mapping-row" key={`${header}-${index}`}><span title={header}>{header || `Column ${index + 1}`}</span><ChevronDown size={14} /><select aria-label={`Map ${header || `column ${index + 1}`} to a field`} value={importTable.mapping[index] ?? ''} onChange={(event) => setColumnMapping(index, event.target.value)}><option value="">Ignore column</option>{importFields.map((field) => <option key={field} value={field}>{fieldLabels[field]}</option>)}</select></label>)}</div>
                <div className="admin-required-note"><ShieldCheck size={15} /> Required: title and resource URL. Unlisted types become Other.</div>
                {!hasCoreFields && <p className="admin-form-error" role="alert">Map one column to Title and one to Resource URL before importing.</p>}
                {invalidRows.length > 0 && <p className="admin-import-warning"><CircleAlert size={15} /> <span>{invalidRows.length.toLocaleString()} {invalidRows.length === 1 ? 'row' : 'rows'} will be skipped — {invalidSummary}{invalidRows.length > 3 ? ` · +${(invalidRows.length - 3).toLocaleString()} more` : ''}</span></p>}
                {readyRows.length > 0 && <div className="admin-preview-table"><div className="admin-preview-title">PREVIEW <span>FIRST {Math.min(4, readyRows.length)} VALID ROWS</span></div><div className="admin-preview-scroll"><table><thead><tr><th>Title</th><th>Type</th><th>Subject</th><th>Recommended classes</th><th>Resource URL</th><th>Cover image</th></tr></thead><tbody>{readyRows.slice(0, 4).map((row, index) => <tr key={`${row.title}-${index}`}><td>{row.title}</td><td>{row.resource_type}</td><td>{row.subject || '—'}</td><td>{row.classes.join(', ') || '—'}</td><td>{row.resource_url}</td><td>{row.cover_url || '—'}</td></tr>)}</tbody></table></div></div>}
                <label className="admin-uploader-select"><span>Attribute imported rows to a teacher</span><select value={selectedUploaderId} onChange={(event) => setUploaderId(event.target.value)} disabled={!teachers.length}><option value="">{teachers.length ? 'Choose a teacher' : 'No teacher profiles found'}</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name} · {teacher.id.slice(-6)}</option>)}</select></label>
              </>}
              {importError && <p className="admin-form-error" role="alert">{importError}</p>}
            </div>
            <footer className="admin-modal-footer"><span>{importBusy ? `Processing ${importProgress.toLocaleString()} / ${readyRows.length.toLocaleString()}…` : importTable ? `${readyRows.length.toLocaleString()} ready · ${invalidRows.length.toLocaleString()} invalid` : 'Your source file stays on this device.'}</span><div>{importTable && !importBusy && <button className="admin-secondary-button" onClick={() => { setImportTable(null); setImportError('') }}>Change table</button>}<button className="admin-primary-button" onClick={uploadRows} disabled={!importTable || !hasCoreFields || !selectedUploaderId || !readyRows.length || importBusy}>{importBusy ? <><LoaderCircle size={15} className="admin-spin" /> Importing</> : <><Plus size={15} /> Add {readyRows.length.toLocaleString()} {readyRows.length === 1 ? 'row' : 'rows'}</>}</button></div></footer>
          </section>
        </div>
      )}

      {editResource && (
        <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !editBusy) setEditResource(null) }}>
          <section ref={editDialogRef} className="admin-editor-modal" role="dialog" aria-modal="true" aria-labelledby="edit-heading" aria-describedby="edit-description" tabIndex={-1}>
            <header className="admin-modal-header"><div><span className="admin-eyebrow">MASTER CATALOG</span><h2 id="edit-heading">Edit resource</h2><p id="edit-description">Changes are saved to the shared Scholar Vault table.</p></div><button className="admin-icon-button" onClick={() => setEditResource(null)} aria-label="Close editor" disabled={editBusy}><X size={18} /></button></header>
            <form className="admin-edit-form" onSubmit={saveEdit}>
              <label>Title<input name="title" defaultValue={editResource.title} maxLength={RESOURCE_LIMITS.title} required /></label>
              <div className="admin-edit-grid"><label>Resource type<select name="resource_type" defaultValue={editResource.resource_type} required>{RESOURCE_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label><label>Subject<input name="subject" defaultValue={editResource.subject} maxLength={RESOURCE_LIMITS.subject} /></label></div>
              <label>Description<textarea name="description" defaultValue={editResource.description} maxLength={RESOURCE_LIMITS.description} rows={3} /></label>
              <label>Resource URL<input name="resource_url" type="url" defaultValue={editResource.resource_url} required /></label>
              <label>Cover image URL<input name="cover_url" type="url" defaultValue={editResource.cover_url ?? ''} /></label>
              <div className="admin-edit-grid"><label>Recommended classes<input name="classes" defaultValue={editResource.classes.join(', ')} placeholder="e.g. JSS1, SS2" /></label><label>Tags<input name="tags" defaultValue={editResource.tags.join(', ')} placeholder="Comma separated" /></label></div>
              <label>Visibility<select name="visibility" defaultValue={editResource.visibility}><option value="school">Students and teachers</option><option value="teachers">Teachers only</option></select></label>
              <footer className="admin-modal-footer"><span>Uploader assignment stays unchanged.</span><button className="admin-primary-button" disabled={editBusy}>{editBusy ? <><LoaderCircle size={15} className="admin-spin" /> Saving</> : <><Check size={15} /> Save changes</>}</button></footer>
            </form>
          </section>
        </div>
      )}
    </main>
  )
}
