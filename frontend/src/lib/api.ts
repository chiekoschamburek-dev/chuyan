import type {
  ArchiveStats,
  HealthResponse,
  ImportResult,
  RecordPage,
  RecordQueryParams,
} from '../types/api'

const STORAGE_KEY_API_BASE = 'chuyan_api_base_url'

export class ApiError extends Error {
  status: number
  detail: string

  constructor(status: number, detail: string) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

export function getDefaultApiBaseUrl(): string {
  const envBase = import.meta.env.VITE_API_BASE_URL as string | undefined
  if (envBase !== undefined && envBase.trim() !== '') {
    return envBase.trim().replace(/\/+$/, '')
  }
  return import.meta.env.DEV ? '/api' : ''
}

export function getApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_API_BASE)
    if (saved !== null) {
      return saved.trim().replace(/\/+$/, '')
    }
  } catch {
    // ignore storage failures
  }
  return getDefaultApiBaseUrl()
}

export function setApiBaseUrl(value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(STORAGE_KEY_API_BASE)
    } else {
      localStorage.setItem(STORAGE_KEY_API_BASE, value.trim().replace(/\/+$/, ''))
    }
  } catch {
    // ignore storage failures
  }
}

function buildUrl(path: string, params?: Record<string, string | number | undefined>): string {
  const base = getApiBaseUrl()
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const combined = `${base}${cleanPath}`
  if (!params) return combined

  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value))
    }
  }
  const qs = search.toString()
  return qs ? `${combined}?${qs}` : combined
}

export function resolveImageUrl(imageUrl: string | null): string | null {
  if (!imageUrl) return null
  if (/^https?:\/\//i.test(imageUrl)) return imageUrl
  return buildUrl(imageUrl)
}

function extractErrorDetail(status: number, rawText: string): string {
  if (status === 413) {
    return '上传总大小超过 201 MiB 限制（HTTP 413），请缩减单批图片数量或体积。'
  }
  try {
    const parsed = JSON.parse(rawText) as { detail?: unknown }
    if (typeof parsed.detail === 'string') {
      return parsed.detail
    }
    if (Array.isArray(parsed.detail)) {
      return parsed.detail
        .map((entry: { msg?: string; loc?: Array<string | number> }) =>
          entry.loc ? `${entry.loc.join('.')}: ${entry.msg}` : entry.msg || '参数校验失败',
        )
        .join('；')
    }
  } catch {
    // non-json error response
  }
  if (status === 404) return '未找到请求的资源（HTTP 404）'
  if (status === 422) return rawText || '请求参数或 CSV 格式校验未通过（HTTP 422）'
  if (status >= 500) return `后端服务内部错误（HTTP ${status}）`
  return rawText || `请求失败（HTTP ${status}）`
}

async function requestJson<T>(
  path: string,
  params?: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(buildUrl(path, params), {
      method: 'GET',
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiError(0, '无法连接后端服务，请确认 uvicorn 已启动或检查接口地址与 CORS 配置')
  }

  if (!response.ok) {
    const text = await response.text()
    throw new ApiError(response.status, extractErrorDetail(response.status, text))
  }

  return (await response.json()) as T
}

export function checkHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/health', undefined, signal)
}

export function getImportBatch(importId: string, signal?: AbortSignal): Promise<ImportResult> {
  return requestJson<ImportResult>(`/imports/${encodeURIComponent(importId.trim())}`, undefined, signal)
}

export function listRecords(query: RecordQueryParams = {}, signal?: AbortSignal): Promise<RecordPage> {
  return requestJson<RecordPage>(
    '/records',
    {
      plate_number: query.plate_number?.trim() || undefined,
      captured_from: query.captured_from || undefined,
      captured_to: query.captured_to || undefined,
      status: query.status || undefined,
      limit: query.limit,
      offset: query.offset,
    },
    signal,
  )
}

export async function getArchiveStats(signal?: AbortSignal): Promise<ArchiveStats> {
  const [all, recognized, pending, failed] = await Promise.all([
    listRecords({ limit: 1, offset: 0 }, signal),
    listRecords({ status: 'recognized', limit: 1, offset: 0 }, signal),
    listRecords({ status: 'pending_model', limit: 1, offset: 0 }, signal),
    listRecords({ status: 'failed', limit: 1, offset: 0 }, signal),
  ])
  return {
    total: all.total,
    recognized: recognized.total,
    pending_model: pending.total,
    failed: failed.total,
  }
}

/**
 * Upload manifest CSV + optional images to POST /imports with real upload progress tracking.
 * Uses XMLHttpRequest without custom headers so simple CORS stays compatible with backend CORSMiddleware.
 */
export function submitImportBatch(
  manifestFile: File | Blob,
  imageFiles: File[],
  onProgress?: (percent: number) => void,
): Promise<ImportResult> {
  return new Promise((resolve, reject) => {
    const formData = new FormData()
    const manifestName = manifestFile instanceof File ? manifestFile.name : 'manifest.csv'
    formData.append('manifest', manifestFile, manifestName)
    for (const image of imageFiles) {
      formData.append('files', image, image.name)
    }

    const xhr = new XMLHttpRequest()
    xhr.open('POST', buildUrl('/imports'))

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
      }
    })

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100)
        try {
          resolve(JSON.parse(xhr.responseText) as ImportResult)
        } catch {
          reject(new ApiError(xhr.status, '后端返回的批次数据格式无法解析'))
        }
      } else {
        reject(new ApiError(xhr.status, extractErrorDetail(xhr.status, xhr.responseText)))
      }
    })

    xhr.addEventListener('error', () => {
      reject(new ApiError(0, '上传失败：无法连接后端服务，或跨域（CHUYAN_CORS_ORIGINS）未放行'))
    })

    xhr.addEventListener('abort', () => {
      reject(new ApiError(0, '上传已取消'))
    })

    xhr.send(formData)
  })
}
