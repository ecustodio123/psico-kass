import { calendarSync, type CalendarEnv } from '../../../server/rest/calendar.ts'

export function onRequest({ request, env }: { request: Request; env: CalendarEnv }) {
  return calendarSync(request, env)
}
