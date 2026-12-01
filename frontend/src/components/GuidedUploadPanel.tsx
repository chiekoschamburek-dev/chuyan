import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Download, ImagePlus, Trash2, Upload } from 'lucide-react'
import { IMPORT_LIMITS, MAX_IMAGE_MIB, MAX_IMAGE_MEGAPIXELS } from '../types/api'
import { buildManifestCsv, isSupportedImageExtension, triggerCsvDownload } from '../lib/csv'
import {
  COMMON_PROVINCE_PREFIXES,
  datetimeLocalToIsoWithOffset,
  formatBytes,
  getLocalTimezoneOffset,
  toDatetimeLocalValue,
} from '../lib/format'
import { probeImageDimensions, type ImageDimensions } from '../lib/imageProbe'

export interface GuidedItem {
  key: string
  file: File
  previewUrl: string
  declarant: string
  plateNumber: string
  capturedLocal: string
  dimensions: ImageDimensions | null
  probing: boolean
}

interface GuidedUploadPanelProps {
  submitting: boolean
  uploadProgress: number | null
  clearFilesNonce: number
  onSubmit: (manifestBlob: Blob, files: File[]) => Promise<void>
  onTelemetryChange?: (info: { items: number; bytes: number }) => void
  onNotify: (tone: 'success' | 'error' | 'info', title: string, description?: string) => void
}

const TIMEZONE_OPTIONS = [
  { value: '+08:00', label: 'UTC+08:00 北京' },
  { value: '+00:00', label: 'UTC+00:00 零时区' },
  { value: '+09:00', label: 'UTC+09:00' },
  { value: '+07:00', label: 'UTC+07:00' },
  { value: '-05:00', label: 'UTC-05:00' },
  { value: '-08:00', label: 'UTC-08:00' },
]

export function GuidedUploadPanel({
  submitting,
  uploadProgress,
  clearFilesNonce,
  onSubmit,
  onTelemetryChange,
  onNotify,
}: GuidedUploadPanelProps) {
  const localOffset = useMemo(() => getLocalTimezoneOffset(), [])
  const [timezoneOffset, setTimezoneOffset] = useState(localOffset)
  const [batchDeclarant, setBatchDeclarant] = useState('')
  const [batchPlate, setBatchPlate] = useState('')
  const [batchCapturedLocal, setBatchCapturedLocal] = useState(() => toDatetimeLocalValue())
  const [items, setItems] = useState<GuidedItem[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const itemsRef = useRef<GuidedItem[]>([])
  itemsRef.current = items

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.previewUrl)
      }
    }
  }, [])

  useEffect(() => {
    if (clearFilesNonce === 0) return
    for (const item of itemsRef.current) {
      URL.revokeObjectURL(item.previewUrl)
    }
    setItems([])
  }, [clearFilesNonce])

  const totalBytes = useMemo(
    () => items.reduce((sum, item) => sum + item.file.size, 0),
    [items],
  )

  useEffect(() => {
    onTelemetryChange?.({ items: items.length, bytes: totalBytes })
  }, [items.length, totalBytes, onTelemetryChange])

  const tzChoices = useMemo(() => {
    if (TIMEZONE_OPTIONS.some((opt) => opt.value === localOffset)) {
      return TIMEZONE_OPTIONS
    }
    return [{ value: localOffset, label: `UTC${localOffset} 本机` }, ...TIMEZONE_OPTIONS]
  }, [localOffset])

  const addFiles = (incomingList: FileList | File[]) => {
    const incoming = Array.from(incomingList)
    if (incoming.length === 0) return

    const existingNames = new Set(items.map((item) => item.file.name))
    const accepted: GuidedItem[] = []
    let skippedDuplicate = 0
    let skippedLimit = 0

    for (const file of incoming) {
      if (existingNames.has(file.name)) {
        skippedDuplicate += 1
        continue
      }
      if (items.length + accepted.length >= IMPORT_LIMITS.MAX_ITEMS) {
        skippedLimit += 1
        continue
      }
      existingNames.add(file.name)
      const key = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const defaultTime =
        batchCapturedLocal ||
        toDatetimeLocalValue(file.lastModified ? new Date(file.lastModified) : new Date())

      accepted.push({
        key,
        file,
        previewUrl: URL.createObjectURL(file),
        declarant: batchDeclarant.trim(),
        plateNumber: batchPlate.trim().toUpperCase(),
        capturedLocal: defaultTime,
        dimensions: null,
        probing: true,
      })
    }

    if (accepted.length > 0) {
      setItems((prev) => [...prev, ...accepted])
      for (const item of accepted) {
        probeImageDimensions(item.file).then((dims) => {
          setItems((prev) =>
            prev.map((row) =>
              row.key === item.key ? { ...row, dimensions: dims, probing: false } : row,
            ),
          )
        })
      }
    }

    if (skippedDuplicate > 0 || skippedLimit > 0) {
      const notes: string[] = []
      if (skippedDuplicate > 0) notes.push(`跳过 ${skippedDuplicate} 个同名重复文件`)
      if (skippedLimit > 0)
        notes.push(`超出单批 ${IMPORT_LIMITS.MAX_ITEMS} 张上限，忽略 ${skippedLimit} 张`)
      onNotify('info', '部分文件未加入队列', notes.join('；'))
    }
  }

  const removeItem = (key: string) => {
    setItems((prev) => {
      const target = prev.find((item) => item.key === key)
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((item) => item.key !== key)
    })
  }

  const clearAll = () => {
    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl)
    }
    setItems([])
  }

  const updateItem = (
    key: string,
    patch: Partial<Pick<GuidedItem, 'declarant' | 'plateNumber' | 'capturedLocal'>>,
  ) => {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)))
  }

  const applyBatchDefaults = (overwrite: boolean) => {
    const cleanDeclarant = batchDeclarant.trim()
    const cleanPlate = batchPlate.trim().toUpperCase()
    const cleanTime = batchCapturedLocal.trim()
    if (!cleanDeclarant && !cleanPlate && !cleanTime) {
      onNotify('info', '请先填写至少一项预设元数据', '填写申报人、车牌号或采集时间后再同步')
      return
    }
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        declarant:
          cleanDeclarant && (overwrite || !item.declarant.trim())
            ? cleanDeclarant
            : item.declarant,
        plateNumber:
          cleanPlate && (overwrite || !item.plateNumber.trim())
            ? cleanPlate
            : item.plateNumber,
        capturedLocal:
          cleanTime && (overwrite || !item.capturedLocal.trim())
            ? cleanTime
            : item.capturedLocal,
      })),
    )
    onNotify('success', overwrite ? '已覆写全部队列元数据' : '已补全队列空白元数据')
  }

  const overTotalLimit = totalBytes > IMPORT_LIMITS.MAX_IMPORT_BYTES

  const evaluations = useMemo(() => {
    return items.map((item) => {
      const issues: string[] = []
      let hardFail = false
      if (!item.declarant.trim()) issues.push('缺少申报人')
      if (!item.plateNumber.trim()) issues.push('缺少车牌号')
      const iso = datetimeLocalToIsoWithOffset(item.capturedLocal, timezoneOffset)
      if (!iso) issues.push('采集时间无效')
      if (item.file.size > IMPORT_LIMITS.MAX_IMAGE_BYTES) {
        issues.push(`体积 > ${MAX_IMAGE_MIB} MiB`)
        hardFail = true
      }
      if (item.dimensions && item.dimensions.width * item.dimensions.height > IMPORT_LIMITS.MAX_PIXELS) {
        issues.push(`像素 > ${MAX_IMAGE_MEGAPIXELS} MP`)
        hardFail = true
      }
      if (!isSupportedImageExtension(item.file.name)) {
        issues.push('非标准格式')
      }
      if (!item.probing && item.dimensions === null) {
        issues.push('图像解码失败')
        hardFail = true
      }
      return { key: item.key, iso, issues, hardFail, ready: issues.length === 0 }
    })
  }, [items, timezoneOffset])

  const readyCount = evaluations.filter((ev) => ev.ready).length
  const incompleteMetadataCount = items.filter(
    (item) =>
      !item.declarant.trim() ||
      !item.plateNumber.trim() ||
      !datetimeLocalToIsoWithOffset(item.capturedLocal, timezoneOffset),
  ).length

  const buildCurrentCsv = () => {
    return buildManifestCsv(
      items.map((item) => ({
        filename: item.file.name,
        declarant: item.declarant,
        plate_number: item.plateNumber,
        captured_at:
          datetimeLocalToIsoWithOffset(item.capturedLocal, timezoneOffset) ??
          item.capturedLocal,
      })),
    )
  }

  const handleExportManifest = () => {
    if (items.length === 0) return
    triggerCsvDownload('manifest.csv', buildCurrentCsv())
    onNotify('success', '已导出 manifest.csv', '符合后端 UTF-8 清单格式规范')
  }

  const handleSubmit = async () => {
    if (items.length === 0 || overTotalLimit || submitting) return
    const csvContent = buildCurrentCsv()
    const manifestBlob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' })
    await onSubmit(
      manifestBlob,
      items.map((item) => item.file),
    )
  }

  const prependProvince = (char: string) => {
    setBatchPlate((prev) => {
      const stripped = prev.trim().replace(/^[\u4e00-\u9fa5]/, '')
      return `${char}${stripped}`.toUpperCase()
    })
  }

  return (
    <div className="space-y-6">
      {/* SEC.B: Batch Metadata Defaults */}
      <section className="isx-card">
        <div className="isx-zone-head">
          <span className="isx-zone-id">CHY-01 · SEC.B</span>
          <h2 className="isx-zone-title">
            批次预设元数据 <span>METADATA DEFAULTS</span>
          </h2>
          {items.length > 0 ? (
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyBatchDefaults(false)}
                className="isx-btn isx-btn--sm"
              >
                补全空白 FILL
              </button>
              <button
                type="button"
                onClick={() => applyBatchDefaults(true)}
                className="isx-btn isx-btn--sm"
              >
                覆写全部 ({String(items.length).padStart(2, '0')})
              </button>
            </div>
          ) : (
            <span className="isx-zone-count">AUTO-INHERIT ON DROP</span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-3">
            <label className="isx-label">DECLARANT / 申报人</label>
            <input
              type="text"
              value={batchDeclarant}
              onChange={(e) => setBatchDeclarant(e.target.value)}
              placeholder="例如：张工 / 采矿一队"
              className="isx-input mt-1.5"
            />
          </div>

          <div className="min-w-0 xl:col-span-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label className="isx-label">PLATE NUMBER / 车牌号</label>
              <span className="isx-micro shrink-0">AUTO UPPER</span>
            </div>
            <input
              type="text"
              value={batchPlate}
              onChange={(e) => setBatchPlate(e.target.value.toUpperCase())}
              placeholder="例如：京A12345"
              className="isx-input isx-input--mono mt-1.5"
            />
            <div className="mt-2 flex flex-wrap gap-1">
              {COMMON_PROVINCE_PREFIXES.slice(0, 10).map((prefix) => (
                <button
                  key={prefix}
                  type="button"
                  onClick={() => prependProvince(prefix)}
                  className="isx-cut isx-cut--chip isx-card--interactive inline-flex"
                >
                  <span className="px-2 py-0.5 text-[11px] font-bold text-isx-text">{prefix}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="min-w-0 xl:col-span-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label className="isx-label">CAPTURED AT / 采集时间</label>
              <button
                type="button"
                onClick={() => setBatchCapturedLocal(toDatetimeLocalValue())}
                className="isx-micro shrink-0 px-1 py-0.5 text-isx-text underline decoration-isx-line underline-offset-4 hover:bg-isx-signal hover:text-isx-on-signal hover:no-underline"
              >
                NOW
              </button>
            </div>
            <input
              type="datetime-local"
              step="1"
              value={batchCapturedLocal}
              onChange={(e) => setBatchCapturedLocal(e.target.value)}
              className="isx-input isx-input--mono mt-1.5"
            />
          </div>

          <div className="min-w-0 xl:col-span-2">
            <label className="isx-label">TIMEZONE / 时区</label>
            <select
              value={timezoneOffset}
              onChange={(e) => setTimezoneOffset(e.target.value)}
              className="isx-input isx-input--mono mt-1.5"
            >
              {tzChoices.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Endfield Ore Intake Bay Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setIsDragging(false)
          if (e.dataTransfer.files) addFiles(e.dataTransfer.files)
        }}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            fileInputRef.current?.click()
          }
        }}
        className={`isx-card isx-card--flush cursor-pointer ${
          isDragging ? 'isx-card--active' : 'isx-card--interactive'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.webp,.bmp,image/jpeg,image/png,image/webp,image/bmp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files)
            e.target.value = ''
          }}
        />

        <div className="isx-flush-clip">
          {/* Bay Apron Header */}
          <div className="isx-hazard-bar flex items-center justify-between gap-2 border-b border-isx-line-weak py-1.5 pr-5 pl-4">
            <span className="font-mono text-[10px] font-bold tracking-[0.16em] text-isx-text2 uppercase">
              INTAKE BAY // CHY-01-B
            </span>
            <span
              className={`font-mono text-[10px] font-bold tracking-[0.14em] uppercase ${
                isDragging
                  ? 'bg-isx-signal px-1.5 py-0.5 text-isx-on-signal'
                  : 'text-isx-text2'
              }`}
            >
              {isDragging
                ? 'DROP TO LOCK PAYLOAD'
                : items.length > 0
                  ? `${String(items.length).padStart(2, '0')} / 20 STAGED`
                  : 'STANDBY // READY'}
            </span>
          </div>

          <div
            className={`isx-tech-grid relative m-3 flex flex-col items-center justify-center border border-dashed text-center ${
              isDragging ? 'border-isx-signal bg-isx-raised' : 'border-isx-line'
            } ${items.length > 0 ? 'px-4 py-6' : 'px-6 py-12'}`}
          >
            {/* Corner Registration Crosshairs (+) */}
            <span className="pointer-events-none absolute top-1 left-2 font-mono text-[10px] text-isx-text3">
              +
            </span>
            <span className="pointer-events-none absolute top-1 right-2 font-mono text-[10px] text-isx-text3">
              +
            </span>
            <span className="pointer-events-none absolute bottom-1 left-2 font-mono text-[10px] text-isx-text3">
              +
            </span>
            <span className="pointer-events-none absolute right-2 bottom-1 font-mono text-[10px] text-isx-text3">
              +
            </span>

            <div className="flex h-10 w-10 items-center justify-center border border-isx-line bg-isx-page text-isx-text">
              <ImagePlus className="h-5 w-5" />
            </div>
            <p className="mt-3 text-[13px] font-bold text-isx-text">
              拖拽矿石样本影像至此投料舱，或点击选择本地文件
            </p>
            <p className="isx-readout-meta mt-1.5">
              FORMAT: JPEG / PNG / WEBP / BMP · SINGLE ≤ {MAX_IMAGE_MIB} MIB &amp;{' '}
              {MAX_IMAGE_MEGAPIXELS} MP · MAX 20 ITEMS / BATCH
            </p>
          </div>
        </div>
      </div>

      {/* SEC.C: Staged Queue */}
      {items.length > 0 && (
        <section className="isx-card isx-card--flush">
          <div className="isx-flush-clip bg-isx-panel">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-isx-line px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="isx-zone-id">CHY-01 · SEC.C</span>
              <h2 className="isx-zone-title">
                待检定矿样队列 <span>STAGED QUEUE</span>
              </h2>
              <span className="isx-num text-xs text-isx-text2">
                {String(items.length).padStart(2, '0')} / {IMPORT_LIMITS.MAX_ITEMS}
              </span>
              <span className="isx-micro">
                READY {String(readyCount).padStart(2, '0')}
                {items.length - readyCount > 0 && (
                  <span className="ml-2 text-isx-caution">
                    CAUTION {String(items.length - readyCount).padStart(2, '0')}
                  </span>
                )}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button type="button" onClick={handleExportManifest} className="isx-btn isx-btn--sm">
                <Download className="h-3.5 w-3.5" />
                <span>导出 CSV</span>
              </button>
              <button type="button" onClick={clearAll} className="isx-btn isx-btn--sm">
                <Trash2 className="h-3.5 w-3.5" />
                <span>清空 CLEAR</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-isx-line-weak">
            {items.map((item, idx) => {
              const ev = evaluations[idx]
              const megapixels = item.dimensions
                ? ((item.dimensions.width * item.dimensions.height) / 1_000_000).toFixed(2)
                : null
              const rowState = ev.hardFail ? 'interrupt' : ev.ready ? 'nominal' : 'caution'

              return (
                <div
                  key={item.key}
                  className="grid grid-cols-1 items-center gap-3 px-4 py-3 hover:bg-isx-raised lg:grid-cols-12"
                >
                  {/* Thumbnail + File Telemetry */}
                  <div className="flex items-center gap-3 lg:col-span-4">
                    <div className="relative h-12 w-16 shrink-0 overflow-hidden border border-isx-line-weak bg-[#07090A]">
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-full w-full object-cover"
                      />
                      <span className="isx-num absolute top-0 left-0 bg-[#0A0C0E] px-1 text-[9px] text-[#F2F4F3]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="isx-dot" data-state={rowState} aria-hidden="true" />
                        <p
                          className="truncate font-mono text-xs font-bold text-isx-text"
                          title={item.file.name}
                        >
                          {item.file.name}
                        </p>
                      </div>
                      <div className="isx-readout-meta mt-1 flex flex-wrap items-center gap-x-2">
                        <span>{formatBytes(item.file.size)}</span>
                        {item.dimensions && (
                          <span>
                            {item.dimensions.width}×{item.dimensions.height} ({megapixels} MP)
                          </span>
                        )}
                      </div>
                      {!ev.ready && (
                        <p
                          className={`mt-1 font-mono text-[10px] font-bold ${
                            ev.hardFail ? 'text-isx-interrupt' : 'text-isx-caution'
                          }`}
                        >
                          {ev.hardFail ? 'INTERRUPT · ' : 'CAUTION · '}
                          {ev.issues.join(' / ')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Inline Editable Fields */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 lg:col-span-7">
                    <input
                      type="text"
                      value={item.declarant}
                      onChange={(e) => updateItem(item.key, { declarant: e.target.value })}
                      placeholder="申报人*"
                      aria-label={`${item.file.name} 申报人`}
                      className={`isx-input sm:col-span-4 ${!item.declarant.trim() ? 'isx-input--caution' : ''}`}
                    />
                    <input
                      type="text"
                      value={item.plateNumber}
                      onChange={(e) =>
                        updateItem(item.key, { plateNumber: e.target.value.toUpperCase() })
                      }
                      placeholder="车牌号* 京A12345"
                      aria-label={`${item.file.name} 车牌号`}
                      className={`isx-input isx-input--mono sm:col-span-3 ${
                        !item.plateNumber.trim() ? 'isx-input--caution' : ''
                      }`}
                    />
                    <input
                      type="datetime-local"
                      step="1"
                      value={item.capturedLocal}
                      onChange={(e) => updateItem(item.key, { capturedLocal: e.target.value })}
                      aria-label={`${item.file.name} 采集时间`}
                      className={`isx-input isx-input--mono sm:col-span-5 ${
                        !item.capturedLocal.trim() ? 'isx-input--caution' : ''
                      }`}
                    />
                  </div>

                  {/* Remove */}
                  <div className="flex justify-end lg:col-span-1">
                    <button
                      type="button"
                      onClick={() => removeItem(item.key)}
                      className="isx-btn isx-btn--sm"
                      title="移除此矿样"
                      aria-label={`移除 ${item.file.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Commit Bar */}
          <div className="border-t border-isx-line bg-isx-page px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="isx-readout-meta flex flex-wrap items-center gap-3">
                  <span>
                    PAYLOAD{' '}
                    <strong
                      className={overTotalLimit ? 'text-isx-interrupt' : 'text-isx-text'}
                    >
                      {formatBytes(totalBytes)}
                    </strong>{' '}
                    / 201.00 MIB
                  </span>
                  <span>·</span>
                  <span>TZ {timezoneOffset}</span>
                </div>
                {overTotalLimit ? (
                  <p className="text-xs font-bold text-isx-interrupt">
                    INTERRUPT · 总载荷超过 201 MiB 上限，请缩减样本后再提交
                  </p>
                ) : incompleteMetadataCount > 0 ? (
                  <p className="text-xs text-isx-caution">
                    CAUTION · {incompleteMetadataCount} 条元数据未补齐（直接提交将由后端标记为
                    invalid_metadata）
                  </p>
                ) : (
                  <p className="isx-micro">
                    PREFLIGHT PASS · {items.length} ITEMS READY FOR COMMIT
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={submitting || items.length === 0 || overTotalLimit}
                onClick={handleSubmit}
                className="isx-btn isx-btn--primary"
              >
                <Upload className="h-4 w-4" />
                <span>
                  {submitting
                    ? `上传处理中 ${uploadProgress ?? 0}%`
                    : `提交批次识别 (${items.length} 张)`}
                </span>
              </button>
            </div>

            {submitting && uploadProgress !== null && (
              <div
                className="isx-gauge mt-3"
                data-state="nominal"
                style={{ '--v': uploadProgress / 100 } as CSSProperties}
              >
                <div className="isx-gauge-track">
                  <div className="isx-gauge-fill" />
                </div>
              </div>
            )}
          </div>
          </div>
        </section>
      )}
    </div>
  )
}
