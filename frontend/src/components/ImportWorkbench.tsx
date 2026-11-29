import { useCallback, useRef, useState, type CSSProperties } from 'react'
import { FileSpreadsheet, Layers } from 'lucide-react'
import { IMPORT_LIMITS, type ImportResult, type OreRecord } from '../types/api'
import { ApiError, submitImportBatch } from '../lib/api'
import { formatBytes } from '../lib/format'
import { GuidedUploadPanel } from './GuidedUploadPanel'
import { ManifestUploadPanel } from './ManifestUploadPanel'
import { BatchResultCard } from './BatchResultCard'

type ImportMode = 'guided' | 'manifest'

interface ImportWorkbenchProps {
  onImportSuccess: (batch: ImportResult) => void
  onImportError: (code: string, message: string) => void
  onOpenRecord: (record: OreRecord, list: OreRecord[]) => void
  onFilterByPlate: (plate: string) => void
  onGoToArchive: () => void
  onNotify: (tone: 'success' | 'error' | 'info', title: string, description?: string) => void
}

export function ImportWorkbench({
  onImportSuccess,
  onImportError,
  onOpenRecord,
  onFilterByPlate,
  onGoToArchive,
  onNotify,
}: ImportWorkbenchProps) {
  const [mode, setMode] = useState<ImportMode>('guided')
  const [submitting, setSubmitting] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [latestBatch, setLatestBatch] = useState<ImportResult | null>(null)
  const [clearFilesNonce, setClearFilesNonce] = useState(0)
  const [telemetry, setTelemetry] = useState({ items: 0, bytes: 0 })
  const reportAnchorRef = useRef<HTMLDivElement>(null)

  const handleTelemetryChange = useCallback((info: { items: number; bytes: number }) => {
    setTelemetry(info)
  }, [])

  const handleSubmit = async (manifest: File | Blob, files: File[]) => {
    setSubmitting(true)
    setUploadProgress(0)
    setSubmitError(null)
    try {
      const result = await submitImportBatch(manifest, files, (pct) => setUploadProgress(pct))
      setLatestBatch(result)
      setClearFilesNonce((n) => n + 1)
      onImportSuccess(result)

      const recognized = result.items.filter((i) => i.status === 'recognized').length
      const pending = result.items.filter((i) => i.status === 'pending_model').length
      const failed = result.items.filter((i) => i.status === 'failed').length
      onNotify(
        'success',
        `批次入库完成（共 ${result.items.length} 条）`,
        `NOMINAL ${recognized} · CAUTION ${pending} · INTERRUPT ${failed}`,
      )
      window.requestAnimationFrame(() => {
        reportAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0
      const message =
        error instanceof ApiError
          ? error.detail
          : error instanceof Error
            ? error.message
            : '提交批次失败，请稍后重试'
      setSubmitError(message)
      onImportError(status ? `HTTP_${status}` : 'NET_ERR', message)
      onNotify('error', '批次提交中断', message)
    } finally {
      setSubmitting(false)
      setTimeout(() => setUploadProgress(null), 400)
    }
  }

  const handleStartNewBatch = () => {
    setLatestBatch(null)
    setSubmitError(null)
    setClearFilesNonce((n) => n + 1)
  }

  const itemRatio = Math.min(1, telemetry.items / IMPORT_LIMITS.MAX_ITEMS)
  const itemState =
    telemetry.items > IMPORT_LIMITS.MAX_ITEMS
      ? 'interrupt'
      : telemetry.items >= 16
        ? 'caution'
        : 'nominal'

  const byteRatio = Math.min(1, telemetry.bytes / IMPORT_LIMITS.MAX_IMPORT_BYTES)
  const byteState =
    telemetry.bytes > IMPORT_LIMITS.MAX_IMPORT_BYTES
      ? 'interrupt'
      : byteRatio >= 0.8
        ? 'caution'
        : 'nominal'

  return (
    <div className="space-y-6">
      {/* CHY-01 · SEC.A: Command Header & Real-Time Capacity Gauges */}
      <section className="isx-panel">
        <div className="isx-zone-head">
          <span className="isx-zone-id">CHY-01 · SEC.A</span>
          <h2 className="isx-zone-title">
            矿样投料控台 <span>INGEST TERMINAL</span>
          </h2>
          <span className="isx-zone-count">EXIF-NORM / RGB-JPEG / 2048PX MAX</span>
        </div>

        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <h1 className="text-2xl font-bold tracking-[-0.01em] text-isx-text sm:text-[32px] sm:leading-[1.15]">
              批量矿样导入与车次识别台
            </h1>
            <p className="mt-2 text-[13px] leading-[1.45] text-isx-text2">
              支持可视化建单或标准 <code className="isx-num text-isx-text">manifest.csv</code>{' '}
              配对入库。图像经 EXIF 方向纠正、RGB 编码与最长边 2048px 标准化后写入 SQLite 档案。
            </p>
          </div>

          {/* Mode Toggle: Single Signal Channel Fill */}
          <div className="flex flex-wrap items-center gap-1 sm:shrink-0">
            <button
              type="button"
              aria-pressed={mode === 'guided'}
              onClick={() => setMode('guided')}
              className="isx-btn flex-1 sm:flex-initial"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>可视化建单 GUIDED</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === 'manifest'}
              onClick={() => setMode('manifest')}
              className="isx-btn flex-1 sm:flex-initial"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>CSV 清单配对 MANIFEST</span>
            </button>
          </div>
        </div>

        {/* Real-Data Telemetry Readouts (LABEL -> DATA+UNIT -> REAL GAUGE -> META) */}
        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-isx-line-weak pt-4 sm:grid-cols-3">
          <div
            className="isx-gauge"
            data-state={itemState}
            style={{ '--v': itemRatio } as CSSProperties}
          >
            <span className="isx-label">BATCH CAPACITY / 批次队列</span>
            <div className="isx-readout-value">
              <span className="isx-num">{String(telemetry.items).padStart(2, '0')}</span>
              <span className="isx-unit">/ 20 ITEMS</span>
            </div>
            <div className="isx-gauge-track">
              <div className="isx-gauge-fill" />
            </div>
            <span className="isx-readout-meta">HARD CAP 20 IMAGES · 20 CSV ROWS</span>
          </div>

          <div
            className="isx-gauge"
            data-state={byteState}
            style={{ '--v': byteRatio } as CSSProperties}
          >
            <span className="isx-label">PAYLOAD / 请求载荷</span>
            <div className="isx-readout-value">
              <span className="isx-num">
                {(telemetry.bytes / (1024 * 1024)).toFixed(2)}
              </span>
              <span className="isx-unit">/ 201 MIB</span>
            </div>
            <div className="isx-gauge-track">
              <div className="isx-gauge-fill" />
            </div>
            <span className="isx-readout-meta">
              CURRENT {formatBytes(telemetry.bytes)} · HTTP 413 LIMIT
            </span>
          </div>

          <div className="isx-gauge" data-state="nominal" style={{ '--v': 1 } as CSSProperties}>
            <span className="isx-label">SINGLE SPECIMEN / 单图规格</span>
            <div className="isx-readout-value">
              <span className="isx-num">16.0</span>
              <span className="isx-unit">MP · 10 MIB</span>
            </div>
            <div className="isx-gauge-track">
              <div className="isx-gauge-fill" />
            </div>
            <span className="isx-readout-meta">STATIC JPG / PNG / WEBP / BMP · UTC STORED</span>
          </div>
        </div>
      </section>

      {/* Submission Interrupt Alert */}
      {submitError && (
        <div className="isx-alert" data-state="interrupt" role="alert">
          <span className="isx-dot" data-state="interrupt" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <span className="font-mono text-xs font-bold tracking-[0.1em] text-isx-interrupt uppercase">
              INTERRUPT · COMMIT REJECTED
            </span>
            <p className="mt-0.5 text-xs text-isx-text">{submitError}</p>
          </div>
          <button
            type="button"
            onClick={() => setSubmitError(null)}
            className="isx-btn isx-btn--sm"
          >
            确认 ACK
          </button>
        </div>
      )}

      {/* Latest Batch Audit Report */}
      {latestBatch && (
        <div ref={reportAnchorRef} className="scroll-mt-24">
          <BatchResultCard
            batch={latestBatch}
            zoneId="CHY-01 · REPORT"
            title="本次导入识别报告"
            subtitleEn="INGEST RECEIPT"
            onOpenRecord={onOpenRecord}
            onFilterByPlate={onFilterByPlate}
            onGoToArchive={onGoToArchive}
            onStartNewBatch={handleStartNewBatch}
            onCopySuccess={(label) => onNotify('success', `已复制${label}`)}
          />
        </div>
      )}

      {/* Active Ingest Panel */}
      <div>
        {mode === 'guided' ? (
          <GuidedUploadPanel
            submitting={submitting}
            uploadProgress={uploadProgress}
            clearFilesNonce={clearFilesNonce}
            onSubmit={handleSubmit}
            onTelemetryChange={handleTelemetryChange}
            onNotify={onNotify}
          />
        ) : (
          <ManifestUploadPanel
            submitting={submitting}
            uploadProgress={uploadProgress}
            clearFilesNonce={clearFilesNonce}
            onSubmit={handleSubmit}
            onTelemetryChange={handleTelemetryChange}
            onNotify={onNotify}
          />
        )}
      </div>
    </div>
  )
}
