import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: classRecord, error: classError } = await supabase
    .from('classes')
    .select('cover_url')
    .eq('id', id)
    .maybeSingle()
  const path = classRecord?.cover_url
  if (classError || !path || !path.startsWith(`${id}/`)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const mimeType = MIME_BY_EXTENSION[path.split('.').pop()?.toLowerCase() ?? '']
  if (!mimeType) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: file, error: fileError } = await supabase.storage.from('classroom-materials').download(path)
  if (fileError || !file) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  return new NextResponse(file, {
    headers: {
      'Content-Type': mimeType,
      'Content-Length': String(file.size),
      'Cache-Control': 'private, max-age=3600, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
