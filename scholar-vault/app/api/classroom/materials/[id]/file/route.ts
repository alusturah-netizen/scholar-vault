import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const allowedTypes = new Set([
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
])
const inlineTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: material, error: materialError } = await supabase
    .from('class_materials')
    .select('object_path,mime_type,file_name')
    .eq('id', id)
    .maybeSingle()
  if (materialError || !material) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const mimeType = allowedTypes.has(material.mime_type) ? material.mime_type : 'application/octet-stream'
  const { data: file, error: fileError } = await supabase.storage.from('classroom-materials').download(material.object_path)
  if (fileError || !file) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const download = request.nextUrl.searchParams.get('download') === '1'
  const safeName = material.file_name.replace(/[\r\n"\\]/g, '_')
  const disposition = !download && inlineTypes.has(mimeType) ? 'inline' : 'attachment'
  return new NextResponse(file, {
    headers: {
      'Content-Type': mimeType,
      'Content-Length': String(file.size),
      'Content-Disposition': `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(material.file_name)}`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
