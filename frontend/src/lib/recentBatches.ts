import type { ImportResult } from '../types/api'

const STORAGE_KEY = 'chuyan_recent_batches_v1'
const MAX_RECENT = 20

export interface RecentBatchSummary {
  id: string
  created_at: string
  total: number
  recognized: number
  pending_model: number
  failed: number
}

export function loadRecentBatches(): RecentBatchSummary[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is RecentBatchSummary =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as RecentBatchSummary).id === 'string',
    )
  } catch {
    return []
  }
}

export function saveRecentBatch(batch: ImportResult): RecentBatchSummary[] {
  const summary: RecentBatchSummary = {
    id: batch.id,
    created_at: batch.created_at,
    total: batch.items.length,
    recognized: batch.items.filter((i) => i.status === 'recognized').length,
    pending_model: batch.items.filter((i) => i.status === 'pending_model').length,
    failed: batch.items.filter((i) => i.status === 'failed').length,
  }
  const existing = loadRecentBatches().filter((b) => b.id !== batch.id)
  const next = [summary, ...existing].slice(0, MAX_RECENT)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
  return next
}

export function removeRecentBatch(id: string): RecentBatchSummary[] {
  const next = loadRecentBatches().filter((b) => b.id !== id)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
  return next
}
