import { site } from '../config/site'

const currency = new Intl.NumberFormat(site.locale, { style: 'currency', currency: site.currency })
const date = new Intl.DateTimeFormat(site.locale, { timeZone: 'UTC', dateStyle: 'full' })
const month = new Intl.DateTimeFormat(site.locale, { timeZone: 'UTC', month: 'long', year: 'numeric' })

export const priceLabel = (value: number) => currency.format(value)
export const dateLabel = (day: string) => date.format(new Date(`${day}T12:00:00Z`))
export function monthLabel(day: string) {
  const label = month.format(new Date(`${day}T12:00:00Z`))
  return label.charAt(0).toLocaleUpperCase(site.locale) + label.slice(1)
}
