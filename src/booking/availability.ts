import { TZDate } from '@date-fns/tz'
import { addDays, format } from 'date-fns'
import { availability, type AvailabilityException, type TherapyService, type TimeRange } from '../config/booking'
import { site } from '../config/site'
import type { AppointmentSlot } from './types'

export function calendarDate(day: string) {
  return new TZDate(`${day}T12:00:00Z`, 'UTC')
}

export function dayKey(date: Date) {
  return format(date, 'yyyy-MM-dd')
}

export function todayInZone(now = new Date()) {
  return dayKey(new TZDate(now, site.timeZone))
}

export const offsetDay = (day: string, offset: number) => dayKey(addDays(calendarDate(day), offset))
export const horizonEnd = (today: string) => offsetDay(today, availability.horizon - 1)
export const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3))

function timeString(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}

function localStart(day: string, value: number) {
  return new TZDate(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)),
    Math.floor(value / 60), value % 60, site.timeZone).getTime()
}

function overlaps(start: number, end: number, ranges: TimeRange[]) {
  return ranges.some(range => start < minutes(range.end) && end > minutes(range.start))
}

export interface SlotQuery {
  day: string
  service: TherapyService
  now: Date
  sessionStart: string
  occupied: AppointmentSlot[]
  schedule?: { windows: TimeRange[]; blocked: TimeRange[] }
}

export function generateSlots({ day, service, now, sessionStart, occupied, schedule }: SlotQuery): AppointmentSlot[] {
  const today = todayInZone(now)
  if (day < today || day > horizonEnd(today) || !service.active || service.duration <= 0 || service.buffer < 0) return []

  const weekday = calendarDate(day).getDay()
  const demo = weekday === 0 ? undefined : availability.demoExceptions.find(exception => offsetDay(sessionStart, exception.offset) === day)
  const explicit = availability.exceptions.find(exception => exception.date === day)
  const exception: Partial<AvailabilityException> = { ...demo, ...explicit }
  if (!schedule && exception.closed) return []

  const windows = schedule?.windows ?? exception.hours ?? availability.weekly[weekday] ?? []
  const blocked = schedule?.blocked ?? exception.blocked ?? []
  const reservations = occupied.filter(slot => slot.date === day).map(slot => ({ start: slot.time, end: slot.end }))
  if (!schedule) reservations.push(...(weekday >= 1 && weekday <= 5 ? availability.demoOccupied : []), ...(exception.occupied ?? []))
  const earliest = now.getTime() + availability.minimumNoticeMinutes * 60_000
  const slots = new Map<string, AppointmentSlot>()

  for (const window of windows) {
    for (let start = minutes(window.start); start + service.duration <= minutes(window.end); start += service.duration + service.buffer) {
      const end = start + service.duration
      const time = timeString(start)
      const untilBuffer = end + service.buffer
      const currentStatus = localStart(day, start) < earliest ? 'elapsed'
        : overlaps(start, untilBuffer, blocked) ? 'blocked'
        : overlaps(start, untilBuffer, reservations) ? 'occupied' : 'available'
      slots.set(time, { date: day, time, end: timeString(end), status: currentStatus })
    }
  }
  return [...slots.values()].sort((a, b) => a.time.localeCompare(b.time))
}
