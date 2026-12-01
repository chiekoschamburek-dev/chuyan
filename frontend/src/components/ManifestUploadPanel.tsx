import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Download, FileSpreadsheet, FileText, ImagePlus, Trash2, Upload } from 'lucide-react'
import { IMPORT_LIMITS, MAX_IMAGE_MIB, MAX_IMAGE_MEGAPIXELS } from '../types/api'
import {
  buildTemplateCsv,
  parseManifestCsv,
  reconcileManifestAndFiles,
  triggerCsvDownload,
  type ParsedManifest,
  type PreflightRowState,
} from '../lib/csv'
import { formatBytes, getLocalTimezoneOffset } from '../lib/format'
import { probeImageDimensions, type ImageDimensions } from '../lib/imageProbe'
import { PlateBadge } from './StatusBadge'

interface ManifestUploadPanelProps {
  submitting: boolean
  uploadProgress: number | null
  clearFilesNonce: number
  onSubmit: (manifestFile: File | Blob, files: File[]) => Promise<void>
  onTelemetryChange?: (info: { items: number; bytes: number }) => void
  onNotify: (tone: 'success' | 'error' | 'info', title: string, description?: string) => void
}

const PREFLIGHT_META: Record<
  PreflightRowState,
  { label: string; state: 'nominal' | 'caution' | 'interrupt' }
> = {
  ready: { label: '配对就绪', state: 'nominal' },
  missing_image: { label: '缺少图片', state: 'caution' },
  missing_metadata: { label: '缺少元数据', state: 'caution' },
  invalid_metadata: { label: '元数据无效', state: 'interrupt' },
  image_too_large: { label: '体积/像素超限', state: 'interrupt' },
  invalid_format: { label: '格式预警', state: 'caution' },
}

export function ManifestUploadPanel({
  submitting,
  uploadProgress,
  clearFilesNonce,
  onSubmit,
  onTelemetryChange,
  onNotify,
}: ManifestUploadPanelProps) {
  const [manifestFile, setManifestFile] = useState<File | null>(null)
  const [parsedManifest, setParsedManifest] = useState<ParsedManifest | null>(null)
  const [imageFiles, setImageFiles] = useState<File[]>([])
  const [dimensionsMap, setDimensionsMap] = useState<Record<string, ImageDimensions | null>>({})
  const [csvDragging, setCsvDragging] = useState(false)
  const [imgDragging, setImgDragging] = useState(false)

  const csvInputRef = useRef<HTMLInputElement>(null)
  const imgInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (clearFilesNonce === 0) return
    setManifestFile(null)
    setParsedManifest(null)
    setImageFiles([])
    setDimensionsMap({})
  }, [clearFilesNonce])

  const loadManifestFile = async (file: File) => {
    setManifestFile(file)
    try {
      const text = await file.text()
      const parsed = parseManifestCsv(text, file.size)
      setParsedManifest(parsed)
      if (parsed.blockingErrors.length > 0) {
        onNotify('error', '清单存在整批校验错误', parsed.blockingErrors[0])
      } else {
        onNotify('success', `已解析 ${file.name}`, `共读取 ${parsed.rows.length} 条元数据记录`)
      }
    } catch {
      setParsedManifest({
        headers: [],
        rows: [],
        blockingErrors: ['无法按 UTF-8 文本读取该 CSV 文件'],
      })
    }
  }

  const addImageFiles = (incomingList: FileList | File[]) => {
    const incoming = Array.from(incomingList)
    if (incoming.length === 0) return

    const map = new Map(imageFiles.map((file) => [file.name, file]))
    for (const file of incoming) {
      map.set(file.name, file)
    }
    setImageFiles(Array.from(map.values()))

    for (const file of incoming) {
      probeImageDimensions(file).then((dims) => {
        setDimensionsMap((prev) => ({ ...prev, [file.name]: dims }))
      })
    }
  }

  const removeImageFile = (filename: string) => {
    setImageFiles((prev) => prev.filter((f) => f.name !== filename))
  }

  const handleDownloadTemplate = () => {
    const csv = buildTemplateCsv(getLocalTimezoneOffset())
    triggerCsvDownload('manifest-template.csv', csv)
    onNotify('success', '已下载标准 CSV 模板', 'UTF-8 BOM 编码，兼容 Excel 与后端导入接口')
  }

  const handleLoadSampleManifest = () => {
    const csv = buildTemplateCsv(getLocalTimezoneOffset())
    const sampleFile = new File([csv], 'manifest-sample.csv', { type: 'text/csv' })
    loadManifestFile(sampleFile)
  }

  const preflight = useMemo(
    () => reconcileManifestAndFiles(parsedManifest, imageFiles, dimensionsMap),
    [parsedManifest, imageFiles, dimensionsMap],
  )

  const totalBytes = useMemo(
    () => (manifestFile?.size ?? 0) + imageFiles.reduce((sum, f) => sum + f.size, 0),
    [manifestFile, imageFiles],
  )

  useEffect(() => {
    const count = Math.max(parsedManifest?.rows.length ?? 0, imageFiles.length)
    onTelemetryChange?.({ items: count, bytes: totalBytes })
  }, [parsedManifest?.rows.length, imageFiles.length, totalBytes, onTelemetryChange])

  const overTotalLimit = totalBytes > IMPORT_LIMITS.MAX_IMPORT_BYTES
  const readyCount = preflight.entries.filter((e) => e.state === 'ready').length
  const warningCount = preflight.entries.length - readyCount

  const canSubmit =
    Boolean(manifestFile) &&
    !overTotalLimit &&
    preflight.blockingErrors.length === 0 &&
    !submitting

  const handleSubmit = async () => {
    if (!manifestFile || !canSubmit) return
    await onSubmit(manifestFile, imageFiles)
  }

  return (
    <div className="space-y-6">
      {/* Dual Intake Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 1. CSV Manifest */}
        <section className="isx-card flex flex-col">
          <div className="isx-zone-head">
            <span className="isx-zone-id">01</span>
            <h2 className="isx-zone-title">
              元数据清单 <span>MANIFEST.CSV</span>
            </h2>
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleLoadSampleManifest}
                className="isx-btn isx-btn--sm"
              >
                载入示例
              </button>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="isx-btn isx-btn--sm"
              >
                <Download className="h-3 w-3" />
                <span>下载模板</span>
              </button>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault()
              setCsvDragging(true)
            }}
            onDragLeave={() => setCsvDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setCsvDragging(false)
              const dropped = e.dataTransfer.files?.[0]
              if (dropped) loadManifestFile(dropped)
            }}
            onClick={() => csvInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                csvInputRef.current?.click()
              }
            }}
            className={`flex flex-1 cursor-pointer flex-col items-center justify-center border border-dashed px-4 py-8 text-center ${
              csvDragging
                ? 'border-isx-signal bg-isx-raised'
                : 'border-isx-line bg-isx-page hover:bg-isx-raised'
            }`}
          >
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0]
                if (picked) loadManifestFile(picked)
                e.target.value = ''
              }}
            />

            {manifestFile ? (
              <div className="space-y-2">
                <div className="mx-auto flex h-9 w-9 items-center justify-center bg-isx-signal text-isx-on-signal">
                  <FileText className="h-5 w-5" />
                </div>
                <p className="break-all font-mono text-sm font-bold text-isx-text">
                  {manifestFile.name}
                </p>
                <p className="isx-readout-meta">
                  {formatBytes(manifestFile.size)} · {parsedManifest?.rows.length ?? 0} ROWS
                </p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setManifestFile(null)
                    setParsedManifest(null)
                  }}
                  className="isx-btn isx-btn--sm mt-1"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>移除清单</span>
                </button>
              </div>
            ) : (
              <>
                <FileSpreadsheet className="h-6 w-6 text-isx-text2" />
                <p className="mt-2.5 text-[13px] font-bold text-isx-text">
                  拖放 manifest.csv 或点击选择
                </p>
                <p className="isx-readout-meta mt-1">
                  COLS: filename, declarant, plate_number, captured_at · MAX 128 KIB / 20 ROWS
                </p>
              </>
            )}
          </div>
        </section>

        {/* 2. Optional Image Files */}
        <section className="isx-card flex flex-col">
          <div className="isx-zone-head">
            <span className="isx-zone-id">02</span>
            <h2 className="isx-zone-title">
              矿石影像文件 <span>FILES (OPTIONAL)</span>
            </h2>
            {imageFiles.length > 0 ? (
              <button
                type="button"
                onClick={() => setImageFiles([])}
                className="isx-btn isx-btn--sm ml-auto"
              >
                <Trash2 className="h-3 w-3" />
                <span>清空 ({String(imageFiles.length).padStart(2, '0')})</span>
              </button>
            ) : (
              <span className="isx-zone-count">CASE-SENSITIVE MATCH</span>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault()
              setImgDragging(true)
            }}
            onDragLeave={() => setImgDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setImgDragging(false)
              if (e.dataTransfer.files) addImageFiles(e.dataTransfer.files)
            }}
            onClick={() => imgInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                imgInputRef.current?.click()
              }
            }}
            className={`flex flex-1 cursor-pointer flex-col items-center justify-center border border-dashed px-4 py-8 text-center ${
              imgDragging
                ? 'border-isx-signal bg-isx-raised'
                : 'border-isx-line bg-isx-page hover:bg-isx-raised'
            }`}
          >
            <input
              ref={imgInputRef}
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.bmp,image/jpeg,image/png,image/webp,image/bmp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addImageFiles(e.target.files)
                e.target.value = ''
              }}
            />

            <ImagePlus className="h-6 w-6 text-isx-text2" />
            <p className="mt-2.5 text-[13px] font-bold text-isx-text">
              {imageFiles.length > 0
                ? `已挂载 ${imageFiles.length} 张影像，点击或拖入可追加`
                : '拖放批量矿石影像，或点击多选添加'}
            </p>
            <p className="isx-readout-meta mt-1">
              省略图片时有效清单行将标记为 missing_image · 单张 ≤ {MAX_IMAGE_MIB} MIB / {MAX_IMAGE_MEGAPIXELS} MP
            </p>
          </div>
        </section>
      </div>

      {/* Blocking 422 Interrupt Alert */}
      {preflight.blockingErrors.length > 0 && (
        <div className="isx-alert flex-col items-start gap-2" data-state="interrupt" role="alert">
          <div className="flex items-center gap-2">
            <span className="isx-dot" data-state="interrupt" aria-hidden="true" />
            <strong className="font-mono text-xs tracking-[0.12em] text-isx-interrupt uppercase">
              INTERRUPT · HTTP 422 BLOCKING VALIDATION ERRORS
            </strong>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-isx-text">
            {preflight.blockingErrors.map((err, index) => (
              <li key={index}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* SEC.C: Pre-flight Reconciliation Table */}
      {(manifestFile || imageFiles.length > 0) && (
        <section className="isx-card isx-card--flush">
          <div className="isx-flush-clip bg-isx-panel">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-isx-line px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="isx-zone-id">CHY-01 · SEC.C</span>
              <h2 className="isx-zone-title">
                上传前配对预检表 <span>PREFLIGHT MATRIX</span>
              </h2>
              <span className="isx-micro">
                TOTAL {String(preflight.entries.length).padStart(2, '0')} · READY{' '}
                {String(readyCount).padStart(2, '0')}
                {warningCount > 0 && (
                  <span className="ml-2 text-isx-caution">
                    WARN {String(warningCount).padStart(2, '0')}
                  </span>
                )}
              </span>
            </div>

            <span className="isx-readout-meta">
              EST. PAYLOAD {formatBytes(totalBytes)} / 201.00 MIB
            </span>
          </div>

          {preflight.entries.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="isx-table min-w-[760px]">
                <thead>
                  <tr>
                    <th>文件名 FILENAME</th>
                    <th>申报人 DECLARANT</th>
                    <th>车牌号 PLATE</th>
                    <th className="num">采集时间 CAPTURED_AT</th>
                    <th className="num">文件体积 SIZE</th>
                    <th>预检结论 VERDICT</th>
                    <th className="num">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {preflight.entries.map((entry) => {
                    const meta = PREFLIGHT_META[entry.state]
                    return (
                      <tr key={entry.filename}>
                        <td className="isx-num font-bold text-isx-text">
                          <span
                            className="block max-w-[240px] truncate"
                            title={entry.filename}
                          >
                            {entry.filename}
                          </span>
                        </td>
                        <td className="text-isx-text2">{entry.csvRow?.declarant || '—'}</td>
                        <td>
                          {entry.csvRow?.plate_number ? (
                            <PlateBadge
                              plate={entry.csvRow.plate_number.toUpperCase()}
                              size="xs"
                            />
                          ) : (
                            <span className="isx-micro">—</span>
                          )}
                        </td>
                        <td className="num text-xs text-isx-text2">
                          {entry.csvRow?.captured_at || '—'}
                        </td>
                        <td className="num text-xs text-isx-text2">
                          {entry.file ? (
                            <span>
                              {formatBytes(entry.file.size)}
                              {entry.dimensions && (
                                <span className="ml-2 text-isx-text3">
                                  {entry.dimensions.width}×{entry.dimensions.height}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-isx-caution">MISSING</span>
                          )}
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="isx-dot" data-state={meta.state} aria-hidden="true" />
                            <span
                              className={`text-xs font-bold ${
                                meta.state === 'interrupt'
                                  ? 'text-isx-interrupt'
                                  : meta.state === 'caution'
                                    ? 'text-isx-caution'
                                    : 'text-isx-text'
                              }`}
                            >
                              {meta.label}
                            </span>
                            {entry.state !== 'ready' && (
                              <span className="text-[11px] text-isx-text3">{entry.reason}</span>
                            )}
                          </div>
                        </td>
                        <td className="num">
                          {entry.file && (
                            <button
                              type="button"
                              onClick={() => removeImageFile(entry.file!.name)}
                              className="isx-btn isx-btn--sm"
                              title="移除该图片文件"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-4 py-8 text-center font-mono text-xs text-isx-text3">
              NO CSV DATA ROWS // 当前清单无数据行
            </div>
          )}

          {/* Footer Commit Bar */}
          <div className="border-t border-isx-line bg-isx-page px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-isx-text2">
                {!manifestFile ? (
                  '请先上传 manifest.csv 清单文件后再提交批次。'
                ) : overTotalLimit ? (
                  <span className="font-bold text-isx-interrupt">
                    INTERRUPT · 请求总大小超过 201 MiB 上限
                  </span>
                ) : warningCount > 0 ? (
                  '存在单条预警项：提交后同批正常条目照常入库，预警项将按后端规则记录具体 error_code。'
                ) : (
                  '清单与影像配对完整，可直接提交至后端入库与识别。'
                )}
              </p>

              <button
                type="button"
                disabled={!canSubmit}
                onClick={handleSubmit}
                className="isx-btn isx-btn--primary"
              >
                <Upload className="h-4 w-4" />
                <span>
                  {submitting
                    ? `正在提交清单 ${uploadProgress ?? 0}%`
                    : `按清单提交批次 (${imageFiles.length} 张图)`}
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
