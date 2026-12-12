import { lazy, Suspense, useEffect, useReducer, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, Info, LockKeyhole, Monitor } from 'lucide-react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Badge, Button, Card, Container, Dialog, EmptyState, ErrorState, LoadingState, Portrait } from '../components/ui'
import type { TherapyService } from '../config/booking'
import { site } from '../config/site'
import { Calendar } from './Calendar'
import { generateSlots, horizonEnd, todayInZone } from './availability'
import { dateLabel, priceLabel } from './format'
import { activeServices, bookingReducer, createDraft, validateContact } from './state'
import type { AppointmentSlot, BookingDraft, Contact } from './types'

const LocalCheckout = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
  ? lazy(() => import('./LocalCheckout'))
  : null

const { professional } = site
const roots = { selection: '/reservar', contact: '/reservar?paso=datos', payment: '/reservar/pago', confirmation: '/reservar/confirmacion' }
const stepLabels = ['Fecha y horario', 'Datos de contacto', 'Pago', 'Confirmación']
const slotsLabel = { available: '', occupied: 'Ocupado', blocked: 'Bloqueado', elapsed: 'Fuera de plazo' }

function BookingStepper({ step }: { step: number }) {
  return <ol className="stepper" aria-label="Progreso de la reserva">
    {stepLabels.map((name, index) => <li key={name} aria-current={step === index ? 'step' : undefined} data-done={index < step}>
      <span className="step-number">{index < step ? <Check size={16} aria-label="Completado" /> : index + 1}</span><span>{name}</span>
    </li>)}
  </ol>
}

function Summary({ service, day, time }: { service?: TherapyService; day?: string; time?: string }) {
  return <aside className="booking-summary" aria-label="Resumen de la cita">
    <h2>Tu sesión</h2>
    <div className="summary-professional"><Portrait photo={professional.photos.about} /><div><strong>{professional.shortName}</strong><small>{professional.title}</small></div></div>
    {service ? <>
      <p className="summary-service">{service.name}</p>
      <ul className="summary-details">
        <li><CalendarDays size={17} aria-hidden="true" />{day ? dateLabel(day) : 'Selecciona una fecha'}</li>
        <li><Clock3 size={17} aria-hidden="true" />{time ? `${time} (Perú) · ` : ''}{service.duration} minutos</li>
        <li><Monitor size={17} aria-hidden="true" />{service.modality}</li>
      </ul>
      <div className="summary-price"><div><small>Costo por sesión</small><strong>{priceLabel(service.price)}</strong></div></div>
    </> : <p>Selecciona un servicio para ver los detalles.</p>}
  </aside>
}

function TimeSlot({ slot, selected, onSelect }: { slot: AppointmentSlot; selected: boolean; onSelect: () => void }) {
  return <button type="button" className="time-slot" disabled={slot.status !== 'available'} aria-pressed={selected} onClick={onSelect}>
    <span>{slot.time}</span>{slot.status !== 'available' && <small>{slotsLabel[slot.status]}</small>}
  </button>
}

function FormField({ field, label, type = 'text', contact, error, onUpdate }: {
  field: 'name' | 'email' | 'phone'; label: string; type?: string; contact: Contact; error?: string; onUpdate: (values: Partial<Contact>) => void
}) {
  return <div className="form-field"><label htmlFor={field}>{label}</label>
    <input id={field} type={type} value={contact[field]} maxLength={field === 'phone' ? 25 : 120} autoComplete="off" required
      aria-invalid={Boolean(error)} aria-describedby={error ? `${field}-error` : undefined} onChange={event => onUpdate({ [field]: event.target.value })} />
    {error && <span className="field-error" id={`${field}-error`}>{error}</span>}
  </div>
}

function ContactForm({ contact, onUpdate, onContinue, onBack }: { contact: Contact; onUpdate: (values: Partial<Contact>) => void; onContinue: () => void; onBack: () => void }) {
  const [attempted, setAttempted] = useState(false)
  const errors = attempted ? validateContact(contact) : {}

  function submit(event: FormEvent) {
    event.preventDefault()
    const issues = validateContact(contact)
    const first = Object.keys(issues)[0]
    setAttempted(true)
    if (first) requestAnimationFrame(() => document.getElementById(first)?.focus())
    else onContinue()
  }

  return <Card><form noValidate onSubmit={submit} autoComplete="off">
    <h2>Datos de la persona adulta</h2>
    <p className="demo-notice"><Info size={19} aria-hidden="true" />Esta es una demostración. Utiliza datos ficticios y evita introducir información personal o clínica real.</p>
    <div className="fields">
      <FormField field="name" label="Nombre completo" contact={contact} error={errors.name} onUpdate={onUpdate} />
      <FormField field="email" type="email" label="Correo electrónico" contact={contact} error={errors.email} onUpdate={onUpdate} />
      <FormField field="phone" type="tel" label="Número de contacto" contact={contact} error={errors.phone} onUpdate={onUpdate} />
    </div>
    <fieldset className="choice-group"><legend>¿Para quién reservas?</legend>
      <label><input id="audience" type="radio" name="audience" value="adult" checked={contact.audience === 'adult'} aria-describedby={errors.audience ? 'audience-error' : undefined} onChange={() => onUpdate({ audience: 'adult' })} />Reservo para mí y soy mayor de edad.</label>
      <label><input type="radio" name="audience" value="guardian" checked={contact.audience === 'guardian'} aria-describedby={errors.audience ? 'audience-error' : undefined} onChange={() => onUpdate({ audience: 'guardian' })} />Soy padre, madre o tutor y solicito una cita para un adolescente.</label>
      {contact.audience === 'guardian' && <p className="muted">Completa únicamente los datos ficticios de la persona adulta responsable.</p>}
      {errors.audience && <span id="audience-error" className="field-error">{errors.audience}</span>}
    </fieldset>
    <label className="consent"><input id="accepted" type="checkbox" checked={contact.accepted} aria-describedby={errors.accepted ? 'accepted-error' : undefined} onChange={event => onUpdate({ accepted: event.target.checked })} />Acepto los terminos y condiciones.</label>
    {errors.accepted && <span id="accepted-error" className="field-error">{errors.accepted}</span>}
    <div className="form-actions"><Button variant="quiet" onClick={onBack}><ArrowLeft size={17} aria-hidden="true" />Volver</Button><Button type="submit">Revisar y continuar <ArrowRight size={17} aria-hidden="true" /></Button></div>
  </form></Card>
}

function Checkout({ service, draft, onBack }: { service: TherapyService; draft: BookingDraft; onBack: () => void }) {
  return <div className="booking-grid">
    <div className="booking-payment">
      <p className="demo-notice"><LockKeyhole size={18} aria-hidden="true" />Entorno de demostración — No se realizan cobros reales.</p>
      {LocalCheckout ? <Suspense fallback={<LoadingState>Cargando muestra local…</LoadingState>}>
        <LocalCheckout />
      </Suspense> : <Card>
        <h2>Pago de demostración</h2>
        <p>El checkout de demostración estará disponible cuando se conecte al backend.</p>
      </Card>}
      <div className="form-actions"><Button variant="quiet" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Volver</Button></div>
    </div>
    <Summary service={service} day={draft.day} time={draft.time} />
  </div>
}

export default function Booking() {
  const [draft, dispatch] = useReducer(bookingReducer, undefined, createDraft)
  const [cancel, setCancel] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [sessionStart] = useState(() => todayInZone(now))
  const location = useLocation()
  const navigate = useNavigate()
  const service = activeServices.find(item => item.id === draft.serviceId)
  const payment = location.pathname === roots.payment
  const contact = location.pathname === roots.selection && new URLSearchParams(location.search).get('paso') === 'datos'
  const today = todayInZone(now)
  const slots = (day: string, at = now) => service ? generateSlots({ day, service, now: at, sessionStart, occupied: [] }) : []
  const availableNow = () => slots(draft.day, new Date()).some(slot => slot.status === 'available' && slot.time === draft.time)
  const canSelect = (day: string) => slots(day).some(slot => slot.status === 'available')

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])

  if (location.pathname === roots.confirmation) return <Navigate to={roots.selection} replace />
  if (payment && (!service || draft.status !== 'pending_payment')) {
    return <Navigate to={roots.selection} replace />
  }
  if (contact && (!service || !draft.day || !draft.time)) return <Navigate to={roots.selection} replace />
  if (!payment && location.pathname !== roots.selection) return <Navigate to={roots.selection} replace />

  function expire() {
    dispatch({ type: 'expire' })
    setNow(new Date())
    navigate(roots.selection, { replace: true })
  }

  function goToContact() {
    if (!availableNow()) { expire(); return }
    dispatch({ type: 'edit' })
    navigate(roots.contact)
  }

  function goToReview() {
    if (!availableNow()) { expire(); return }
    dispatch({ type: 'review' })
    navigate(roots.payment)
  }

  const step = payment ? 2 : contact ? 1 : 0
  const stepTitles = ['Agenda tu sesión', 'Completa tus datos de prueba', 'Revisa tu cita']
  let view: ReactNode

  if (payment && service) {
    view = <Checkout service={service} draft={draft}
      onBack={() => { dispatch({ type: 'edit' }); navigate(roots.contact) }} />
  } else if (contact) {
    view = <div className="booking-grid"><ContactForm contact={draft.contact} onUpdate={values => dispatch({ type: 'contact', contact: { ...draft.contact, ...values } })}
      onContinue={goToReview} onBack={() => navigate(roots.selection)} /><Summary service={service} day={draft.day} time={draft.time} /></div>
  } else {
    const daySlots = draft.day ? slots(draft.day) : []
    view = <div className="booking-grid">
      <Card className="selection">
        <h2>Elige una fecha y un horario</h2>
        <p className="booking-zone"><Clock3 size={16} aria-hidden="true" />{site.timeZoneLabel}</p>
        {activeServices.length > 1 && <div className="form-field"><label htmlFor="service">Servicio</label>
          <select id="service" value={draft.serviceId} onChange={event => dispatch({ type: 'select', values: { serviceId: event.target.value, day: '', time: '' } })}>
            <option value="">Selecciona un servicio</option>{activeServices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></div>}
        {draft.status === 'expired' && <ErrorState>Ese horario dejó de estar disponible. Elige otro para continuar.</ErrorState>}
        {service ? <div className="date-layout">
          <Calendar key={service.id} today={today} end={horizonEnd(today)} selected={draft.day} canSelect={canSelect}
            onSelect={day => { if (day !== draft.day) dispatch({ type: 'select', values: { day, time: '' } }) }} />
          <section className="times" aria-label="Horarios">
            <h3>Horarios</h3>
            {!draft.day && <EmptyState><CalendarDays size={23} aria-hidden="true" />Elige una fecha para consultar los horarios.</EmptyState>}
            {draft.day && <><p className="selected-date" aria-live="polite">{dateLabel(draft.day)}</p>
              {daySlots.length ? <div className="time-grid">{daySlots.map(slot => <TimeSlot key={slot.time} slot={slot} selected={draft.time === slot.time}
                onSelect={() => dispatch({ type: 'select', values: { time: slot.time } })} />)}</div> : <EmptyState>Elige otra fecha para consultar sus horarios.</EmptyState>}</>}
          </section>
        </div> : <EmptyState>{activeServices.length ? 'Selecciona un servicio para consultar sus horarios.' : 'Por ahora no hay servicios disponibles.'}</EmptyState>}
      </Card>
      <div className="summary-column"><Summary service={service} day={draft.day} time={draft.time} />
        <Button className="booking-next" disabled={!daySlots.some(slot => slot.time === draft.time && slot.status === 'available')} onClick={goToContact}>Continuar <ArrowRight size={17} aria-hidden="true" /></Button>
      </div>
    </div>
  }

  return <main id="contenido" className="booking-page"><Container>
    <div className="booking-heading"><Badge>Reserva de demostración</Badge><h1>{stepTitles[step]}</h1><p>Explora el flujo de reserva. Las citas y los pagos son simulados.</p></div>
    <BookingStepper step={step} />
    {view}
    <Button className="cancel-button" variant="quiet" onClick={() => setCancel(true)}>Cancelar demostración</Button>
    {cancel && <Dialog title="¿Cancelar la demostración?" onClose={() => setCancel(false)}>
      <p>Se eliminarán tu selección y los datos ficticios que hayas escrito.</p>
      <div className="form-actions"><Button variant="outline" onClick={() => setCancel(false)}>Seguir reservando</Button>
        <Button onClick={() => { dispatch({ type: 'cancel' }); setCancel(false); navigate('/', { replace: true }) }}>Cancelar reserva</Button></div>
    </Dialog>}
  </Container></main>
}
