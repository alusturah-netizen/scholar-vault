import { NextRequest, NextResponse } from 'next/server'
import { hasValidAdminRequest } from '@/lib/admin/auth'
import { normalizeResource, normalizeResourcePatch, isUuid, ADMIN_RESOURCE_COLUMNS } from '@/lib/admin/resources'
import { createAdminClient } from '@/lib/admin/supabase'

export const dynamic = 'force-dynamic'
const PAGE_SIZE = 50
const MAX_IMPORT_BATCH = 50
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' }

function authorized(request: NextRequest) {
  return hasValidAdminRequest(request)
}

function unauthorized() {
  return NextResponse.json({ error: 'Sign in to the admin portal.' }, { status: 401, headers: noStore })
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  const offsetInput = Number(request.nextUrl.searchParams.get('offset') ?? 0)
  const offset = Number.isSafeInteger(offsetInput) ? Math.min(Math.max(offsetInput, 0), 1000000) : 0
  try {
    const admin = createAdminClient()
    const [resourceResult, teacherResult] = await Promise.all([
      admin.from('resources').select(ADMIN_RESOURCE_COLUMNS).order('created_at', { ascending: false }).range(offset, offset + PAGE_SIZE - 1),
      admin.from('profiles').select('id,display_name').eq('account_type', 'teacher').order('display_name', { ascending: true }).limit(500),
    ])
    if (resourceResult.error || teacherResult.error) throw new Error('Admin data query failed')
    return NextResponse.json({
      resources: resourceResult.data ?? [],
      teachers: (teacherResult.data ?? []).map((teacher) => ({ id: teacher.id, name: teacher.display_name?.trim() || 'Teacher account' })),
      offset,
      pageSize: PAGE_SIZE,
      hasMore: (resourceResult.data?.length ?? 0) === PAGE_SIZE,
    }, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'The resource table could not be loaded.' }, { status: 503, headers: noStore })
  }
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  let body: { rows?: unknown; uploaderId?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'The import data could not be read.' }, { status: 400, headers: noStore })
  }
  if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > MAX_IMPORT_BATCH || !isUuid(body.uploaderId)) {
    return NextResponse.json({ error: `Choose a teacher and import between 1 and ${MAX_IMPORT_BATCH} rows at a time.` }, { status: 400, headers: noStore })
  }

  const normalized = body.rows.map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return { index, error: 'Row must contain columns.' }
    const result = normalizeResource(row as Record<string, unknown>, body.uploaderId as string)
    return result.error ? { index, error: result.error } : { index, data: result.data }
  })
  const invalid = normalized.filter((row) => row.error)
  if (invalid.length) {
    return NextResponse.json({ error: 'Some rows need attention before they can be imported.', invalidRows: invalid.map(({ index, error }) => ({ row: index + 1, error })) }, { status: 422, headers: noStore })
  }

  try {
    const admin = createAdminClient()
    const { data: teacher, error: teacherError } = await admin.from('profiles').select('id').eq('id', body.uploaderId).eq('account_type', 'teacher').maybeSingle()
    if (teacherError || !teacher) return NextResponse.json({ error: 'Choose an existing teacher profile as the uploader.' }, { status: 422, headers: noStore })
    const batchRows = normalized.map((row) => row.data!)
    const { data: existingRows, error: existingError } = await admin.from('resources').select('resource_url').eq('uploader_id', body.uploaderId).in('resource_url', [...new Set(batchRows.map((row) => row.resource_url))])
    if (existingError) throw new Error('Duplicate check failed')
    const existingUrls = new Set((existingRows ?? []).map((row) => row.resource_url))
    const seenUrls = new Set<string>()
    const rowsToInsert = batchRows.filter((row) => {
      if (existingUrls.has(row.resource_url) || seenUrls.has(row.resource_url)) return false
      seenUrls.add(row.resource_url)
      return true
    })
    if (!rowsToInsert.length) return NextResponse.json({ imported: 0, duplicatesSkipped: batchRows.length, resources: [] }, { status: 201, headers: noStore })
    const { data, error } = await admin.from('resources').insert(rowsToInsert).select(ADMIN_RESOURCE_COLUMNS)
    if (error) {
      return NextResponse.json({ error: 'The database rejected this batch. Check that every title is 180 characters or fewer and every description is 2,000 characters or fewer.' }, { status: 422, headers: noStore })
    }
    return NextResponse.json({ imported: data?.length ?? 0, duplicatesSkipped: batchRows.length - rowsToInsert.length, resources: data ?? [] }, { status: 201, headers: noStore })
  } catch {
    return NextResponse.json({ error: 'The batch could not be added to the master table.' }, { status: 503, headers: noStore })
  }
}

export async function PATCH(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  let body: { id?: unknown; values?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'The edit could not be read.' }, { status: 400, headers: noStore })
  }
  if (!isUuid(body.id) || !body.values || typeof body.values !== 'object' || Array.isArray(body.values)) {
    return NextResponse.json({ error: 'Choose a valid resource to update.' }, { status: 400, headers: noStore })
  }
  const normalized = normalizeResourcePatch(body.values as Record<string, unknown>)
  if (normalized.error) return NextResponse.json({ error: normalized.error }, { status: 422, headers: noStore })
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.from('resources').update(normalized.data!).eq('id', body.id).select(ADMIN_RESOURCE_COLUMNS).single()
    if (error || !data) throw new Error('Resource update failed')
    return NextResponse.json({ resource: data }, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'That resource could not be updated.' }, { status: 503, headers: noStore })
  }
}

export async function DELETE(request: NextRequest) {
  if (!authorized(request)) return unauthorized()
  let body: { id?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'The delete request could not be read.' }, { status: 400, headers: noStore })
  }
  if (!isUuid(body.id)) return NextResponse.json({ error: 'Choose a valid resource to remove.' }, { status: 400, headers: noStore })
  try {
    const admin = createAdminClient()
    const { error } = await admin.from('resources').delete().eq('id', body.id)
    if (error) throw new Error('Resource delete failed')
    return NextResponse.json({ deleted: true }, { headers: noStore })
  } catch {
    return NextResponse.json({ error: 'That resource could not be removed.' }, { status: 503, headers: noStore })
  }
}
