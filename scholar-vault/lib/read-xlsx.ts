const UNREADABLE = 'We could not open this workbook. It may be an old .xls or password-protected file — save it as .xlsx or .csv and try again.'
const TOO_LARGE = 'Keep the first worksheet under 5,000 rows and 40 columns.'

type ZipEntry = { async(type: 'string'): Promise<string> }

function normalizePart(path: string) {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
}

function parseXml(xml: string): Document | null {
  const parser = new DOMParser()
  const parsed = parser.parseFromString(xml, 'application/xml')
  if (!parsed.getElementsByTagNameNS('*', 'parsererror').length) return parsed
  // Some generators (ClosedXML, OpenXML SDK) emit namespace prefixes without declaring them.
  const stripped = xml
    .replace(/<(\/?)[A-Za-z_][\w.-]*:/g, '<$1')
    .replace(/\s[A-Za-z_][\w.-]*:(?=[A-Za-z_][\w.-]*\s*=)/g, ' ')
  const retry = parser.parseFromString(stripped, 'application/xml')
  return retry.getElementsByTagNameNS('*', 'parsererror').length ? null : retry
}

function byLocalName(root: Document | Element, name: string) {
  return Array.from(root.getElementsByTagNameNS('*', name))
}

function childrenByName(parent: Element, name: string) {
  return Array.from(parent.children).filter((child) => child.localName === name)
}

function attribute(element: Element, name: string) {
  const direct = element.getAttribute(name)
  if (direct !== null) return direct
  for (const attr of Array.from(element.attributes)) {
    if (attr.localName === name || attr.name.endsWith(`:${name}`)) return attr.value
  }
  return ''
}

function resolvePart(dir: string, target: string) {
  const segments = target.startsWith('/') ? [] : dir.split('/').filter(Boolean)
  for (const segment of target.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') segments.pop()
    else segments.push(segment)
  }
  return segments.join('/').toLowerCase()
}

function clean(text: string) {
  return text.replace(/\r\n?/g, '\n').trim()
}

// Concatenates the <t> runs of a shared-string or inline-string element, skipping phonetic guides.
function runText(element: Element): string {
  let text = ''
  for (const child of Array.from(element.children)) {
    if (child.localName === 't') text += child.textContent ?? ''
    else if (child.localName === 'r') text += runText(child)
  }
  return text
}

function columnIndex(letters: string) {
  let index = 0
  for (const letter of letters.toUpperCase()) index = index * 26 + (letter.charCodeAt(0) - 64)
  return index - 1
}

function cellText(cell: Element, sharedStrings: string[]) {
  const type = attribute(cell, 't')
  if (type === 'inlineStr') {
    const inline = childrenByName(cell, 'is')[0]
    return inline ? clean(runText(inline)) : ''
  }
  const raw = childrenByName(cell, 'v')[0]?.textContent ?? ''
  if (type === 's') return clean(sharedStrings[Number(raw)] ?? '')
  if (type === 'b') return raw.trim() === '1' ? 'true' : 'false'
  return clean(raw)
}

export async function readXlsxRows(data: ArrayBuffer): Promise<string[][]> {
  const { default: JSZip } = await import('jszip')
  const files = new Map<string, ZipEntry>()
  try {
    const zip = await JSZip.loadAsync(data)
    zip.forEach((path, entry) => {
      if (!entry.dir) files.set(normalizePart(path), entry)
    })
  } catch {
    throw new Error(UNREADABLE)
  }

  const readXml = async (path: string) => {
    const entry = files.get(path)
    if (!entry) return null
    try {
      return parseXml(await entry.async('string'))
    } catch {
      return null
    }
  }

  const workbookPath = files.has('xl/workbook.xml')
    ? 'xl/workbook.xml'
    : [...files.keys()].filter((path) => path.endsWith('workbook.xml')).sort((a, b) => a.length - b.length)[0]
  const workbookDoc = workbookPath ? await readXml(workbookPath) : null
  if (!workbookPath || !workbookDoc) throw new Error(UNREADABLE)

  const dir = workbookPath.includes('/') ? workbookPath.slice(0, workbookPath.lastIndexOf('/')) : ''
  const fileName = workbookPath.slice(workbookPath.lastIndexOf('/') + 1)
  const relationships = new Map<string, { target: string; type: string }>()
  const relsDoc = await readXml(`${dir ? `${dir}/` : ''}_rels/${fileName}.rels`)
  if (relsDoc) {
    for (const rel of byLocalName(relsDoc, 'Relationship')) {
      const id = attribute(rel, 'Id')
      const target = attribute(rel, 'Target')
      if (id && target) relationships.set(id, { target: resolvePart(dir, target), type: attribute(rel, 'Type') })
    }
  }
  const relationshipList = [...relationships.values()]

  // Sheets in workbook order; fall back to the first worksheet part for files with plain namespaces.
  let sheetPath = ''
  for (const sheet of byLocalName(workbookDoc, 'sheet')) {
    const rel = relationships.get(attribute(sheet, 'id'))
    if (rel && files.has(rel.target) && (!rel.type || rel.type.endsWith('/worksheet'))) {
      sheetPath = rel.target
      break
    }
  }
  if (!sheetPath) {
    sheetPath = [...files.keys()].filter((path) => /(^|\/)worksheets\/[^/]+\.xml$/.test(path)).sort()[0] ?? ''
  }
  if (!sheetPath) throw new Error('The spreadsheet does not contain a worksheet.')

  const sharedStrings: string[] = []
  const sharedPath = relationshipList.find((rel) => rel.type.endsWith('/sharedStrings'))?.target ?? `${dir ? `${dir}/` : ''}sharedstrings.xml`
  const sharedDoc = await readXml(sharedPath)
  if (sharedDoc) {
    for (const item of byLocalName(sharedDoc, 'si')) sharedStrings.push(runText(item))
  }

  const sheetDoc = await readXml(sheetPath)
  if (!sheetDoc) throw new Error(UNREADABLE)

  const rows: string[][] = []
  for (const rowElement of byLocalName(sheetDoc, 'row')) {
    const values: string[] = []
    let nextColumn = 0
    for (const cell of childrenByName(rowElement, 'c')) {
      const letters = /^[A-Za-z]+/.exec(attribute(cell, 'r'))?.[0]
      const column = letters ? columnIndex(letters) : nextColumn
      nextColumn = column + 1
      const text = cellText(cell, sharedStrings)
      if (!text) continue
      if (column >= 40) throw new Error(TOO_LARGE)
      values[column] = text
    }
    while (values.length > 0 && !values[values.length - 1]) values.length -= 1
    if (values.length === 0) continue
    rows.push(Array.from(values, (value) => value ?? ''))
    if (rows.length > 5001) throw new Error(TOO_LARGE)
  }

  return rows
}
