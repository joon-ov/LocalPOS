export type DateRangePreset = 'TODAY' | 'YESTERDAY' | 'LAST_7' | 'THIS_MONTH' | 'CUSTOM'
export const DATE_RANGE_PRESETS = ['TODAY', 'YESTERDAY', 'LAST_7', 'THIS_MONTH', 'CUSTOM'] as const

export type ReportBucket = 'hour' | 'day'

export interface ResolvedDateRange {
  fromIso: string
  toIso: string
  /** Local start day YYYY-MM-DD (inclusive). */
  fromDay: string
  /** Local end day YYYY-MM-DD (inclusive). */
  toDay: string
  label: string
  bucket: ReportBucket
  dayCount: number
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function localYmd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function parseLocalYmd(day: string): Date {
  const [ys, ms, ds] = day.split('-')
  const y = Number(ys)
  const m = Number(ms)
  const d = Number(ds)
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0)
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
}

export function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
  next.setDate(next.getDate() + days)
  return next
}

export function diffLocalDaysInclusive(from: Date, toExclusive: Date): number {
  return Math.round((toExclusive.getTime() - from.getTime()) / 86_400_000)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

function formatDayLabel(date: Date): string {
  return `${MONTHS[date.getMonth()] ?? 'Jan'} ${date.getDate()}, ${date.getFullYear()}`
}

export function formatRangeLabel(from: Date, toInclusive: Date): string {
  const sameYear = from.getFullYear() === toInclusive.getFullYear()
  const sameMonth = sameYear && from.getMonth() === toInclusive.getMonth()
  const sameDay = sameMonth && from.getDate() === toInclusive.getDate()
  if (sameDay) return formatDayLabel(from)
  if (sameMonth) {
    return `${MONTHS[from.getMonth()] ?? 'Jan'} ${from.getDate()}–${toInclusive.getDate()}, ${from.getFullYear()}`
  }
  if (sameYear) {
    return `${MONTHS[from.getMonth()] ?? 'Jan'} ${from.getDate()} – ${MONTHS[toInclusive.getMonth()] ?? 'Jan'} ${toInclusive.getDate()}, ${from.getFullYear()}`
  }
  return `${formatDayLabel(from)} – ${formatDayLabel(toInclusive)}`
}

export interface ResolveRangeInput {
  preset: DateRangePreset
  from?: string
  to?: string
  now?: Date
}

export class DateRangeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DateRangeError'
  }
}

export function resolveDateRange(input: ResolveRangeInput): ResolvedDateRange {
  const now = input.now ?? new Date()
  const today = startOfLocalDay(now)

  let from: Date
  let toExclusive: Date

  switch (input.preset) {
    case 'TODAY':
      from = today
      toExclusive = addLocalDays(today, 1)
      break
    case 'YESTERDAY':
      from = addLocalDays(today, -1)
      toExclusive = today
      break
    case 'LAST_7':
      from = addLocalDays(today, -6)
      toExclusive = addLocalDays(today, 1)
      break
    case 'THIS_MONTH':
      from = new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0, 0)
      toExclusive = addLocalDays(today, 1)
      break
    case 'CUSTOM': {
      if (!input.from || !input.to) {
        throw new DateRangeError('Select a start and end date.')
      }
      from = startOfLocalDay(parseLocalYmd(input.from))
      const toInclusive = startOfLocalDay(parseLocalYmd(input.to))
      if (toInclusive.getTime() < from.getTime()) {
        throw new DateRangeError('The start date must be before the end date.')
      }
      toExclusive = addLocalDays(toInclusive, 1)
      break
    }
    default: {
      const _exhaustive: never = input.preset
      throw new DateRangeError(`Unknown range preset: ${String(_exhaustive)}`)
    }
  }

  const dayCount = diffLocalDaysInclusive(from, toExclusive)
  if (dayCount < 1) {
    throw new DateRangeError('Choose a valid date range.')
  }
  if (dayCount > 366) {
    throw new DateRangeError('Choose a range of 366 days or less.')
  }

  const toInclusive = addLocalDays(toExclusive, -1)
  return {
    fromIso: from.toISOString(),
    toIso: toExclusive.toISOString(),
    fromDay: localYmd(from),
    toDay: localYmd(toInclusive),
    label: formatRangeLabel(from, toInclusive),
    bucket: dayCount === 1 ? 'hour' : 'day',
    dayCount,
  }
}

/** Enumerate local-day bucket starts for a range (inclusive start, exclusive end). */
export function enumerateDayBuckets(range: ResolvedDateRange): Date[] {
  const from = startOfLocalDay(parseLocalYmd(range.fromDay))
  const days: Date[] = []
  for (let i = 0; i < range.dayCount; i += 1) {
    days.push(addLocalDays(from, i))
  }
  return days
}

export function enumerateHourBuckets(range: ResolvedDateRange): Date[] {
  const from = startOfLocalDay(parseLocalYmd(range.fromDay))
  const hours: Date[] = []
  for (let h = 0; h < 24; h += 1) {
    hours.push(new Date(from.getFullYear(), from.getMonth(), from.getDate(), h, 0, 0, 0))
  }
  return hours
}

export function formatHourLabel(date: Date): string {
  const h = date.getHours()
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${hour12}:00 ${suffix}`
}

export function formatDayBucketLabel(date: Date): string {
  return `${MONTHS[date.getMonth()] ?? 'Jan'} ${date.getDate()}`
}
