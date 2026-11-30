import { MAX_IMAGE_MIB, MAX_IMAGE_MEGAPIXELS, type RecordError, type RecordStatus } from '../types/api'

export const STATUS_META: Record<
  RecordStatus,
  {
    label: string
    shortLabel: string
    description: string
    tone: 'jade' | 'ochre' | 'cinnabar'
  }
> = {
  recognized: {
    label: '已识别',
    shortLabel: '已识别',
    description: '模型推理完成并输出矿种预测结果',
    tone: 'jade',
  },
  pending_model: {
    label: '待模型识别',
    shortLabel: '待识别',
    description: '影像已校正标准化并归档，等待模型接入推理',
    tone: 'ochre',
  },
  failed: {
    label: '导入异常',
    shortLabel: '异常',
    description: '该条目存在缺图、缺元数据或图片校验失败',
    tone: 'cinnabar',
  },
}

export const ERROR_CODE_META: Record<
  RecordError,
  {
    label: string
    detail: string
    suggestion: string
  }
> = {
  missing_image: {
    label: '缺少匹配图片',
    detail: '清单中存在该文件名，但本次未上传对应的图片文件（文件名区分大小写）。',
    suggestion: '请核对图片文件名是否与 CSV 中完全一致，并重新补充上传。',
  },
  missing_metadata: {
    label: '缺少清单元数据',
    detail: '图片已上传，但在 manifest.csv 清单中未找到同名记录。',
    suggestion: '请在清单中补充该图片对应的申报人、车牌号和采集时间。',
  },
  invalid_metadata: {
    label: '元数据字段不合法',
    detail: '申报人、车牌号为空，或采集时间格式错误 / 缺少时区信息。',
    suggestion: '采集时间需为带时区的 ISO 8601 格式，例如 2026-11-29T10:00:00+08:00。',
  },
  invalid_image: {
    label: '图片格式无效或已损坏',
    detail: '文件不是受支持的静态 JPEG/PNG/WebP/BMP 图像，或为动态图/已损坏。',
    suggestion: '请确认文件可正常预览并转为静态 JPEG 或 PNG 后重试。',
  },
  image_too_large: {
    label: '图片体积或像素超限',
    detail: `单张图片超过 ${MAX_IMAGE_MIB} MiB 或总像素数超过 ${MAX_IMAGE_MEGAPIXELS * 100} 万像素上限。`,
    suggestion: `请将图片缩至 ${MAX_IMAGE_MIB} MiB 和 ${MAX_IMAGE_MEGAPIXELS * 100} 万像素以内后重新上传。`,
  },
  inference_failed: {
    label: '模型推理失败',
    detail: '后端推理引擎在处理该张标准化影像时抛出异常。',
    suggestion: '请检查后端模型日志或稍后重试该样本。',
  },
}

/** Return local timezone offset string like "+08:00" or "-05:00" */
export function getLocalTimezoneOffset(date: Date = new Date()): string {
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  const abs = Math.abs(offsetMinutes)
  const hours = String(Math.floor(abs / 60)).padStart(2, '0')
  const minutes = String(abs % 60).padStart(2, '0')
  return `${sign}${hours}:${minutes}`
}

/** Format a Date as a datetime-local input value "YYYY-MM-DDTHH:mm:ss" */
export function toDatetimeLocalValue(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}`
}

/**
 * Convert a datetime-local string ("2026-11-29T10:00" or "2026-11-29T10:00:00")
 * into a timezone-aware ISO 8601 string accepted by FastAPI / backend utc_iso.
 */
export function datetimeLocalToIsoWithOffset(
  localValue: string,
  explicitOffset?: string,
): string | null {
  const trimmed = localValue.trim()
  if (!trimmed) return null
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}:00`
    : trimmed
  const parsed = new Date(normalized)
  if (Number.isNaN(parsed.getTime())) return null
  const offset = explicitOffset || getLocalTimezoneOffset(parsed)
  return `${normalized}${offset}`
}

/** Check if an ISO datetime string includes a timezone offset (Z or ±HH:MM) */
export function hasTimezoneOffset(iso: string): boolean {
  const trimmed = iso.trim()
  if (!trimmed) return false
  if (!/(?:[zZ]|[+-]\d{2}:\d{2}|[+-]\d{4})$/.test(trimmed)) {
    return false
  }
  const timestamp = Date.parse(trimmed)
  return !Number.isNaN(timestamp)
}

/** Display an ISO timestamp cleanly in local time ("2026-11-29 10:00:00") */
export function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`
}

export function formatUtcDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toISOString().replace('.000Z', 'Z')
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
}

export function formatConfidence(score: number | null | undefined): string {
  if (score === null || score === undefined) return '—'
  return `${(score * 100).toFixed(1)}%`
}

export function shortUuid(uuid: string): string {
  return uuid.slice(0, 8).toUpperCase()
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim())
}

export const COMMON_PROVINCE_PREFIXES = [
  '京',
  '津',
  '冀',
  '晋',
  '蒙',
  '辽',
  '鲁',
  '豫',
  '湘',
  '川',
  '云',
  '陕',
  '甘',
  '新',
  '粤',
  '苏',
  '浙',
] as const
