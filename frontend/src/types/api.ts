export type RecordStatus = 'pending_model' | 'recognized' | 'failed'

export type RecordError =
  | 'missing_image'
  | 'missing_metadata'
  | 'invalid_metadata'
  | 'invalid_image'
  | 'image_too_large'
  | 'inference_failed'

export interface Prediction {
  mineral: string
  score: number | null
  model_version: string
}

export interface OreRecord {
  id: string
  import_id: string
  filename: string
  declarant: string | null
  plate_number: string | null
  captured_at: string | null
  status: RecordStatus
  error_code: RecordError | null
  prediction: Prediction | null
  image_url: string | null
}

export interface ImportResult {
  id: string
  created_at: string
  items: OreRecord[]
}

export interface RecordPage {
  items: OreRecord[]
  total: number
  limit: number
  offset: number
}

export interface HealthResponse {
  status: string
}

export interface RecordQueryParams {
  plate_number?: string
  captured_from?: string
  captured_to?: string
  status?: RecordStatus
  limit?: number
  offset?: number
}

export interface ArchiveStats {
  total: number
  recognized: number
  pending_model: number
  failed: number
}

/** Backend enforced constraints from backend/imports.py */
export const MAX_IMAGE_MIB = 32
export const MAX_IMAGE_MEGAPIXELS = 48

export const IMPORT_LIMITS = {
  MAX_ITEMS: 20,
  MAX_CSV_BYTES: 128 * 1024,
  MAX_IMAGE_BYTES: MAX_IMAGE_MIB * 1024 * 1024,
  MAX_IMPORT_BYTES: 201 * 1024 * 1024,
  MAX_PIXELS: MAX_IMAGE_MEGAPIXELS * 1_000_000,
  ALLOWED_EXTENSIONS: ['.jpg', '.jpeg', '.png', '.webp', '.bmp'] as const,
  ALLOWED_MIME_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'image/bmp'] as const,
} as const
