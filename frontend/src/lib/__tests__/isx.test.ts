import { describe, expect, it } from 'vitest'
import { IsxStateMachine, cutOf, stamp } from '../isx'

describe('ISX industrial state machine & utilities', () => {
  it('enforces one-way escalation (only raises, never auto-downgrades)', () => {
    const sm = new IsxStateMachine('NOMINAL')
    expect(sm.snapshot()).toMatchObject({ current: 'NOMINAL', peak: 'NOMINAL' })

    sm.raise('CAUTION', 'PENDING_MODEL', '3 项待模型识别', '10:00:00')
    expect(sm.peak).toBe('CAUTION')

    // Lower state MUST NOT downgrade peak automatically
    sm.raise('NOMINAL', 'HEALTH_OK', '服务恢复', '10:00:05')
    expect(sm.current).toBe('NOMINAL')
    expect(sm.peak).toBe('CAUTION')

    sm.raise('INTERRUPT', 'HTTP_422', '清单校验失败', '10:00:10')
    expect(sm.peak).toBe('INTERRUPT')

    sm.raise('CAUTION', 'PENDING_MODEL', '仍有待识别', '10:00:15')
    expect(sm.peak).toBe('INTERRUPT')

    // Explicit ACK / RESET is the sole downgrade path
    sm.acknowledge('NOMINAL')
    expect(sm.peak).toBe('NOMINAL')
    expect(sm.current).toBe('NOMINAL')
    expect(sm.lastEvent).toBeNull()
  })

  it('returns exact chamfer cut depths and formatted timestamps', () => {
    expect(cutOf('chip')).toBe(4)
    expect(cutOf('card')).toBe(8)
    expect(cutOf('panel')).toBe(14)

    const fixed = new Date(2026, 10, 29, 9, 5, 3)
    expect(stamp('time', fixed)).toBe('09:05:03')
    expect(stamp('datetime', fixed)).toBe('2026-11-29 09:05:03')
    expect(stamp('iso', fixed)).toMatch(/^2026-11-29T09:05:03[+-]\d{2}:\d{2}$/)
  })
})
