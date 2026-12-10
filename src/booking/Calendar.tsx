import { useRef, useState, type KeyboardEvent } from 'react'
import { addMonths, endOfMonth, format, startOfMonth } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../components/ui'
import { calendarDate, dayKey, offsetDay } from './availability'
import { dateLabel, monthLabel } from './format'

const weekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const abbreviations = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do']

interface CalendarProps {
  today: string
  end: string
  selected: string
  canSelect: (day: string) => boolean
  onSelect: (day: string) => void
}

export function Calendar({ today, end, selected, canSelect, onSelect }: CalendarProps) {
  const [focused, setFocused] = useState(selected || today)
  const [month, setMonth] = useState(dayKey(startOfMonth(calendarDate(selected || today))))
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({})
  const monthDate = calendarDate(month)
  const last = endOfMonth(monthDate).getDate()
  const leading = (monthDate.getDay() + 6) % 7
  const days = Array.from({ length: last }, (_, index) => offsetDay(month, index))
  const cells = [...Array<string>(leading).fill(''), ...days]
  while (cells.length % 7) cells.push('')
  const weeks = Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7))
  const prev = dayKey(addMonths(monthDate, -1))
  const next = dayKey(addMonths(monthDate, 1))
  const canGoBack = month > today.slice(0, 7) + '-01'
  const canGoNext = next <= end

  function changeMonth(value: string) {
    setMonth(value)
    setFocused(value < today ? today : value)
  }

  function keydown(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const weekday = (calendarDate(day).getDay() + 6) % 7
    let target: string
    switch (event.key) {
      case 'ArrowLeft': target = offsetDay(day, -1); break
      case 'ArrowRight': target = offsetDay(day, 1); break
      case 'ArrowUp': target = offsetDay(day, -7); break
      case 'ArrowDown': target = offsetDay(day, 7); break
      case 'Home': target = offsetDay(day, -weekday); break
      case 'End': target = offsetDay(day, 6 - weekday); break
      case 'PageUp': target = dayKey(addMonths(calendarDate(day), -1)); break
      case 'PageDown': target = dayKey(addMonths(calendarDate(day), 1)); break
      default: return
    }
    event.preventDefault()
    target = target < today ? today : target > end ? end : target
    setFocused(target)
    setMonth(dayKey(startOfMonth(calendarDate(target))))
    requestAnimationFrame(() => buttons.current[target]?.focus())
  }

  return <div className="calendar">
    <div className="calendar-top">
      <IconButton aria-label="Mes anterior" disabled={!canGoBack} onClick={() => changeMonth(prev)}><ChevronLeft size={19} aria-hidden="true" /></IconButton>
      <h3 aria-live="polite">{monthLabel(month)}</h3>
      <IconButton aria-label="Mes siguiente" disabled={!canGoNext} onClick={() => changeMonth(next)}><ChevronRight size={19} aria-hidden="true" /></IconButton>
    </div>
    <table aria-label={`Calendario de ${monthLabel(month)}`}>
      <thead><tr>{abbreviations.map((label, index) => <th key={label} scope="col"><abbr title={weekdays[index]}>{label}</abbr></th>)}</tr></thead>
      <tbody>{weeks.map((week, index) => <tr key={index}>{week.map((day, cell) => {
        if (!day) return <td key={cell} />
        const available = canSelect(day)
        return <td key={cell}><button type="button" className="calendar-day" aria-disabled={!available}
          aria-label={`${dateLabel(day)}${available ? '' : ', sin disponibilidad'}`} aria-pressed={day === selected}
          aria-current={day === today ? 'date' : undefined} tabIndex={day === focused || (focused < today && day === today) ? 0 : -1}
          ref={node => { buttons.current[day] = node }} onFocus={() => { if (day >= today && day <= end) setFocused(day) }}
          onKeyDown={event => keydown(event, day)} onClick={() => { if (available) onSelect(day) }}>
          {format(calendarDate(day), 'd')}</button></td>
      })}</tr>)}</tbody>
    </table>
    <p className="calendar-key"><span>Hoy</span><span>Sin disponibilidad</span></p>
  </div>
}
