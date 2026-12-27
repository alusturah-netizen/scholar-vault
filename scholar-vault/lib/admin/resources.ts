export const ADMIN_RESOURCE_COLUMNS = 'id,title,description,resource_type,subject,classes,tags,cover_url,resource_url,visibility,uploader_id,created_at'

export const RESOURCE_TYPES = ['Textbook', 'Past questions', 'Study guide', 'Notes', 'Worksheet', 'Video', 'Presentation', 'Other'] as const
export const RESOURCE_VISIBILITIES = ['school', 'teachers'] as const
export const RESOURCE_LIMITS = { title: 180, description: 2000, subject: 120, resource_type: 80, cover_url: 2048, resource_url: 2048 } as const

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MUTABLE_FIELDS = new Set(['title', 'description', 'resource_type', 'subject', 'classes', 'tags', 'cover_url', 'resource_url', 'visibility'])
const TEXT_LIMITS: Record<string, number> = { ...RESOURCE_LIMITS, visibility: 60 }
const LIMIT_MESSAGES: Record<string, string> = {
  title: `Title must be ${RESOURCE_LIMITS.title} characters or fewer.`,
  description: `Description must be ${RESOURCE_LIMITS.description.toLocaleString('en-US')} characters or fewer.`,
  subject: `Subject must be ${RESOURCE_LIMITS.subject} characters or fewer.`,
  resource_type: 'Resource type is too long.',
  cover_url: 'Cover image URL is too long.',
  resource_url: 'Resource URL is too long.',
  visibility: 'Visibility is too long.',
}

const RESOURCE_TYPE_ALIASES: Record<string, string> = {
  textbook: 'Textbook', book: 'Textbook', books: 'Textbook', ebook: 'Textbook', coursebook: 'Textbook',
  'past questions': 'Past questions', 'past question': 'Past questions', 'past paper': 'Past questions', 'past papers': 'Past questions',
  exam: 'Past questions', exams: 'Past questions', 'exam prep': 'Past questions', 'exam preparation': 'Past questions',
  test: 'Past questions', tests: 'Past questions', 'practice questions': 'Past questions', 'question bank': 'Past questions', questions: 'Past questions',
  'study guide': 'Study guide', 'study guides': 'Study guide', 'revision guide': 'Study guide', 'revision guides': 'Study guide', guide: 'Study guide',
  notes: 'Notes', note: 'Notes', handout: 'Notes', handouts: 'Notes', summary: 'Notes', 'revision notes': 'Notes', 'lesson notes': 'Notes',
  worksheet: 'Worksheet', worksheets: 'Worksheet', exercise: 'Worksheet', exercises: 'Worksheet', assignment: 'Worksheet', assignments: 'Worksheet', 'problem set': 'Worksheet',
  video: 'Video', videos: 'Video', youtube: 'Video', lecture: 'Video', 'lecture video': 'Video',
  presentation: 'Presentation', presentations: 'Presentation', slides: 'Presentation', slide: 'Presentation', slideshow: 'Presentation', deck: 'Presentation', ppt: 'Presentation', powerpoint: 'Presentation',
  other: 'Other', misc: 'Other', pdf: 'Other', document: 'Other', file: 'Other',
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

export function canonicalResourceType(value: unknown): (typeof RESOURCE_TYPES)[number] {
  const raw = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
  const normalized = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!normalized) return 'Other'
  const direct = RESOURCE_TYPES.find((type) => type.toLowerCase() === normalized)
  if (direct) return direct
  return (RESOURCE_TYPE_ALIASES[normalized] as (typeof RESOURCE_TYPES)[number] | undefined) ?? 'Other'
}

export function canonicalVisibility(value: unknown): (typeof RESOURCE_VISIBILITIES)[number] {
  const normalized = (typeof value === 'string' ? value : '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()
  return normalized.startsWith('teacher') ? 'teachers' : 'school'
}

function stringValue(value: unknown, field: string) {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const result = String(value).trim()
  return result.length <= (TEXT_LIMITS[field] ?? 240) ? result : null
}

function listValue(value: unknown) {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;|\n]/) : []
  return [...new Set(list.map((item) => String(item).trim()).filter(Boolean))].slice(0, 30).map((item) => item.slice(0, 100))
}

function classValue(value: unknown) {
  return listValue(value).map((item) => {
    const match = /^(jss|ss)\s*([1-3])$/i.exec(item)
    return match ? `${match[1].toUpperCase()}${match[2]}` : item
  })
}

function validHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export type ResourceInput = {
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
}

export function normalizeResource(input: Record<string, unknown>, uploaderId: string): { data?: ResourceInput; error?: string } {
  const fields = ['title', 'description', 'resource_type', 'subject', 'cover_url', 'resource_url', 'visibility'] as const
  const values: Record<string, string> = {}
  for (const field of fields) {
    const value = stringValue(input[field], field)
    if (value === null) return { error: LIMIT_MESSAGES[field] ?? `${field} is too long` }
    values[field] = value
  }

  if (!values.title) return { error: 'Title is required' }
  if (!values.resource_type) return { error: 'Resource type is required' }
  if (!values.resource_url || !validHttpUrl(values.resource_url)) return { error: 'A valid resource URL is required' }
  if (values.cover_url && !validHttpUrl(values.cover_url)) return { error: 'Cover image must be a valid web URL' }
  if (!isUuid(uploaderId)) return { error: 'Choose a valid teacher profile for the uploader' }

  return {
    data: {
      title: values.title,
      description: values.description,
      resource_type: canonicalResourceType(values.resource_type),
      subject: values.subject,
      classes: classValue(input.classes),
      tags: listValue(input.tags),
      cover_url: values.cover_url || null,
      resource_url: values.resource_url,
      visibility: canonicalVisibility(values.visibility),
      uploader_id: uploaderId,
    },
  }
}

export function normalizeResourcePatch(input: Record<string, unknown>) {
  const output: Record<string, string | string[] | null> = {}
  for (const [field, value] of Object.entries(input)) {
    if (!MUTABLE_FIELDS.has(field)) continue
    if (field === 'classes' || field === 'tags') {
      output[field] = field === 'classes' ? classValue(value) : listValue(value)
      continue
    }
    const normalized = stringValue(value, field)
    if (normalized === null) return { error: LIMIT_MESSAGES[field] ?? `${field} is too long` }
    if ((field === 'title' || field === 'resource_type' || field === 'resource_url') && !normalized) return { error: `${field} is required` }
    if ((field === 'cover_url' || field === 'resource_url') && normalized && !validHttpUrl(normalized)) return { error: `${field} must be a valid web URL` }
    if (field === 'resource_type') {
      output[field] = canonicalResourceType(normalized)
      continue
    }
    if (field === 'visibility') {
      output[field] = canonicalVisibility(normalized)
      continue
    }
    output[field] = field === 'cover_url' && !normalized ? null : normalized
  }
  if (Object.keys(output).length === 0) return { error: 'No editable fields were provided' }
  return { data: output }
}
