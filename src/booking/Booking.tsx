import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, Info, Monitor, ShieldCheck } from 'lucide-react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button, Card, Container, Dialog, EmptyState, ErrorState, LoadingState, Portrait } from '../components/ui'
import type { CommercialBooking, CommercialService, Professional } from '../../shared/commercial'
import { site } from '../config/site'
import { Calendar } from './Calendar'
import { dateLabel, priceLabel } from './format'
import { emptyContact, validateContact } from './state'
import { useCommercialAvailability, useCommercialBooking } from './useCommercialBooking'
import type { AppointmentSlot, Contact } from './types'
import { AuthForm, InvitationForm, PresenterPanel } from './DemoAccess'
import HostedCheckout from './HostedCheckout'
import { commercial } from './commercial-api'

const DevsCheckout = lazy(() => import('./DevsCheckout'))
const devsMode = import.meta.env.VITE_PSICO_PAYMENT_PROFILE === 'culqi_devs'
const authMode = import.meta.env.VITE_PSICO_BOOKING_PROFILE === 'supabase-auth'
const { professional } = site
const roots = { selection: '/reservar', contact: '/reservar?paso=datos', payment: '/reservar/pago', confirmation: '/reservar/confirmacion' }
const stepLabels = ['Horario', 'Datos', 'Pago', 'Confirmación']
const slotsLabel = { available: '', occupied: 'Ocupado', blocked: 'Bloqueado', elapsed: 'Fuera de plazo' }
const examples = { name: 'Alex Ejemplo', email: 'alex@example.test', phone: '900000000' }

function BookingStepper({ step }: { step: number }) {
  return <ol className="stepper" aria-label="Progreso de la reserva">
    {stepLabels.map((name, index) => <li key={name} aria-current={step === index ? 'step' : undefined} data-done={index < step}>
      <span className="step-number">{index < step ? <Check size={16} aria-label="Completado" /> : index + 1}</span><span>{name}</span>
    </li>)}
  </ol>
}

function Summary({ service, professional: professionalRecord, day, time, booking }: {
  service?: CommercialService; professional?: Professional; day?: string; time?: string; booking?: CommercialBooking
}) {
  const name = booking?.professionalName ?? professionalRecord?.name
  const title = booking?.serviceName ?? service?.name
  const date = booking?.date ?? day
  const start = booking?.time ?? time
  const amount = booking?.amountMinor ?? service?.priceMinor
  return <aside className="booking-summary" aria-label="Resumen de la cita">
    <h2>Tu sesión</h2>
    {name && <div className="summary-professional"><Portrait photo={professional.photos.about} /><div><strong>{name}</strong><small>{professional.title}</small></div></div>}
    {title && amount !== undefined ? <>
      <p className="summary-service">{title}</p>
      <ul className="summary-details">
        <li><CalendarDays size={17} aria-hidden="true" />{date ? dateLabel(date) : 'Selecciona una fecha'}</li>
        <li><Clock3 size={17} aria-hidden="true" />{start ? `${start} (Perú) · ` : ''}{booking?.duration ?? service?.duration} minutos</li>
        <li><Monitor size={17} aria-hidden="true" />{booking?.modality ?? service?.modality}</li>
      </ul>
      <div className="summary-price"><small>Por sesión</small><strong>{priceLabel(amount / 100)}</strong></div>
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
    <input id={field} type={type} value={contact[field]} placeholder={examples[field]} maxLength={field === 'phone' ? 25 : 120} autoComplete="off" required
      aria-invalid={Boolean(error)} aria-describedby={error ? `${field}-error` : undefined} onChange={event => onUpdate({ [field]: event.target.value })} />
    {error && <span className="field-error" id={`${field}-error`}>{error}</span>}
  </div>
}

function ContactForm({ contact, onUpdate, onContinue, onBack, busy }: { contact: Contact; busy: boolean; onUpdate: (values: Partial<Contact>) => void; onContinue: () => void; onBack: () => void }) {
  const [attempted, setAttempted] = useState(false)
  const errors = attempted ? validateContact(contact) : {}

  function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const issues = validateContact(contact)
    const first = Object.keys(issues)[0]
    setAttempted(true)
    if (first) requestAnimationFrame(() => document.getElementById(first)?.focus())
    else onContinue()
  }

  return <Card className="booking-contact"><form noValidate onSubmit={submit} autoComplete="off">
    <h2>Datos de la persona adulta</h2>
    <p className="booking-help">Lo que escribas aquí se conserva solo en esta pestaña.</p>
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
    <label className="consent"><input id="accepted" type="checkbox" checked={contact.accepted} aria-describedby={errors.accepted ? 'accepted-error' : undefined} onChange={event => onUpdate({ accepted: event.target.checked })} />Acepto continuar con datos ficticios.</label>
    {errors.accepted && <span id="accepted-error" className="field-error">{errors.accepted}</span>}
    <div className="form-actions"><Button variant="quiet" disabled={busy} onClick={onBack}><ArrowLeft size={17} aria-hidden="true" />Volver</Button><Button type="submit" disabled={busy}>{busy ? 'Reservando horario…' : 'Revisar y continuar'} <ArrowRight size={17} aria-hidden="true" /></Button></div>
  </form></Card>
}

function HoldStatus({ booking, remaining, recovered }: {
  booking: CommercialBooking; remaining: number; recovered: boolean
}) {
  if (booking.status === 'held') {
    const mm = String(Math.floor(remaining / 60)).padStart(2, '0')
    const ss = String(remaining % 60).padStart(2, '0')
    return <div className="hold-status">
      <Clock3 size={19} aria-hidden="true" />
      <div><p role="status">{recovered ? 'Recuperamos tu reserva temporal.' : 'Tu horario está reservado.'}</p>
        <p>{remaining > 0 ? <>Tiempo restante <strong>{mm}:{ss}</strong></> : 'Comprobando si tu horario sigue reservado…'}</p></div>
    </div>
  }
  if (booking.status === 'expired') return <ErrorState>La reserva temporal venció. {booking.financialBlocked
    ? 'El pago sigue pendiente de verificación. El horario se liberó.'
    : 'El horario volvió a estar disponible si nadie lo tomó.'}</ErrorState>
  if (booking.status === 'paid_pending_resolution') return <p className="hold-status" role="status">{['requested','pending'].includes(booking.refundStatus ?? '')
    ? 'Devolución simulada pendiente de verificación.'
    : 'El pago se confirmó después del vencimiento. El equipo puede revisar el pago y gestionar otro horario.'}</p>
  if (booking.status === 'refunded') return <p className="hold-status" role="status">Devolución simulada completada.</p>
  if (booking.status === 'confirmed') return null
  if (booking.status === 'cancelled') return <p className="hold-status" role="status">Reserva temporal cancelada.</p>
  return <p className="hold-status" role="status">Esta reserva requiere una revisión de su estado.</p>
}

function Checkout({ booking, remaining, recovered, onBack, onUpdate }: {
  booking: CommercialBooking; remaining: number; recovered: boolean; onBack: () => void; onUpdate: (id: string) => Promise<void>
}) {
  return <div className="booking-grid checkout-grid">
    <div className="booking-payment">
      <HoldStatus booking={booking} remaining={remaining} recovered={recovered} />
      {(booking.status === 'held' && (remaining > 0 || booking.financialBlocked)
        || booking.status === 'expired' && booking.financialBlocked) &&
        (devsMode ? <Suspense fallback={<LoadingState>Preparando el pago…</LoadingState>}><DevsCheckout key={booking.id} id={booking.id} /></Suspense>
          : <HostedCheckout key={booking.id} id={booking.id} onUpdate={onUpdate} />)}
      <p className="booking-help payment-note"><ShieldCheck size={17} aria-hidden="true" />El pago simulado se verifica antes de confirmar la cita.</p>
      <div className="form-actions"><Button variant="quiet" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Volver</Button></div>
    </div>
    <Summary booking={booking} />
  </div>
}

export default function Booking() {
  const location = useLocation()
  const staff = location.pathname === '/reservar/equipo'
  const confirmation = location.pathname === roots.confirmation
  const requestedId = confirmation ? new URLSearchParams(location.search).get('reserva') : null
  const agenda = useCommercialBooking(requestedId, staff, authMode)
  const [serviceId, setServiceId] = useState('')
  const [selection, setSelection] = useState({ date: '', time: '' })
  const [contactDraft, setContactDraft] = useState(emptyContact)
  const [cancel, setCancel] = useState(false)
  const [restored, setRestored] = useState(false)
  const { catalog, booking, loading, recovered } = agenda
  const navigate = useNavigate()
  const payment = location.pathname === roots.payment
  const confirmationLink = booking ? `${roots.confirmation}?reserva=${booking.id}` : roots.confirmation
  const paymentVisible = booking && (['held','paid_pending_resolution','refunded'].includes(booking.status)
    || booking.status === 'expired' && booking.financialBlocked)
  const exit = async (path: string) => {
    try {
      await commercial.logout()
      window.location.assign(path)
    } catch {
      agenda.setError('No pudimos cerrar esta sesión.')
    }
  }
  const contact = location.pathname === roots.selection && new URLSearchParams(location.search).get('paso') === 'datos'
  const service = catalog?.services.find(item => item.id === (serviceId || catalog.services[0]?.id))
  const professional = catalog?.professionals.find(item => item.id === service?.professionalId)
  const { availability, error: availabilityError, refresh } = useCommercialAvailability(service)
  const slots = availability?.slots ?? []
  const daySlots = selection.date ? slots.filter(slot => slot.date === selection.date) : []
  const canSelect = (day: string) => slots.some(slot => slot.date === day && slot.status === 'available')
  const validSelection = daySlots.some(slot => slot.time === selection.time && slot.status === 'available')

  useEffect(() => {
    if (booking?.status === 'confirmed' || !agenda.role) setContactDraft(emptyContact)
  }, [booking?.status, agenda.role])

  useEffect(() => {
    if (loading || restored || !catalog) return
    setRestored(true)
    if (!confirmation && recovered && booking?.status === 'held') navigate(roots.payment, { replace: true })
  }, [loading, restored, catalog, confirmation, recovered, booking?.status, navigate])

  if (!staff && catalog && !loading) {
    if (payment && booking?.status === 'confirmed') return <Navigate to={confirmationLink} replace />
    if ((confirmation && booking?.status !== 'confirmed') || (payment && !paymentVisible) || (contact && !selection.time)) {
      return <Navigate to={roots.selection} replace />
    }
  }

  async function goToReview() {
    if (!service) return
    if (booking?.status === 'held') {
      navigate(roots.payment)
      return
    }
    const result = await agenda.hold({ serviceId: service.id, professionalId: service.professionalId, ...selection })
    if (result.ok) navigate(roots.payment)
    if (result.conflict) {
      setSelection(current => ({ ...current, time: '' }))
      refresh()
      navigate(roots.selection, { replace: true })
    }
  }

  function backFromPayment() {
    if (selection.time && booking?.status === 'held') navigate(roots.contact)
    else navigate(roots.selection)
  }

  async function cancelBooking() {
    if (booking?.status === 'held' && !await agenda.cancel()) return
    setCancel(false)
    setContactDraft(emptyContact)
    setSelection({ date: '', time: '' })
    refresh()
    navigate(booking ? roots.selection : '/', { replace: true })
  }

  const step = confirmation ? 3 : payment ? 2 : contact ? 1 : 0
  const titles = ['Agenda tu sesión', 'Completa tus datos', 'Revisa y paga tu cita', 'Tu cita está confirmada']
  let view: ReactNode

  if (loading) {
    view = <LoadingState>Cargando la agenda…</LoadingState>
  } else if (authMode && agenda.needsInvite) {
    view = <AuthForm onLogin={() => agenda.load()} />
  } else if (staff) {
    if (agenda.role === 'presenter') view = <PresenterPanel devs={devsMode} />
    else if (agenda.needsInvite) view = <InvitationForm onRedeem={() => agenda.load()} />
    else view = <Button onClick={() => void agenda.load()}>Volver a intentar</Button>
  } else if (agenda.role === 'presenter') {
    view = <Card><p>Hay una sesión abierta en este navegador.</p>
      <div className="form-actions"><Button onClick={() => void exit(roots.selection)}>Abrir la agenda pública</Button></div></Card>
  } else if (!catalog) {
    view = <Button onClick={() => void agenda.load()}>Volver a cargar la agenda</Button>
  } else if (payment && booking) {
    view = <Checkout booking={booking} remaining={agenda.remaining} recovered={recovered} onBack={backFromPayment} onUpdate={agenda.refreshBooking} />
  } else if (confirmation && booking) {
    view = <div className="booking-grid">
      <Card className="booking-confirmation"><span className="confirmed-icon"><Check size={25} aria-hidden="true" /></span>
        <h2>Reserva completada</h2>
        <p>La cita quedó registrada para la fecha y hora indicadas.</p>
        {booking.confirmationReference && <p className="confirmation-reference"><small>Código de reserva</small>
          <strong>{booking.confirmationReference.slice(0, 8).toUpperCase()}</strong></p>}
        <div className="form-actions"><Button variant="outline" onClick={() => navigate(roots.selection)}>Volver a la agenda</Button></div>
      </Card>
      <Summary booking={booking} />
    </div>
  } else if (contact) {
    view = <div className="booking-grid">
      <ContactForm contact={contactDraft} busy={agenda.busy} onUpdate={values => setContactDraft(current => ({ ...current, ...values }))}
        onContinue={() => void goToReview()} onBack={() => navigate(roots.selection)} />
      <Summary service={service} professional={professional} day={selection.date} time={selection.time} />
    </div>
  } else {
    view = <div className="booking-grid">
      <Card className="selection">
        <h2>Elige una fecha y un horario</h2>
        <p className="booking-zone"><Clock3 size={16} aria-hidden="true" />{site.timeZoneLabel}</p>
        {booking && <HoldStatus booking={booking} remaining={agenda.remaining} recovered={recovered} />}
        {booking?.status === 'confirmed' && <Button variant="quiet" onClick={() => navigate(confirmationLink)}>Ver confirmación de la cita</Button>}
        {paymentVisible && booking?.status !== 'held' && <Button variant="quiet" onClick={() => navigate(roots.payment)}>Ver estado del pago</Button>}
        {booking?.status === 'held' ? <Button onClick={() => navigate(roots.payment)}>Ver reserva temporal</Button> : <>
          {catalog.services.length > 1 && <div className="form-field"><label htmlFor="service">Servicio</label>
            <select id="service" value={service?.id ?? ''} onChange={event => {
              setServiceId(event.target.value); setSelection({ date: '', time: '' })
            }}>{catalog.services.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>}
          {availabilityError && <ErrorState>{availabilityError} <Button variant="quiet" onClick={refresh}>Reintentar</Button></ErrorState>}
          {service && !availability && !availabilityError && <LoadingState>Consultando disponibilidad…</LoadingState>}
          {service && availability && <div className="date-layout">
            <Calendar key={service.id} today={availability.today} end={availability.end} selected={selection.date} canSelect={canSelect}
              onSelect={date => { if (date !== selection.date) setSelection({ date, time: '' }) }} />
            <section className="times" aria-label="Horarios">
              <h3>Horarios disponibles</h3>
              {!selection.date && <EmptyState><CalendarDays size={23} aria-hidden="true" />Elige una fecha para consultar los horarios.</EmptyState>}
              {selection.date && <><p className="selected-date" aria-live="polite">{dateLabel(selection.date)}</p>
                {daySlots.length ? <div className="time-grid">{daySlots.map(slot => <TimeSlot key={slot.time} slot={slot}
                  selected={selection.time === slot.time} onSelect={() => setSelection({ date: selection.date, time: slot.time })} />)}</div>
                  : <EmptyState>Elige otra fecha para consultar sus horarios.</EmptyState>}</>}
            </section>
          </div>}
          {!service && <EmptyState>No hay servicios disponibles.</EmptyState>}
        </>}
      </Card>
      <div className="summary-column">
        <Summary service={service} professional={professional} day={selection.date} time={selection.time} />
        {booking?.status !== 'held' && <Button className="booking-next" disabled={!validSelection || Boolean(availabilityError)} onClick={() => {
          agenda.setError(''); navigate(roots.contact)
        }}>Continuar <ArrowRight size={17} aria-hidden="true" /></Button>}
      </div>
    </div>
  }

  return <main id="contenido" className="booking-page"><Container>
    <div className="booking-heading"><h1>{staff ? 'Acceso del equipo' : titles[step]}</h1>
      {!staff && <p className="booking-disclaimer"><Info size={16} aria-hidden="true" />Demostración. Usa datos ficticios. No se realizarán cobros.</p>}</div>
    {!staff && agenda.role === 'buyer' && <BookingStepper step={step} />}
    {(staff && agenda.role === 'presenter' || authMode && !staff && agenda.role === 'buyer') &&
      <div className="session-actions"><Button variant="quiet" onClick={() => void exit(staff ? '/reservar/equipo' : roots.selection)}>Cerrar sesión</Button></div>}
    {agenda.error && <ErrorState>{agenda.error}</ErrorState>}
    {view}
    {!staff && catalog && !confirmation && (booking?.status === 'held' || contact || selection.date) && <Button className="cancel-button" variant="quiet"
      disabled={agenda.busy || (booking?.status === 'held' && booking.financialBlocked)} onClick={() => setCancel(true)}>{booking?.status === 'held' ? 'Cancelar reserva temporal' : 'Cancelar demostración'}</Button>}
    {cancel && <Dialog title={booking?.status === 'held' ? '¿Cancelar la reserva temporal?' : '¿Cancelar la demostración?'} onClose={() => {
      if (!agenda.busy) setCancel(false)
    }}>
      <p>{booking?.status === 'held' ? 'El horario quedará libre y se eliminarán los datos ficticios del formulario.' : 'Se eliminarán tu selección y los datos ficticios que hayas escrito.'}</p>
      {agenda.error && <ErrorState>{agenda.error}</ErrorState>}
      <div className="form-actions"><Button variant="outline" disabled={agenda.busy} onClick={() => setCancel(false)}>Seguir reservando</Button>
        <Button disabled={agenda.busy} onClick={() => void cancelBooking()}>Cancelar reserva</Button></div>
    </Dialog>}
  </Container></main>
}
