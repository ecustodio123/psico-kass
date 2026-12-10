import { useEffect, useReducer, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Clock3, CreditCard, Info, LockKeyhole, Monitor } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Badge, Button, Card, Container, Dialog, EmptyState, ErrorState, LoadingState, Portrait, SuccessState } from '../components/ui'
import { paymentMethods, type DemoScenario, type PaymentMethod, type TherapyService } from '../config/booking'
import { site } from '../config/site'
import { Calendar } from './Calendar'
import { horizonEnd, todayInZone } from './availability'
import { dateLabel, priceLabel } from './format'
import { bookingRepository } from './repository'
import { activeServices, bookingReducer, createDraft, validateContact } from './state'
import type { AppointmentSlot, Booking as Receipt, BookingDraft, Contact } from './types'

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

function Summary({ service, day, time, method }: { service?: TherapyService; day?: string; time?: string; method?: string }) {
  return <aside className="booking-summary" aria-label="Resumen de la cita">
    <h2>Tu sesión</h2>
    <div className="summary-professional"><Portrait photo={professional.photos.about} /><div><strong>{professional.shortName}</strong><small>{professional.title}</small></div></div>
    {service ? <>
      <p className="summary-service">{service.name}</p>
      <ul className="summary-details">
        <li><CalendarDays size={17} aria-hidden="true" />{day ? dateLabel(day) : 'Selecciona una fecha'}</li>
        <li><Clock3 size={17} aria-hidden="true" />{time ? `${time} (Perú) · ` : ''}{service.duration} minutos</li>
        <li><Monitor size={17} aria-hidden="true" />{service.modality}</li>
        {method && <li><CreditCard size={17} aria-hidden="true" />{paymentMethods.find(item => item.id === method)?.name ?? method}</li>}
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

function PaymentMethodCard({ item, checked, onChange }: { item: PaymentMethod; checked: boolean; onChange: () => void }) {
  return <label className="payment-method"><span className="payment-mark" aria-hidden="true">{item.mark || <CreditCard size={20} />}</span>
    <span>{item.name}</span><input type="radio" name="method" checked={checked} onChange={onChange} />
  </label>
}

function Checkout({ service, draft, onProcessing, onError, onUnavailable, onSuccess, onBack }: {
  service: TherapyService; draft: BookingDraft; onProcessing: () => void; onError: () => void; onUnavailable: () => void;
  onSuccess: (booking: Receipt) => void; onBack: () => void
}) {
  const [method, setMethod] = useState(paymentMethods[0]?.id ?? '')
  const [scenario, setScenario] = useState<DemoScenario>('success')
  const [pending, setPending] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const resultFocus = useRef<HTMLDivElement>(null)

  useEffect(() => () => operation.current?.abort(), [])
  useEffect(() => { if (draft.paymentStatus === 'failed') resultFocus.current?.focus() }, [draft.paymentStatus])

  async function pay(event: FormEvent) {
    event.preventDefault()
    if (!method || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setPending(true)
    onProcessing()

    try {
      const result = await bookingRepository.reserve({ day: draft.day, time: draft.time, service, method, scenario }, controller.signal)
      if (controller.signal.aborted) return
      switch (result.type) {
        case 'confirmed': onSuccess(result.booking); break
        case 'unavailable': onUnavailable(); break
        case 'failed': setScenario('success'); onError(); break
      }
    } catch {
      if (!controller.signal.aborted) onError()
    } finally {
      if (!controller.signal.aborted) {
        operation.current = null
        setPending(false)
      }
    }
  }
  return <div className="booking-grid">
    <Card><form onSubmit={pay}>
      <h2>Método de pago</h2>
      <p className="demo-notice"><LockKeyhole size={18} aria-hidden="true" />Pago de demostración. No se realizará ningún cobro.</p>
      <fieldset className="payment-list" disabled={pending}><legend className="sr-only">Elige un método de pago simulado</legend>
        {paymentMethods.map(item => <PaymentMethodCard key={item.id} item={item} checked={method === item.id} onChange={() => setMethod(item.id)} />)}
      </fieldset>
      <details className="demo-controls"><summary>Opciones de la simulación</summary>
        <label htmlFor="scenario">Resultado de prueba</label>
        <select id="scenario" value={scenario} disabled={pending} onChange={event => setScenario(event.target.value as DemoScenario)}>
          <option value="success">Pago exitoso</option><option value="decline">Pago fallido</option><option value="unavailable">Horario que se ocupa</option>
        </select>
      </details>
      {pending && <LoadingState>Procesando el pago simulado…</LoadingState>}
      {draft.paymentStatus === 'failed' && <div ref={resultFocus} tabIndex={-1}><ErrorState>El pago simulado falló. Tu selección se conserva y puedes reintentar.</ErrorState></div>}
      <div className="form-actions"><Button variant="quiet" disabled={pending} onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Volver</Button>
        <Button type="submit" disabled={pending || !method}>{draft.paymentStatus === 'failed' ? 'Reintentar pago simulado' : 'Simular pago y confirmar reserva'}<ArrowRight size={17} aria-hidden="true" /></Button></div>
    </form></Card>
    <Summary service={service} day={draft.day} time={draft.time} method={method} />
  </div>
}

function Confirmation({ receipt, onReset }: { receipt: Receipt; onReset: () => void }) {
  return <div className="booking-grid">
    <Card className="confirmation"><div className="confirmation-icon"><Check size={31} aria-hidden="true" /></div>
      <h2>¡Tu reserva de demostración está confirmada!</h2>
      <p>Código de reserva <strong>{receipt.code}</strong></p>
      <SuccessState>Pago simulado exitoso</SuccessState>
      <p>En la versión comercial recibirías por correo las instrucciones para acceder a tu consulta virtual.</p>
      <div className="form-actions"><Link to="/" className="button button--outline">Volver al inicio</Link><Button onClick={onReset}>Realizar otra reserva de prueba</Button></div>
    </Card><Summary service={receipt.service} day={receipt.slot.date} time={receipt.slot.time} method={receipt.method} />
  </div>
}

export default function Booking() {
  const [draft, dispatch] = useReducer(bookingReducer, undefined, createDraft)
  const [receipt, setReceipt] = useState<Receipt>()
  const [cancel, setCancel] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const location = useLocation()
  const navigate = useNavigate()
  const service = activeServices.find(item => item.id === draft.serviceId)
  const payment = location.pathname === roots.payment
  const confirmation = location.pathname === roots.confirmation
  const contact = location.pathname === roots.selection && new URLSearchParams(location.search).get('paso') === 'datos'
  const today = todayInZone(now)
  const slots = (day: string, at = now) => service ? bookingRepository.list(day, service, at) : []
  const availableNow = () => slots(draft.day, new Date()).some(slot => slot.status === 'available' && slot.time === draft.time)
  const canSelect = (day: string) => slots(day).some(slot => slot.status === 'available')

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])

  if (confirmation && !receipt) return <Navigate to={roots.selection} replace />
  if (payment && (!service || draft.status !== 'pending_payment')) {
    return <Navigate to={roots.selection} replace />
  }
  if (contact && (!service || !draft.day || !draft.time)) return <Navigate to={roots.selection} replace />
  if (!payment && !confirmation && location.pathname !== roots.selection) return <Navigate to={roots.selection} replace />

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

  function reset() {
    dispatch({ type: 'reset' })
    setReceipt(undefined)
    setNow(new Date())
    navigate(roots.selection, { replace: true })
  }

  const step = confirmation ? 3 : payment ? 2 : contact ? 1 : 0
  const stepTitles = ['Agenda tu sesión', 'Completa tus datos de prueba', 'Revisa y confirma', 'Reserva confirmada']
  let view: ReactNode

  if (confirmation && receipt) {
    view = <Confirmation receipt={receipt} onReset={reset} />
  } else if (payment && service) {
    view = <Checkout service={service} draft={draft}
      onProcessing={() => dispatch({ type: 'process' })} onError={() => dispatch({ type: 'fail' })} onUnavailable={expire}
      onSuccess={booking => { dispatch({ type: 'complete' }); setReceipt(booking); navigate(roots.confirmation, { replace: true }) }}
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
    {!confirmation && <Button className="cancel-button" variant="quiet" onClick={() => setCancel(true)}>Cancelar demostración</Button>}
    {cancel && <Dialog title="¿Cancelar la demostración?" onClose={() => setCancel(false)}>
      <p>Se eliminarán tu selección y los datos ficticios que hayas escrito.</p>
      <div className="form-actions"><Button variant="outline" onClick={() => setCancel(false)}>Seguir reservando</Button>
        <Button onClick={() => { dispatch({ type: 'cancel' }); setReceipt(undefined); setCancel(false); navigate('/', { replace: true }) }}>Cancelar reserva</Button></div>
    </Dialog>}
  </Container></main>
}
