import { describe, expect, it } from 'vitest'
import {
  buildManifestCsv,
  parseManifestCsv,
  reconcileManifestAndFiles,
} from '../csv'
import { datetimeLocalToIsoWithOffset, hasTimezoneOffset } from '../format'

describe('CSV manifest parsing & preflight validation', () => {
  it('parses UTF-8 BOM CSV with CRLF and quoted fields', () => {
    const csv =
      '\uFEFFfilename,declarant,plate_number,captured_at\r\n' +
      'ore-01.png,"张, 三",京a12345,2026-11-29T10:00:00+08:00\r\n'
    const parsed = parseManifestCsv(csv)
    expect(parsed.blockingErrors).toEqual([])
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({
      filename: 'ore-01.png',
      declarant: '张, 三',
      plate_number: '京a12345',
      captured_at: '2026-11-29T10:00:00+08:00',
    })
  })

  it('flags duplicate filenames and extra columns as blocking 422 errors', () => {
    const csv =
      'filename,declarant,plate_number,captured_at\n' +
      'ore-01.png,张三,京A12345,2026-11-29T10:00:00+08:00\n' +
      'ore-01.png,李四,京B12345,2026-11-29T11:00:00+08:00\n' +
      'ore-02.png,王五,京C12345,2026-11-29T12:00:00+08:00,extra\n'
    const parsed = parseManifestCsv(csv)
    expect(parsed.blockingErrors.length).toBeGreaterThanOrEqual(2)
    expect(parsed.blockingErrors.some((e) => e.includes('重复文件名'))).toBe(true)
    expect(parsed.blockingErrors.some((e) => e.includes('第 4 行'))).toBe(true)
  })

  it('reconciles ready, missing_image, missing_metadata, and invalid_metadata rows', () => {
    const csv =
      'filename,declarant,plate_number,captured_at\n' +
      'ok.jpg,张三,京A12345,2026-11-29T10:00:00+08:00\n' +
      'missing.png,张三,京B12345,2026-11-29T10:05:00+08:00\n' +
      'notz.png,张三,京C12345,2026-11-29T10:10:00\n'
    const parsed = parseManifestCsv(csv)
    const files = [
      new File(['abc'], 'ok.jpg', { type: 'image/jpeg' }),
      new File(['abc'], 'notz.png', { type: 'image/png' }),
      new File(['abc'], 'extra.webp', { type: 'image/webp' }),
    ]
    const result = reconcileManifestAndFiles(parsed, files)
    expect(result.blockingErrors).toEqual([])
    const states = Object.fromEntries(result.entries.map((e) => [e.filename, e.state]))
    expect(states).toEqual({
      'ok.jpg': 'ready',
      'missing.png': 'missing_image',
      'notz.png': 'invalid_metadata',
      'extra.webp': 'missing_metadata',
    })
  })

  it('round-trips generated CSV cleanly with uppercased plate numbers', () => {
    const generated = buildManifestCsv([
      {
        filename: 'sample.jpg',
        declarant: '测试员',
        plate_number: '晋a88888',
        captured_at: '2026-11-29T10:00:00+08:00',
      },
    ])
    const parsed = parseManifestCsv(generated)
    expect(parsed.blockingErrors).toEqual([])
    expect(parsed.rows[0].plate_number).toBe('晋A88888')
  })

  it('formats timezone-aware ISO strings and validates timezone offsets', () => {
    expect(hasTimezoneOffset('2026-11-29T10:00:00+08:00')).toBe(true)
    expect(hasTimezoneOffset('2026-11-29T02:00:00Z')).toBe(true)
    expect(hasTimezoneOffset('2026-11-29T10:00:00')).toBe(false)
    expect(datetimeLocalToIsoWithOffset('2026-11-29T10:00', '+08:00')).toBe(
      '2026-11-29T10:00:00+08:00',
    )
  })
})
