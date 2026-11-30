import { IMPORT_LIMITS, MAX_IMAGE_MIB, MAX_IMAGE_MEGAPIXELS, type OreRecord } from '../types/api'
import { ERROR_CODE_META, STATUS_META, formatLocalDateTime, hasTimezoneOffset } from './format'

export const REQUIRED_MANIFEST_COLUMNS = [
  'filename',
  'declarant',
  'plate_number',
  'captured_at',
] as const

export interface ManifestRow {
  lineNumber: number
  filename: string
  declarant: string
  plate_number: string
  captured_at: string
}

export interface ParsedManifest {
  headers: string[]
  rows: ManifestRow[]
  /** Blocking errors that cause backend POST /imports to reject the whole batch with HTTP 422 */
  blockingErrors: string[]
}

export type PreflightRowState =
  | 'ready'
  | 'missing_image'
  | 'missing_metadata'
  | 'invalid_metadata'
  | 'image_too_large'
  | 'invalid_format'

export interface PreflightEntry {
  filename: string
  csvRow: ManifestRow | null
  file: File | null
  state: PreflightRowState
  reason: string
  dimensions?: { width: number; height: number } | null
}

/**
 * RFC 4180 compliant CSV parser supporting UTF-8 BOM, CRLF/LF, quoted commas & escaped quotes.
 * Mirrors Python's `csv.DictReader(..., strict=True)` rules used in `backend/imports.py`.
 */
export function parseCsvTable(rawText: string): { rows: string[][]; error: string | null } {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false
  let fieldStarted = false

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          currentField += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        currentField += char
      }
      continue
    }

    if (char === '"' && !fieldStarted) {
      inQuotes = true
      fieldStarted = true
      continue
    }

    if (char === '"') {
      return { rows: [], error: 'CSV 引号格式不合法，请在包含引号或逗号的字段两侧加上双引号' }
    }

    if (char === ',') {
      currentRow.push(currentField)
      currentField = ''
      fieldStarted = false
      continue
    }

    if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') {
        i += 1
      }
      currentRow.push(currentField)
      // Ignore completely empty trailing blank line at EOF
      const isEmptyLine = currentRow.length === 1 && currentRow[0] === ''
      if (!isEmptyLine) {
        rows.push(currentRow)
      }
      currentRow = []
      currentField = ''
      fieldStarted = false
      continue
    }

    currentField += char
    fieldStarted = true
  }

  if (inQuotes) {
    return { rows: [], error: 'CSV 存在未闭合的双引号' }
  }

  if (fieldStarted || currentRow.length > 0) {
    currentRow.push(currentField)
    const isEmptyLine = currentRow.length === 1 && currentRow[0] === ''
    if (!isEmptyLine) {
      rows.push(currentRow)
    }
  }

  return { rows, error: null }
}

export function isValidPlainFilename(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  if (trimmed === '.' || trimmed === '..') return false
  if (trimmed.includes('/') || trimmed.includes('\\')) return false
  return true
}

export function parseManifestCsv(rawText: string, byteLength?: number): ParsedManifest {
  const blockingErrors: string[] = []
  const size = byteLength ?? new TextEncoder().encode(rawText).byteLength
  if (size > IMPORT_LIMITS.MAX_CSV_BYTES) {
    blockingErrors.push('CSV 清单体积超过 128 KiB 上限')
    return { headers: [], rows: [], blockingErrors }
  }

  const { rows: table, error } = parseCsvTable(rawText)
  if (error) {
    blockingErrors.push(error)
    return { headers: [], rows: [], blockingErrors }
  }

  if (table.length === 0) {
    blockingErrors.push('CSV 清单为空，缺少必填表头：filename, declarant, plate_number, captured_at')
    return { headers: [], rows: [], blockingErrors }
  }

  const headers = table[0]
  const uniqueHeaders = new Set(headers)
  const missingCols = REQUIRED_MANIFEST_COLUMNS.filter((col) => !uniqueHeaders.has(col))
  if (missingCols.length > 0) {
    blockingErrors.push(`CSV 表头缺少必需列：${missingCols.join(', ')}`)
  }
  if (uniqueHeaders.size !== headers.length) {
    blockingErrors.push('CSV 表头存在重复列名')
  }
  if (blockingErrors.length > 0) {
    return { headers, rows: [], blockingErrors }
  }

  const colIndex = {
    filename: headers.indexOf('filename'),
    declarant: headers.indexOf('declarant'),
    plate_number: headers.indexOf('plate_number'),
    captured_at: headers.indexOf('captured_at'),
  }

  const parsedRows: ManifestRow[] = []
  const seenFilenames = new Set<string>()

  for (let idx = 1; idx < table.length; idx += 1) {
    const lineNumber = idx + 1
    const cells = table[idx]
    if (cells.length > headers.length) {
      blockingErrors.push(`第 ${lineNumber} 行字段数量（${cells.length}）多于表头列数（${headers.length}）`)
      continue
    }

    const filename = (cells[colIndex.filename] ?? '').trim()
    if (!isValidPlainFilename(filename)) {
      blockingErrors.push(`第 ${lineNumber} 行 filename 不合法（须为纯文件名，不能包含路径斜杠）`)
      continue
    }

    if (seenFilenames.has(filename)) {
      blockingErrors.push(`第 ${lineNumber} 行存在重复文件名：${filename}`)
      continue
    }
    seenFilenames.add(filename)

    if (parsedRows.length >= IMPORT_LIMITS.MAX_ITEMS) {
      blockingErrors.push(`CSV 清单超出单批上限（最多 ${IMPORT_LIMITS.MAX_ITEMS} 条记录）`)
      break
    }

    parsedRows.push({
      lineNumber,
      filename,
      declarant: (cells[colIndex.declarant] ?? '').trim(),
      plate_number: (cells[colIndex.plate_number] ?? '').trim(),
      captured_at: (cells[colIndex.captured_at] ?? '').trim(),
    })
  }

  return { headers, rows: parsedRows, blockingErrors }
}

export function isSupportedImageExtension(filename: string): boolean {
  const lower = filename.toLowerCase()
  return IMPORT_LIMITS.ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export function reconcileManifestAndFiles(
  manifest: ParsedManifest | null,
  files: File[],
  dimensionsMap?: Record<string, { width: number; height: number } | null>,
): {
  entries: PreflightEntry[]
  blockingErrors: string[]
} {
  const blockingErrors: string[] = [...(manifest?.blockingErrors ?? [])]
  if (files.length > IMPORT_LIMITS.MAX_ITEMS) {
    blockingErrors.push(`上传图片数量超过单批上限（最多 ${IMPORT_LIMITS.MAX_ITEMS} 张）`)
  }

  const fileMap = new Map<string, File>()
  for (const file of files) {
    const name = file.name.trim()
    if (!isValidPlainFilename(name)) {
      blockingErrors.push(`图片文件名不合法：${file.name}`)
      continue
    }
    if (fileMap.has(name)) {
      blockingErrors.push(`存在重复的图片文件名：${name}`)
      continue
    }
    fileMap.set(name, file)
  }

  const csvRows = manifest?.rows ?? []
  const csvMap = new Map<string, ManifestRow>()
  for (const row of csvRows) {
    csvMap.set(row.filename, row)
  }

  if (manifest && blockingErrors.length === 0 && csvRows.length === 0 && fileMap.size === 0) {
    blockingErrors.push('本批既没有 CSV 数据行也没有图片文件，至少需提供其中一项')
  }

  const allFilenames = Array.from(new Set([...csvMap.keys(), ...fileMap.keys()]))
  const entries: PreflightEntry[] = allFilenames.map((filename) => {
    const csvRow = csvMap.get(filename) ?? null
    const file = fileMap.get(filename) ?? null
    const dims = dimensionsMap?.[filename] ?? null

    if (!csvRow) {
      return {
        filename,
        csvRow: null,
        file,
        state: 'missing_metadata',
        reason: '清单中缺少该文件名，提交后将标记为 missing_metadata',
        dimensions: dims,
      }
    }

    if (!csvRow.declarant || !csvRow.plate_number || !hasTimezoneOffset(csvRow.captured_at)) {
      const reasons: string[] = []
      if (!csvRow.declarant) reasons.push('缺少申报人')
      if (!csvRow.plate_number) reasons.push('缺少车牌号')
      if (!csvRow.captured_at) reasons.push('缺少采集时间')
      else if (!hasTimezoneOffset(csvRow.captured_at)) reasons.push('采集时间缺少时区（如 +08:00）')
      return {
        filename,
        csvRow,
        file,
        state: 'invalid_metadata',
        reason: `${reasons.join('、')}，提交后将标记为 invalid_metadata`,
        dimensions: dims,
      }
    }

    if (!file) {
      return {
        filename,
        csvRow,
        file: null,
        state: 'missing_image',
        reason: '未找到同名图片（区分大小写），提交后将标记为 missing_image',
        dimensions: null,
      }
    }

    if (file.size > IMPORT_LIMITS.MAX_IMAGE_BYTES) {
      return {
        filename,
        csvRow,
        file,
        state: 'image_too_large',
        reason: `单张图片超过 ${MAX_IMAGE_MIB} MiB 上限，提交后将标记为 image_too_large`,
        dimensions: dims,
      }
    }

    if (dims && dims.width * dims.height > IMPORT_LIMITS.MAX_PIXELS) {
      return {
        filename,
        csvRow,
        file,
        state: 'image_too_large',
        reason: `图片分辨率 ${dims.width}×${dims.height} 超过 ${MAX_IMAGE_MEGAPIXELS * 100} 万像素上限`,
        dimensions: dims,
      }
    }

    if (!isSupportedImageExtension(file.name)) {
      return {
        filename,
        csvRow,
        file,
        state: 'invalid_format',
        reason: '扩展名非 JPEG/PNG/WebP/BMP，后端可能判定为 invalid_image',
        dimensions: dims,
      }
    }

    return {
      filename,
      csvRow,
      file,
      state: 'ready',
      reason: '元数据与影像校验就绪',
      dimensions: dims,
    }
  })

  return { entries, blockingErrors }
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export function buildManifestCsv(
  rows: Array<{
    filename: string
    declarant: string
    plate_number: string
    captured_at: string
  }>,
  withBom = true,
): string {
  const header = REQUIRED_MANIFEST_COLUMNS.join(',')
  const body = rows.map((row) =>
    [
      escapeCsvCell(row.filename.trim()),
      escapeCsvCell(row.declarant.trim()),
      escapeCsvCell(row.plate_number.trim().toUpperCase()),
      escapeCsvCell(row.captured_at.trim()),
    ].join(','),
  )
  return `${withBom ? '\uFEFF' : ''}${[header, ...body].join('\r\n')}\r\n`
}

export function buildTemplateCsv(offset = '+08:00'): string {
  const today = new Date()
  const y = today.getFullYear()
  const m = String(today.getMonth() + 1).padStart(2, '0')
  const d = String(today.getDate()).padStart(2, '0')
  return buildManifestCsv([
    {
      filename: 'ore-01.jpg',
      declarant: '示例申报人',
      plate_number: '京A12345',
      captured_at: `${y}-${m}-${d}T09:30:00${offset}`,
    },
    {
      filename: 'ore-02.png',
      declarant: '示例申报人',
      plate_number: '晋B67890',
      captured_at: `${y}-${m}-${d}T10:15:00${offset}`,
    },
  ])
}

export function buildRecordsExportCsv(records: OreRecord[]): string {
  const headers = [
    '记录ID',
    '批次ID',
    '文件名',
    '申报人',
    '车牌号',
    '采集时间(本地)',
    '采集时间(UTC)',
    '状态',
    '识别矿种',
    '置信度',
    '模型版本',
    '异常代码',
    '异常说明',
  ]
  const lines = records.map((item) =>
    [
      item.id,
      item.import_id,
      item.filename,
      item.declarant ?? '',
      item.plate_number ?? '',
      formatLocalDateTime(item.captured_at),
      item.captured_at ?? '',
      STATUS_META[item.status].label,
      item.prediction?.mineral ?? '',
      item.prediction?.score != null ? `${(item.prediction.score * 100).toFixed(2)}%` : '',
      item.prediction?.model_version ?? '',
      item.error_code ?? '',
      item.error_code ? ERROR_CODE_META[item.error_code].label : '',
    ]
      .map(escapeCsvCell)
      .join(','),
  )
  return `\uFEFF${[headers.join(','), ...lines].join('\r\n')}\r\n`
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
