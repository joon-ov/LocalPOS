import { describe, expect, it } from 'vitest'
import {
  addLocalDays,
  enumerateDayBuckets,
  enumerateHourBuckets,
  formatRangeLabel,
  localYmd,
  parseLocalYmd,
  resolveDateRange,
} from '@shared/date-range'

describe('date range resolution', () => {
  it('resolves TODAY to local day boundaries', () => {
    const range = resolveDateRange({ preset: 'TODAY', now: new Date(2026, 2, 15, 14, 30, 0) })
    expect(range.fromDay).toBe('2026-03-15')
    expect(range.toDay).toBe('2026-03-15')
    expect(range.bucket).toBe('hour')
    expect(range.dayCount).toBe(1)
    expect(range.fromIso).toBe(new Date(2026, 2, 15, 0, 0, 0, 0).toISOString())
    expect(range.toIso).toBe(new Date(2026, 2, 16, 0, 0, 0, 0).toISOString())
  })

  it('resolves YESTERDAY', () => {
    const range = resolveDateRange({ preset: 'YESTERDAY', now: new Date(2026, 2, 15, 9, 0, 0) })
    expect(range.fromDay).toBe('2026-03-14')
    expect(range.toDay).toBe('2026-03-14')
    expect(range.bucket).toBe('hour')
  })

  it('resolves LAST_7 as 7 calendar days ending today', () => {
    const range = resolveDateRange({ preset: 'LAST_7', now: new Date(2026, 2, 15, 9, 0, 0) })
    expect(range.fromDay).toBe('2026-03-09')
    expect(range.toDay).toBe('2026-03-15')
    expect(range.dayCount).toBe(7)
    expect(range.bucket).toBe('day')
  })

  it('resolves THIS_MONTH from month start to today', () => {
    const range = resolveDateRange({ preset: 'THIS_MONTH', now: new Date(2026, 2, 15, 9, 0, 0) })
    expect(range.fromDay).toBe('2026-03-01')
    expect(range.toDay).toBe('2026-03-15')
    expect(range.bucket).toBe('day')
  })

  it('resolves CUSTOM range inclusively by local day', () => {
    const range = resolveDateRange({ preset: 'CUSTOM', from: '2026-03-01', to: '2026-03-03' })
    expect(range.fromDay).toBe('2026-03-01')
    expect(range.toDay).toBe('2026-03-03')
    expect(range.dayCount).toBe(3)
    expect(range.bucket).toBe('day')
    expect(range.toIso).toBe(new Date(2026, 2, 4, 0, 0, 0, 0).toISOString())
  })

  it('rejects inverted custom range', () => {
    expect(() => resolveDateRange({ preset: 'CUSTOM', from: '2026-03-05', to: '2026-03-01' })).toThrow(
      'The start date must be before the end date.',
    )
  })

  it('rejects ranges longer than 366 days', () => {
    expect(() => resolveDateRange({ preset: 'CUSTOM', from: '2025-01-01', to: '2026-01-05' })).toThrow(
      'Choose a range of 366 days or less.',
    )
  })

  it('formats range labels', () => {
    expect(formatRangeLabel(new Date(2026, 11, 3), new Date(2026, 11, 9))).toBe('Dec 3–9, 2026')
    expect(formatRangeLabel(new Date(2026, 11, 3), new Date(2026, 11, 3))).toBe('Dec 3, 2026')
    expect(formatRangeLabel(new Date(2026, 10, 30), new Date(2026, 11, 2))).toBe(
      'Nov 30 – Dec 2, 2026',
    )
  })

  it('enumerates day and hour buckets', () => {
    const range = resolveDateRange({ preset: 'CUSTOM', from: '2026-03-01', to: '2026-03-02' })
    const days = enumerateDayBuckets(range)
    expect(days.map(localYmd)).toEqual(['2026-03-01', '2026-03-02'])
    const hours = enumerateHourBuckets({ ...range, fromDay: '2026-03-01', toDay: '2026-03-01', dayCount: 1, bucket: 'hour' })
    expect(hours).toHaveLength(24)
    expect(hours[0]?.getHours()).toBe(0)
    expect(hours[23]?.getHours()).toBe(23)
  })

  it('parses local ymd', () => {
    const d = parseLocalYmd('2026-03-15')
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(2)
    expect(d.getDate()).toBe(15)
  })

  it('adds local days across month boundary', () => {
    const d = addLocalDays(new Date(2026, 2, 31, 0, 0, 0, 0), 1)
    expect(localYmd(d)).toBe('2026-04-01')
  })
})
