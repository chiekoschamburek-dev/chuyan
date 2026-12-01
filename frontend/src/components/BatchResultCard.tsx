import { useMemo, useState } from 'react'
import { ArrowRight, Copy, Download, FileImage, Maximize2, Plus } from 'lucide-react'
import type { ImportResult, OreRecord, RecordStatus } from '../types/api'
import { resolveImageUrl } from '../lib/api'
import { buildRecordsExportCsv, triggerCsvDownload } from '../lib/csv'
import { ERROR_CODE_META, formatLocalDateTime, shortUuid } from '../lib/format'
import { ErrorCodeTag, MineralPredictionChip, PlateBadge, StatusBadge } from './StatusBadge'

interface BatchResultCardProps {
  batch: ImportResult
  zoneId?: string
  title?: string
  subtitleEn?: string
  onOpenRecord: (record: OreRecord, list: OreRecord[]) => void
  onFilterByPlate?: (plate: string) => void
  onGoToArchive?: () => void
  onStartNewBatch?: () => void
  onCopySuccess?: (label: string) => void
}

export function BatchResultCard({
  batch,
  zoneId = 'CHY-01 · REPORT',
  title = '批次识别报告',
  subtitleEn = 'BATCH AUDIT REPORT',
  onOpenRecord,
  onFilterByPlate,
  onGoToArchive,
  onStartNewBatch,
  onCopySuccess,
}: BatchResultCardProps) {
  const [statusFilter, setStatusFilter] = useState<RecordStatus | 'all'>('all')

  const counts = useMemo(() => {
    let recognized = 0
    let pending = 0
    let failed = 0
    for (const item of batch.items) {
      if (item.status === 'recognized') recognized += 1
      else if (item.status === 'pending_model') pending += 1
      else failed += 1
    }
    return { total: batch.items.length, recognized, pending, failed }
  }, [batch])

  const filteredItems = useMemo(() => {
    if (statusFilter === 'all') return batch.items
    return batch.items.filter((item) => item.status === statusFilter)
  }, [batch.items, statusFilter])

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(batch.id)
      onCopySuccess?.('批次 UUID')
    } catch {
      // ignore clipboard failures
    }
  }

  const handleExportCsv = () => {
    const csv = buildRecordsExportCsv(batch.items)
    triggerCsvDownload(`chuyan-batch-${shortUuid(batch.id).toLowerCase()}.csv`, csv)
  }

  const pct = (n: number) => (counts.total > 0 ? `${(n / counts.total) * 100}%` : '0%')

  return (
    <section className="isx-enter isx-panel isx-panel--flush">
      <div className="isx-flush-clip bg-isx-panel">
        {/* Header */}
        <div className="border-b border-isx-line p-4 sm:p-6">
        <div className="isx-zone-head">
          <span className="isx-zone-id">{zoneId}</span>
          <h2 className="isx-zone-title">
            {title} <span>{subtitleEn}</span>
          </h2>
          <span className="isx-zone-count">
            {String(counts.total).padStart(2, '0')} ITEMS · {formatLocalDateTime(batch.created_at)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <span className="isx-micro shrink-0">BATCH UUID</span>
            <button
              type="button"
              onClick={handleCopyId}
              className="isx-btn isx-btn--sm max-w-full min-w-0"
              title={`点击复制完整批次 ID：${batch.id}`}
            >
              <span className="isx-num min-w-0 truncate text-[11px]">{batch.id}</span>
              <Copy className="h-3 w-3 shrink-0" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleExportCsv} className="isx-btn isx-btn--sm">
              <Download className="h-3.5 w-3.5" />
              <span>导出报告 CSV</span>
            </button>
            {onGoToArchive && (
              <button type="button" onClick={onGoToArchive} className="isx-btn isx-btn--sm">
                <span>档案库查看</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {onStartNewBatch && (
              <button
                type="button"
                onClick={onStartNewBatch}
                className="isx-btn isx-btn--primary isx-btn--sm"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>导入下一批</span>
              </button>
            )}
          </div>
        </div>

        {/* Real-data proportional distribution bar (0ms color, 140ms width) */}
        {counts.total > 0 && (
          <div className="mt-4 space-y-3">
            <div className="flex h-1 w-full gap-0.5 bg-isx-line-weak">
              {counts.recognized > 0 && (
                <div
                  className="h-full bg-isx-nominal transition-[width] duration-[140ms]"
                  style={{ width: pct(counts.recognized) }}
                  title={`已识别 ${counts.recognized} 条`}
                />
              )}
              {counts.pending > 0 && (
                <div
                  className="h-full bg-isx-caution transition-[width] duration-[140ms]"
                  style={{ width: pct(counts.pending) }}
                  title={`待模型识别 ${counts.pending} 条`}
                />
              )}
              {counts.failed > 0 && (
                <div
                  className="h-full bg-isx-interrupt transition-[width] duration-[140ms]"
                  style={{ width: pct(counts.failed) }}
                  title={`导入异常 ${counts.failed} 条`}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: '全部 ALL', count: counts.total, state: null },
                  { id: 'recognized', label: '已识别 NOMINAL', count: counts.recognized, state: 'nominal' },
                  { id: 'pending_model', label: '待模型 CAUTION', count: counts.pending, state: 'caution' },
                  { id: 'failed', label: '异常 INTERRUPT', count: counts.failed, state: 'interrupt' },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(tab.id)}
                    className="isx-btn isx-btn--sm"
                  >
                    {tab.state && !active && (
                      <span className="isx-dot" data-state={tab.state} aria-hidden="true" />
                    )}
                    <span>{tab.label}</span>
                    <span className="isx-num">[{String(tab.count).padStart(2, '0')}]</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Pending Model Operational Notice */}
      {counts.pending > 0 && counts.recognized === 0 && (
        <div className="border-b border-isx-line-weak px-4 py-3 sm:px-6">
          <div className="isx-alert" data-state="caution">
            <span className="isx-dot" data-state="caution" aria-hidden="true" />
            <span className="text-xs text-isx-text">
              CAUTION · <strong className="isx-num">{counts.pending}</strong> /{' '}
              <strong className="isx-num">{counts.total}</strong> 样本待模型推理 —
              影像已完成 EXIF 校正、RGB 转换与 2048px 标准化归档，点击任意矿样可开启光学检定视窗。
            </span>
          </div>
        </div>
      )}

      {/* Specimen Cards Grid */}
      <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 sm:p-6">
        {filteredItems.map((item, idx) => {
          const imgSrc = resolveImageUrl(item.image_url)
          return (
            <article
              key={item.id}
              onClick={() => onOpenRecord(item, filteredItems)}
              className="isx-card isx-card--flush isx-card--interactive group flex cursor-pointer flex-col"
            >
              <div className="isx-flush-clip flex flex-1 flex-col">
                <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-isx-line-weak bg-[#07090A]">
                  {imgSrc ? (
                    <>
                      <img
                        src={imgSrc}
                        alt={item.filename}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                      />
                      <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 border border-[#66737B] bg-[#0A0C0E] px-2 py-0.5 font-mono text-[10px] tracking-[0.12em] text-[#F2F4F3] uppercase opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        <Maximize2 className="h-3 w-3" />
                        INSPECT
                      </span>
                    </>
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center px-4 text-center">
                      <FileImage className="h-6 w-6 text-isx-text3" />
                      <span className="mt-2 font-mono text-[11px] font-bold text-isx-text2">
                        {item.error_code ? ERROR_CODE_META[item.error_code].label : 'NO IMAGE'}
                      </span>
                    </div>
                  )}

                  <div className="absolute top-2 left-2 flex items-center gap-1">
                    <span className="isx-num border border-[#262C31] bg-[#0A0C0E] px-1.5 py-0.5 text-[10px] text-[#8B979F]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <StatusBadge status={item.status} compact />
                  </div>
                </div>

                <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className="min-w-0 truncate font-mono text-xs font-bold text-isx-text"
                        title={item.filename}
                      >
                        {item.filename}
                      </p>
                      <PlateBadge
                        plate={item.plate_number}
                        size="xs"
                        onClick={
                          item.plate_number && onFilterByPlate
                            ? () => onFilterByPlate(item.plate_number!)
                            : undefined
                        }
                      />
                    </div>

                    <div className="mt-3">
                      {item.prediction ? (
                        <MineralPredictionChip prediction={item.prediction} compact />
                      ) : item.status === 'pending_model' ? (
                        <div className="border-l-[3px] border-isx-caution bg-isx-page px-2.5 py-1.5 text-[11px] text-isx-text2">
                          已标准化归档 · 等待模型推理
                        </div>
                      ) : item.error_code ? (
                        <ErrorCodeTag errorCode={item.error_code} />
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-isx-line-weak pt-2 text-[11px] text-isx-text2">
                    <span className="min-w-0 truncate" title={item.declarant ?? undefined}>
                      {item.declarant ?? '—'}
                    </span>
                    <span className="isx-num shrink-0 text-[11px] text-isx-text3">
                      {formatLocalDateTime(item.captured_at)}
                    </span>
                  </div>
                </div>
              </div>
            </article>
          )
        })}
      </div>

      {filteredItems.length === 0 && (
        <div className="px-6 py-12 text-center font-mono text-xs tracking-[0.12em] text-isx-text3 uppercase">
          NO MATCHING ITEMS IN FILTER // 当前筛选条件下无匹配条目
        </div>
      )}
      </div>
    </section>
  )
}
