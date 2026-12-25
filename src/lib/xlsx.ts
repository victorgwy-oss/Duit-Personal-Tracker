// A small Excel workbook writer: just enough to turn tables into a real .xlsx
// (typed dates and numbers, bold frozen headers, filters) without adding a
// large library to a phone app. An .xlsx is a zip of XML files; the zip entries
// are stored uncompressed, which every spreadsheet program reads.

export type ColType = 'text' | 'date' | 'datetime' | 'money' | 'number' | 'integer' | 'percent' | 'month'

export interface Column {
  header: string
  type?: ColType // default text
  width?: number // in characters
}

export type Cell = string | number | boolean | null | undefined

export interface Sheet {
  name: string // at most 31 characters, none of []:*?/\
  columns: Column[]
  rows: Cell[][] // dates as "YYYY-MM-DD", datetimes as "YYYY-MM-DD HH:mm", months as "YYYY-MM"
}

// Position of each type in the cellXfs list below (0 = plain, 1 = header).
const STYLE: Record<ColType, number> = {
  text: 0,
  date: 2,
  datetime: 3,
  money: 4,
  number: 5,
  integer: 6,
  percent: 7,
  month: 8,
}
const WIDTH: Record<ColType, number> = {
  text: 18,
  date: 12,
  datetime: 17,
  money: 13,
  number: 11,
  integer: 11,
  percent: 11,
  month: 11,
}

// Control characters aren't allowed in XML at all, even escaped.
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g

function esc(s: string): string {
  return s
    .replace(BAD_CHARS, '')
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (m) => (m.length === 2 ? m : '')) // drop half emoji
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Excel stores dates as days since 1899-12-30, with the time as a fraction.
export function excelSerial(value: string): number | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2})(?: (\d{2}):(\d{2}))?)?$/.exec(value)
  if (!m) return null
  const ms = Date.UTC(+m[1], +m[2] - 1, +(m[3] ?? 1), +(m[4] ?? 0), +(m[5] ?? 0))
  return ms / 86_400_000 + 25_569
}

export function colLetter(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

// Text always goes in as text, so a note like "=1+1" can never run as a formula.
function textCell(ref: string, s: string, style: number): string {
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(s.slice(0, 32_000))}</t></is></c>`
}

function cellXml(ref: string, value: Cell, type: ColType): string {
  if (value == null || value === '') return ''
  if (typeof value === 'boolean') return textCell(ref, value ? 'Yes' : 'No', 0)
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}" s="${STYLE[type]}"><v>${value}</v></c>` : ''
  if (type === 'date' || type === 'datetime' || type === 'month') {
    const serial = excelSerial(value)
    if (serial != null) return `<c r="${ref}" s="${STYLE[type]}"><v>${serial}</v></c>`
  }
  return textCell(ref, value, 0)
}

function sheetXml(sheet: Sheet): string {
  const cols = sheet.columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? Math.max(WIDTH[c.type ?? 'text'], c.header.length + 4)}" customWidth="1"/>`)
    .join('')
  const head = `<row r="1">${sheet.columns.map((c, i) => textCell(`${colLetter(i)}1`, c.header, 1)).join('')}</row>`
  const body = sheet.rows
    .map((row, r) => `<row r="${r + 2}">${sheet.columns.map((c, i) => cellXml(`${colLetter(i)}${r + 2}`, row[i], c.type ?? 'text')).join('')}</row>`)
    .join('')
  const range = `A1:${colLetter(sheet.columns.length - 1)}${sheet.rows.length + 1}`
  return (
    XML +
    `<worksheet xmlns="${MAIN}"><dimension ref="${range}"/>` +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${cols}</cols><sheetData>${head}${body}</sheetData><autoFilter ref="${range}"/></worksheet>`
  )
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

const STYLES =
  XML +
  `<styleSheet xmlns="${MAIN}">` +
  '<numFmts count="4"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/><numFmt numFmtId="166" formatCode="mmm\\ yyyy"/><numFmt numFmtId="167" formatCode="#,##0.0#"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="9">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  [164, 165, 4, 167, 3, 10, 166]
    .map((n) => `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`)
    .join('') +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'

export function buildXlsx(sheets: Sheet[]): Uint8Array {
  const files: [string, string][] = [
    [
      '[Content_Types].xml',
      XML +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>` +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('') +
        '</Types>',
    ],
    ['_rels/.rels', XML + `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    [
      'xl/workbook.xml',
      XML +
        `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>` +
        sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        '</sheets></workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      XML +
        `<Relationships xmlns="${PKG_REL}">` +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]
  const enc = new TextEncoder()
  return zipStore(files.map(([name, text]) => ({ name, data: enc.encode(text) })))
}

// ---- Zip (stored, no compression) ----

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const entries = files.map((f) => ({ ...f, nameBytes: new TextEncoder().encode(f.name), crc: crc32(f.data) }))
  const size = entries.reduce((s, e) => s + 30 + 46 + 2 * e.nameBytes.length + e.data.length, 22)
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  let p = 0
  const u16 = (n: number) => { view.setUint16(p, n, true); p += 2 }
  const u32 = (n: number) => { view.setUint32(p, n, true); p += 4 }
  const bytes = (b: Uint8Array) => { out.set(b, p); p += b.length }
  // Fields shared by the local and central headers.
  const common = (e: (typeof entries)[number]) => {
    u16(20); u16(0x0800); u16(0) // version, UTF-8 names, stored
    u16(0); u16(0x21) // time, date (1980-01-01)
    u32(e.crc); u32(e.data.length); u32(e.data.length)
    u16(e.nameBytes.length); u16(0)
  }
  const offsets = entries.map((e) => {
    const at = p
    u32(0x04034b50); common(e); bytes(e.nameBytes); bytes(e.data)
    return at
  })
  const dirStart = p
  entries.forEach((e, i) => {
    u32(0x02014b50); u16(20); common(e)
    u16(0); u16(0); u16(0); u32(0); u32(offsets[i]); bytes(e.nameBytes)
  })
  const dirSize = p - dirStart
  u32(0x06054b50); u16(0); u16(0); u16(entries.length); u16(entries.length); u32(dirSize); u32(dirStart); u16(0)
  return out
}
