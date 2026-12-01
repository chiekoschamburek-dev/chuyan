import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileImage,
  Grid2x2,
  RotateCcw,
  ScanLine,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { OreRecord } from '../types/api'
import { resolveImageUrl } from '../lib/api'
import {
  ERROR_CODE_META,
  formatLocalDateTime,
  formatUtcDateTime,
  shortUuid,
} from '../lib/format'
import { ErrorCodeTag, MineralPredictionChip, PlateBadge, StatusBadge } from './StatusBadge'

interface SpecimenModalProps {
  record: OreRecord | null
  records?: OreRecord[]
  onSelectRecord?: (record: OreRecord) => void
  onClose: () => void
  onInspectBatch?: (importId: string) => void
  onFilterByPlate?: (plate: string) => void
  onCopySuccess?: (label: string) => void
}

export function SpecimenModal({
  record,
  records = [],
  onSelectRecord,
  onClose,
  onInspectBatch,
  onFilterByPlate,
  onCopySuccess,
}: SpecimenModalProps) {
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const [showReticle, setShowReticle] = useState(false)
  const [scanNonce, setScanNonce] = useState(0)
  const [scanning, setScanning] = useState(false)
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null)
  const [imageError, setImageError] = useState(false)
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null)
  const dragOrigin = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
  const imgRef = useRef<HTMLImageElement>(null)

  const currentIndex = record ? records.findIndex((item) => item.id === record.id) : -1
  const hasPrev = currentIndex > 0 && Boolean(onSelectRecord)
  const hasNext = currentIndex >= 0 && currentIndex < records.length - 1 && Boolean(onSelectRecord)

  const triggerScanPass = () => {
    setScanNonce((n) => n + 1)
    setScanning(true)
  }

  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setImageError(false)
    setNaturalSize(null)
    setCursorCoords(null)
    if (record?.image_url) {
      triggerScanPass()
    } else {
      setScanning(false)
    }
  }, [record?.id, record?.image_url])

  useEffect(() => {
    if (!scanning) return
    const timer = window.setTimeout(() => setScanning(false), 500)
    return () => window.clearTimeout(timer)
  }, [scanning, scanNonce])

  useEffect(() => {
    if (!record) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      } else if (event.key === 'ArrowLeft' && hasPrev && onSelectRecord) {
        onSelectRecord(records[currentIndex - 1])
      } else if (event.key === 'ArrowRight' && hasNext && onSelectRecord) {
        onSelectRecord(records[currentIndex + 1])
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [record, hasPrev, hasNext, currentIndex, records, onClose, onSelectRecord])

  if (!record) return null

  const imgSrc = resolveImageUrl(record.image_url)
  const errorMeta = record.error_code ? ERROR_CODE_META[record.error_code] : null

  const adjustZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.min(4, Math.max(1, Number((prev + delta).toFixed(2))))
      if (next === 1) setPan({ x: 0, y: 0 })
      return next
    })
  }

  const resetView = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      onCopySuccess?.(label)
    } catch {
      // ignore clipboard failures
    }
  }

  const updateCursorTelemetry = (clientX: number, clientY: number) => {
    const imgEl = imgRef.current
    if (!imgEl || !naturalSize) {
      setCursorCoords(null)
      return
    }
    const rect = imgEl.getBoundingClientRect()
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      setCursorCoords(null)
      return
    }
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
    setCursorCoords({
      x: Math.round(nx * naturalSize.w),
      y: Math.round(ny * naturalSize.h),
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090A]/85 p-2 sm:p-4 lg:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`矿样检定：${record.filename}`}
      onClick={onClose}
    >
      <div
        className="isx-enter isx-panel isx-panel--flush relative h-[92dvh] max-h-[820px] w-full max-w-[1220px] lg:h-[min(88dvh,780px)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="isx-flush-clip flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-isx-panel lg:flex-row">
          {/* Left: Optical Assay Stage (Fixed dark optical deck #07090A for mineral fidelity) */}
          <div className="relative flex h-[40%] min-h-[210px] max-h-[340px] min-w-0 shrink-0 flex-col overflow-hidden bg-[#07090A] text-[#F2F4F3] select-none lg:h-auto lg:min-h-0 lg:max-h-none lg:flex-1 lg:shrink">
            <div className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-[#262C31] bg-[#0A0C0E] px-3 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="hidden shrink-0 whitespace-nowrap font-mono text-[10px] tracking-[0.16em] text-[#8B979F] uppercase xl:inline">
                  CHY-04 //
                </span>
                <span
                  className="min-w-0 truncate font-mono text-xs text-[#F2F4F3]"
                  title={record.filename}
                >
                  {record.filename}
                </span>
                {naturalSize && (
                  <span className="isx-num hidden shrink-0 border border-[#262C31] px-1.5 py-0.5 text-[10px] text-[#8B979F] sm:inline">
                    {naturalSize.w}×{naturalSize.h}
                  </span>
                )}
              </div>

              {imgSrc && !imageError && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => adjustZoom(-0.5)}
                    disabled={zoom <= 1}
                    className="inline-flex h-7 w-7 items-center justify-center border border-[#262C31] bg-[#111417] text-[#F2F4F3] hover:bg-[#1C2126] disabled:opacity-35"
                    title="缩小"
                    aria-label="缩小"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="isx-num min-w-11 border border-[#262C31] bg-[#0A0C0E] px-1.5 py-1 text-center text-[11px] text-[#F2F4F3]">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => adjustZoom(0.5)}
                    disabled={zoom >= 4}
                    className="inline-flex h-7 w-7 items-center justify-center border border-[#262C31] bg-[#111417] text-[#F2F4F3] hover:bg-[#1C2126] disabled:opacity-35"
                    title="放大"
                    aria-label="放大"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={triggerScanPass}
                    className="inline-flex h-7 items-center gap-1 border border-[#262C31] bg-[#111417] px-2 font-mono text-[10px] tracking-[0.12em] text-[#F2F4F3] uppercase hover:bg-[#1C2126]"
                    title="触发单次光学基准线扫描"
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">SCAN</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReticle((v) => !v)}
                    aria-pressed={showReticle}
                    className={`inline-flex h-7 items-center gap-1 border px-2 font-mono text-[10px] tracking-[0.12em] uppercase ${
                      showReticle
                        ? 'border-isx-signal bg-isx-signal font-bold text-isx-on-signal'
                        : 'border-[#262C31] bg-[#111417] text-[#F2F4F3] hover:bg-[#1C2126]'
                    }`}
                    title="切换光学标尺网格"
                  >
                    <Grid2x2 className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">GRID</span>
                  </button>
                  <button
                    type="button"
                    onClick={resetView}
                    className="inline-flex h-7 w-7 items-center justify-center border border-[#262C31] bg-[#111417] text-[#F2F4F3] hover:bg-[#1C2126]"
                    title="重置缩放"
                    aria-label="重置缩放"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <a
                    href={imgSrc}
                    download={record.filename.replace(/\.[^.]+$/, '') + '.jpg'}
                    className="inline-flex h-7 items-center gap-1 border border-[#66737B] bg-[#111417] px-2 font-mono text-[10px] tracking-[0.12em] text-[#F2F4F3] uppercase hover:bg-[#1C2126]"
                    title="下载后端标准化 JPEG 图像"
                  >
                    <Download className="h-3 w-3" />
                    <span className="hidden sm:inline">RAW</span>
                  </a>
                </div>
              )}
            </div>

            <div
              className={`relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-5 ${
                zoom > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-crosshair'
              }`}
              onMouseDown={(e) => {
                if (zoom <= 1) return
                setDragging(true)
                dragOrigin.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
              }}
              onMouseMove={(e) => {
                updateCursorTelemetry(e.clientX, e.clientY)
                if (!dragging) return
                setPan({
                  x: dragOrigin.current.panX + (e.clientX - dragOrigin.current.x),
                  y: dragOrigin.current.panY + (e.clientY - dragOrigin.current.y),
                })
              }}
              onMouseUp={() => setDragging(false)}
              onMouseLeave={() => {
                setDragging(false)
                setCursorCoords(null)
              }}
              onDoubleClick={() => (zoom > 1 ? resetView() : setZoom(2))}
            >
              {/* Functional Optical Stage Calibration Brackets */}
              <span className="pointer-events-none absolute top-3 left-3 h-3 w-3 border-t border-l border-[#66737B]" />
              <span className="pointer-events-none absolute top-3 right-3 h-3 w-3 border-t border-r border-[#66737B]" />
              <span className="pointer-events-none absolute bottom-3 left-3 h-3 w-3 border-b border-l border-[#66737B]" />
              <span className="pointer-events-none absolute right-3 bottom-3 h-3 w-3 border-r border-b border-[#66737B]" />

              {/* One-Shot Rhine-Lab Optical Scan Beam */}
              {scanning && <div key={scanNonce} className="isx-scan-beam" />}

              {imgSrc && !imageError ? (
                <>
                  <img
                    ref={imgRef}
                    src={imgSrc}
                    alt={record.filename}
                    draggable={false}
                    onLoad={(e) => {
                      const img = e.currentTarget
                      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight })
                    }}
                    onError={() => setImageError(true)}
                    style={{
                      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    }}
                    className="max-h-full max-w-full object-contain transition-transform duration-150 ease-out"
                  />
                  {showReticle && <div className="isx-reticle pointer-events-none absolute inset-0" />}
                </>
              ) : (
                <div className="flex max-w-xs flex-col items-center border border-[#262C31] bg-[#111417] p-6 text-center">
                  <FileImage className="h-6 w-6 text-[#8B979F]" />
                  <p className="mt-3 text-sm font-bold text-[#F2F4F3]">
                    {record.image_url ? '标准化图像读取失败' : '该记录无标准化矿样图像'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#8B979F]">
                    {errorMeta ? errorMeta.detail : '请确认后端服务正常运行且图片接口可访问。'}
                  </p>
                </div>
              )}

              {hasPrev && onSelectRecord && (
                <button
                  type="button"
                  onClick={() => onSelectRecord(records[currentIndex - 1])}
                  className="absolute top-1/2 left-3 flex h-9 w-9 -translate-y-1/2 items-center justify-center border border-[#66737B] bg-[#0A0C0E] text-[#F2F4F3] hover:border-isx-signal hover:bg-isx-signal hover:text-isx-on-signal"
                  title="上一条样本 (←)"
                  aria-label="上一条样本"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              )}
              {hasNext && onSelectRecord && (
                <button
                  type="button"
                  onClick={() => onSelectRecord(records[currentIndex + 1])}
                  className="absolute top-1/2 right-3 flex h-9 w-9 -translate-y-1/2 items-center justify-center border border-[#66737B] bg-[#0A0C0E] text-[#F2F4F3] hover:border-isx-signal hover:bg-isx-signal hover:text-isx-on-signal"
                  title="下一条样本 (→)"
                  aria-label="下一条样本"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[#262C31] bg-[#0A0C0E] px-3 py-2 font-mono text-[10px] tracking-[0.12em] text-[#8B979F] uppercase sm:px-4">
              <span className="isx-num min-w-0 truncate">
                {cursorCoords
                  ? `CURSOR X:${String(cursorCoords.x).padStart(4, '0')} PX · Y:${String(cursorCoords.y).padStart(4, '0')} PX`
                  : 'DBL-CLICK 2X · DRAG PAN · HOVER READ PX'}
              </span>
              {records.length > 1 && currentIndex >= 0 && (
                <span className="isx-num shrink-0 text-[#F2F4F3]">
                  {String(currentIndex + 1).padStart(2, '0')} / {String(records.length).padStart(2, '0')}
                </span>
              )}
            </div>
          </div>

          {/* Right: Structured Assay Telemetry Dossier */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-t border-isx-line bg-isx-panel lg:w-[360px] lg:flex-none lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[400px]">
            <div className="isx-hazard-bar flex shrink-0 items-center justify-between gap-2 border-b border-isx-line-weak py-1.5 pr-5 pl-4">
              <span className="min-w-0 truncate font-mono text-[10px] font-bold tracking-[0.16em] text-isx-text2 uppercase">
                CHY-04 // OPTICAL ASSAY DOSSIER
              </span>
              <span className="isx-num shrink-0 text-[10px] text-isx-text3">
                #{shortUuid(record.id)}
              </span>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-isx-line px-4 py-2.5">
              <StatusBadge status={record.status} compact />
              <button
                type="button"
                onClick={onClose}
                className="isx-btn isx-btn--sm shrink-0"
                aria-label="关闭矿样检定详情"
              >
                <X className="h-3.5 w-3.5" />
                <span>ESC</span>
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
              {/* Recognition Outcome */}
              <section>
                <div className="isx-zone-head">
                  <span className="isx-zone-id">SEC.A</span>
                  <h3 className="isx-zone-title">
                    识别结论 <span>ASSAY OUTPUT</span>
                  </h3>
                </div>

                {record.prediction ? (
                  <div className="border border-isx-line-weak bg-isx-page p-4">
                    <MineralPredictionChip prediction={record.prediction} />
                  </div>
                ) : record.status === 'pending_model' ? (
                  <div className="isx-alert flex-col items-start gap-2" data-state="caution">
                    <div className="flex items-center gap-2">
                      <span className="isx-dot" data-state="caution" />
                      <span className="font-mono text-[11px] font-bold tracking-[0.12em] text-isx-caution uppercase">
                        CAUTION · PENDING_MODEL
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-isx-text2">
                      影像已完成 EXIF 方向纠正、RGB 转换及 2048px 标准化入库。在{' '}
                      <code className="isx-num text-isx-text">backend/inference.py</code>{' '}
                      接入模型后即可输出矿种名称与置信度。
                    </p>
                  </div>
                ) : (
                  <div className="isx-alert flex-col items-start gap-2" data-state="interrupt">
                    {record.error_code && <ErrorCodeTag errorCode={record.error_code} />}
                    {errorMeta && (
                      <>
                        <p className="text-xs leading-relaxed text-isx-text2">{errorMeta.detail}</p>
                        <p className="w-full border-t border-isx-line-weak pt-2 text-[11px] text-isx-text">
                          <span className="isx-micro mr-1.5">ACTION</span>
                          {errorMeta.suggestion}
                        </p>
                      </>
                    )}
                  </div>
                )}
              </section>

              {/* Structured Metadata */}
              <section>
                <div className="isx-zone-head">
                  <span className="isx-zone-id">SEC.B</span>
                  <h3 className="isx-zone-title">
                    车次元数据 <span>METADATA</span>
                  </h3>
                </div>

                <dl className="divide-y divide-isx-line-weak border border-isx-line-weak bg-isx-page">
                  <div className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <dt className="isx-label shrink-0 whitespace-nowrap pt-0.5">FILE / 文件名</dt>
                    <dd
                      className="min-w-0 break-all text-right font-mono text-[11px] leading-snug text-isx-text"
                      title={record.filename}
                    >
                      {record.filename}
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <dt className="isx-label shrink-0 whitespace-nowrap pt-0.5">DECLARANT / 申报人</dt>
                    <dd className="min-w-0 break-words text-right text-sm font-bold text-isx-text">
                      {record.declarant ?? <span className="isx-micro">EMPTY</span>}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <dt className="isx-label shrink-0 whitespace-nowrap">PLATE / 车牌</dt>
                    <dd className="min-w-0 text-right">
                      <PlateBadge
                        plate={record.plate_number}
                        onClick={
                          record.plate_number && onFilterByPlate
                            ? () => {
                                onFilterByPlate(record.plate_number!)
                                onClose()
                              }
                            : undefined
                        }
                      />
                    </dd>
                  </div>

                  <div className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <dt className="isx-label shrink-0 whitespace-nowrap pt-0.5">CAPTURED / 采集</dt>
                    <dd className="min-w-0 text-right">
                      <div className="isx-num text-xs font-bold text-isx-text">
                        {formatLocalDateTime(record.captured_at)}
                      </div>
                      {record.captured_at && (
                        <div className="isx-readout-meta mt-0.5 break-all">
                          UTC {formatUtcDateTime(record.captured_at)}
                        </div>
                      )}
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <dt className="isx-label shrink-0 whitespace-nowrap">RECORD ID</dt>
                    <dd className="flex shrink-0 items-center gap-1.5">
                      <code className="isx-num text-xs text-isx-text2">{shortUuid(record.id)}</code>
                      <button
                        type="button"
                        onClick={() => handleCopy(record.id, '记录 UUID')}
                        className="isx-btn isx-btn--sm"
                        title="复制完整记录 UUID"
                        aria-label="复制完整记录 UUID"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <dt className="isx-label shrink-0 whitespace-nowrap">BATCH ID</dt>
                    <dd className="flex shrink-0 items-center gap-1.5">
                      {onInspectBatch ? (
                        <button
                          type="button"
                          onClick={() => {
                            onInspectBatch(record.import_id)
                            onClose()
                          }}
                          className="isx-btn isx-btn--primary isx-btn--sm"
                          title="前往批次核验查看同批全部记录"
                        >
                          #{shortUuid(record.import_id)}
                        </button>
                      ) : (
                        <code className="isx-num text-xs text-isx-text2">
                          {shortUuid(record.import_id)}
                        </code>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy(record.import_id, '批次 UUID')}
                        className="isx-btn isx-btn--sm"
                        title="复制完整批次 UUID"
                        aria-label="复制完整批次 UUID"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
