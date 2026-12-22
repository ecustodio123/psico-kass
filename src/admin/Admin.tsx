import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { CalendarDays, CalendarClock, ClipboardList, CreditCard, FileText, House, LogOut, Plus, Search, ArrowRight, X, MessageSquareText } from 'lucide-react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import type { AdminAvailability, AdminBooking, AdminService, AvailabilityException, WeeklyInterval } from '../../shared/admin/types'
import { materialDownloadUrl, type SupportMaterial } from '../../shared/support-material'
import { site } from '../config/site'
import { complaintNumber, type ComplaintRecord, type ComplaintSummary } from '../../shared/complaints'
import { ComplaintSheet } from '../app/ComplaintSheet'
import './admin.css'

const links = [
  { name: 'Inicio', to: '/admin', icon: House },
  { name: 'Citas', to: '/admin/citas', icon: CalendarDays },
  { name: 'Servicios', to: '/admin/servicios', icon: ClipboardList },
  { name: 'Disponibilidad', to: '/admin/disponibilidad', icon: CalendarClock },
  { name: 'Pagos', to: '/admin/pagos', icon: CreditCard },
  { name: 'Material de apoyo', to: '/admin/materiales', icon: FileText },
  { name: 'Reclamaciones', to: '/admin/reclamaciones', icon: MessageSquareText },
]
const messages: Record<string, string> = {
  authentication_required: 'Tu sesión terminó. Ingresa de nuevo.',
  invalid_credentials: 'El correo o la contraseña son incorrectos.',
  admin_required: 'Esta cuenta no tiene acceso al panel.',
  invalid_request: 'Revisa los datos ingresados.',
  invalid_pdf: 'Selecciona un archivo PDF válido.',
  material_too_large: 'El PDF debe pesar como máximo 6 MB.',
  rate_limited: 'Demasiados intentos. Espera unos minutos antes de volver a ingresar.',
  booking_locked: 'La reserva venció o ya inició el checkout. La cita quedó sin cambios.',
  attendance_unavailable: 'La asistencia se registra después del fin de la sesión confirmada.',
  overlap: 'El horario se cruza con otro intervalo o una reserva.',
  service_in_use: 'Hay reservas vigentes o pagos por resolver. El horario y el estado del servicio quedaron sin cambios.',
  slot_unavailable: 'Ese horario ya no está disponible.',
  checkout_price_limit: 'El precio debe coincidir con el vigente en el checkout. Puedes guardar otro precio con el servicio inactivo.',
  not_found: 'No se encontró el registro.',
}
const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' })
const dates = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', dateStyle: 'medium' })
const times = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const clock = (iso: string) => times.format(new Date(iso))
const date = (iso: string) => dates.format(new Date(iso))
const weekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const formValues = (event: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(event.currentTarget))
type Account = { name: string }

class AdminError extends Error {
  constructor(readonly status: number, code: string) {
    super(messages[code] ?? 'El panel no está disponible en este momento.')
  }
}
async function api<T>(path: string, method = 'GET', data?: object, signal?: AbortSignal): Promise<T> {
  const result = await fetch('/api/admin/' + path, {
    method, signal, credentials: 'same-origin', cache: 'no-store',
    ...(data instanceof FormData ? { body: data }
      : data ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : {}),
  })
  if (!result.ok) {
    const error = await result.json().catch(() => ({}))
    throw new AdminError(result.status, error.error)
  }
  return result.json()
}

function useData<T>(path: string) {
  const [state, setState] = useState<{ value?: T; error?: string }>({})
  const [version, refresh] = useState(0)
  const navigate = useNavigate()
  useEffect(() => {
    const controller = new AbortController()
    setState({})
    queueMicrotask(async () => {
      if (controller.signal.aborted) return
      try {
        const value = await api<T>(path, 'GET', undefined, controller.signal)
        if (!controller.signal.aborted) setState({ value })
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof AdminError && [401, 403].includes(error.status)) navigate('/admin/login', { replace: true })
        else setState({ error: error instanceof Error ? error.message : 'No se pudo cargar.' })
      }
    })
    return () => controller.abort()
  }, [path, version, navigate])
  return {
    ...state,
    refresh: () => refresh(value => value + 1),
    update: (change: (value: T) => T) => setState(current =>
      current.value === undefined ? current : { ...current, value: change(current.value) }),
  }
}

function useSave(done: () => void) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const navigate = useNavigate()
  return { busy, message, async save(path: string, method: string, data?: object) {
    setBusy(true)
    setMessage('')
    try {
      await api(path, method, data)
      done()
    } catch (error) {
      if (error instanceof AdminError && [401, 403].includes(error.status)) navigate('/admin/login', { replace: true })
      else setMessage(error instanceof Error ? error.message : 'No se pudo guardar.')
    } finally {
      setBusy(false)
    }
  } }
}

function Brand() {
  return <div className="adm-brand"><span aria-hidden="true">PK</span><div><strong>{site.brand.name}</strong><small>Administración</small></div></div>
}
function Notice({ children }: { children: ReactNode }) {
  return children ? <p className="adm-notice" role="alert">{children}</p> : null
}
function ReadState({ error }: { error?: string }) {
  return error ? <Notice>{error}</Notice> : <p role="status" className="adm-empty">Cargando…</p>
}
function Login({ onLogin }: { onLogin: (account: Account) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const account = await api<Account>('login', 'POST', formValues(event))
      onLogin(account)
      navigate('/admin', { replace: true })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo iniciar sesión.')
    } finally {
      setBusy(false)
    }
  }
  return <main className="adm-login" id="contenido">
    <form className="adm-card adm-login-card" onSubmit={submit}>
      <Brand />
      <h1>Iniciar sesión</h1>
      <p>Ingresa con tu cuenta administrativa.</p>
      <label>Correo electrónico<input name="email" type="email" autoComplete="username" required /></label>
      <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>
      <Notice>{error}</Notice>
      <button className="adm-primary" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
      <Link to="/">Volver a {site.brand.name}</Link>
    </form>
  </main>
}

function Home({ name }: Account) {
  const { value, error } = useData<{ counts: { today: number; upcoming: number }; upcoming: AdminBooking[] }>('home')
  return <>
    <h1>Hola, {name.split(' ')[0]}</h1>
    <p className="adm-intro">Consulta la agenda y gestiona tus próximas sesiones.</p>
    {value ? <>
      <div className="adm-metrics">
        {([{ label: 'Citas de hoy', value: value.counts.today, icon: CalendarDays },
          { label: 'Próximas confirmadas', value: value.counts.upcoming, icon: CalendarClock }]).map(item =>
          <div className="adm-card adm-metric" key={item.label}><item.icon size={20} /><span>{item.label}</span><strong>{item.value}</strong></div>)}
      </div>
      <section className="adm-card adm-section">
        <div className="adm-row"><h2>Próximas sesiones</h2><Link to="/admin/citas">Ver citas <ArrowRight size={15} /></Link></div>
        {value.upcoming.length ? <ul className="adm-upcoming">{value.upcoming.map(item =>
          <li key={item.id}><div><strong>{item.service_name}</strong><small>{item.code}</small></div>
            <span>{date(item.starts_at)} · {clock(item.starts_at)}</span></li>)}</ul> : <p className="adm-empty">Todavía no hay sesiones confirmadas próximas.</p>}
      </section>
    </> : <ReadState error={error} />}
    <div className="adm-shortcuts">{links.slice(1, 4).map(link => <Link className="adm-card" key={link.to} to={link.to}>
      <link.icon size={19} /> Gestionar {link.name.toLowerCase()} <ArrowRight size={16} /></Link>)}</div>
  </>
}

function BookingDetail({ item, close }: { item: AdminBooking; close: () => void }) {
  return <section className="adm-card adm-section" aria-label="Detalle de la cita">
    <div className="adm-row"><h2>Detalle de la cita</h2><button type="button" onClick={close} aria-label="Cerrar detalle"><X size={18} /></button></div>
    <dl className="adm-detail">
      <div><dt>Código de reserva</dt><dd><span title={item.reference}>{item.code}</span></dd></div>
      <div><dt>Servicio</dt><dd>{item.service_name}</dd></div>
      <div><dt>Fecha y hora</dt><dd>{date(item.starts_at)} · {clock(item.starts_at)}</dd></div>
      <div><dt>Duración y pausa</dt><dd>{item.duration_minutes} min + {item.buffer_minutes} min</dd></div>
      <div><dt>Importe</dt><dd>{money.format(item.amount_minor / 100)}</dd></div>
    </dl>
  </section>
}

function Bookings({ payments = false }: { payments?: boolean }) {
  const [query, setQuery] = useState('')
  const [selected, select] = useState<string>()
  const { value, error } = useData<AdminBooking[]>(payments ? 'payments' : 'bookings?' + query)
  const item = value?.find(item => item.id === selected)
  return <>
    <h1>{payments ? 'Pagos' : 'Citas'}</h1>
    <p className="adm-intro">{payments ? 'Consulta los pagos exitosos verificados.' : 'Consulta la agenda de citas confirmadas.'}</p>
    {!payments && <form className="adm-card adm-inline adm-filters" onSubmit={event => {
      event.preventDefault()
      const values = formValues(event)
      setQuery(new URLSearchParams(Object.entries(values).map(([key, value]) => [key, String(value)])).toString())
      select(undefined)
    }} onReset={() => { setQuery(''); select(undefined) }}>
      <label>Código de reserva<input name="search" type="search" placeholder="Buscar por código" maxLength={36} /></label>
      <label>Fecha<input name="day" type="date" /></label>
      <button className="adm-primary"><Search size={16} /> Filtrar</button><button type="reset">Limpiar</button>
    </form>}
    {item && !payments && <BookingDetail key={item.id} item={item} close={() => select(undefined)} />}
    {value ? <div className="adm-card adm-table">
      {value.length ? <table className={payments ? undefined : 'adm-appointments-table'}><thead><tr>
        <th>Reserva</th><th>{payments ? 'Fecha del registro' : 'Fecha de cita'}</th>
        <th>Importe</th>
        {payments ? <><th>Método</th><th>Ambiente</th></> : <th>Acciones</th>}
      </tr></thead><tbody>{value.map(row => <tr key={row.id}>
        <td><strong>{row.service_name}</strong><small className="adm-reference" title={row.reference}>{row.code}</small></td>
        <td>{payments && !row.payment_at ? '—' : date(row.payment_at && payments ? row.payment_at : row.starts_at)}
          {!payments && <small>{clock(row.starts_at)} · {row.duration_minutes} min</small>}</td>
        <td>{money.format(row.amount_minor / 100)}</td>
        {payments ? <>
          <td>{row.method === 'card' ? 'Tarjeta' : row.method === 'yape' ? 'Yape' : '—'}</td><td>{row.environment ?? '—'}</td></>
          : <td><button type="button" onClick={() => select(row.id)}>Ver detalle<span className="adm-sr"> de {row.reference}</span></button></td>}
      </tr>)}</tbody></table> : <p className="adm-empty">{payments ? 'No se encontraron pagos.' : 'No se encontraron citas.'}</p>}
    </div> : <ReadState error={error} />}
  </>
}

function ServiceForm({ service, close, refresh }: { service?: AdminService; close: () => void; refresh: () => void }) {
  const { save, busy, message } = useSave(() => { close(); refresh() })
  return <form className="adm-card adm-section" onSubmit={event => {
    event.preventDefault()
    const input = formValues(event)
    const [soles, cents = ''] = String(input.price).split('.')
    void save('services', 'POST', {
      id: service?.id, name: input.name, description: input.description,
      price_minor: Number(soles) * 100 + Number(cents.padEnd(2, '0')), duration_minutes: Number(input.duration),
      buffer_minutes: Number(input.buffer), active: input.active === 'on',
    })
  }}>
    <div className="adm-row"><h2>{service ? 'Editar servicio' : 'Nuevo servicio'}</h2>
      <button type="button" onClick={close} aria-label="Cerrar formulario"><X size={18} /></button></div>
    <div className="adm-fields">
      <label>Nombre<input name="name" defaultValue={service?.name} maxLength={120} required /></label>
      <label>Descripción breve<input name="description" defaultValue={service?.description} maxLength={300} /></label>
      <label>Precio en soles<input name="price" type="number" min=".01" max="9999.99" step=".01"
        defaultValue={service ? service.price_minor / 100 : undefined} required /></label>
      <label>Duración (min)<input name="duration" type="number" min="5" max="480" step="1" defaultValue={service?.duration_minutes} required /></label>
      <label>Pausa entre sesiones (min)<input name="buffer" type="number" min="0" max="180" step="1" defaultValue={service?.buffer_minutes} required /></label>
      <label className="adm-check"><input name="active" type="checkbox" defaultChecked={service?.active ?? false} /> Activar en el calendario público</label>
    </div>
    <p className="adm-caption">El importe se fija al crear la reserva temporal.</p>
    <Notice>{message}</Notice>
    <button className="adm-primary" disabled={busy}>Guardar servicio</button>
  </form>
}

function Services() {
  const { value, error, refresh } = useData<AdminService[]>('services')
  const [edit, setEdit] = useState<string>()
  const service = value?.find(item => item.id === edit)
  return <>
    <div className="adm-row"><h1>Servicios</h1><button className="adm-primary" onClick={() => setEdit('new')}><Plus size={17} /> Nuevo servicio</button></div>
    <p className="adm-intro">Gestiona el catálogo que aparece en el calendario de reservas.</p>
    {edit && <ServiceForm key={edit} service={service} close={() => setEdit(undefined)} refresh={refresh} />}
    {value ? <div className="adm-card adm-table"><table><thead><tr><th>Servicio</th><th>Precio</th><th>Duración</th><th>Pausa</th>
      <th>Estado</th><th>Acciones</th></tr></thead><tbody>{value.map(row => <tr key={row.id}>
        <td><strong>{row.name}</strong>{row.description && <small>{row.description}</small>}</td>
        <td>{money.format(row.price_minor / 100)}</td><td>{row.duration_minutes} min</td><td>{row.buffer_minutes} min</td>
        <td><span className="adm-pill" data-state={row.active ? 'confirmed' : 'expired'}>{row.active ? 'Activo' : 'Inactivo'}</span></td>
        <td><button type="button" onClick={() => setEdit(row.id)}>Editar<span className="adm-sr"> {row.name}</span></button></td>
      </tr>)}</tbody></table></div> : <ReadState error={error} />}
  </>
}

function WeeklyForm({ weekday, serviceId, slots, onSaved }: {
  weekday: number; serviceId: string; slots: WeeklyInterval[]; onSaved: (intervals: WeeklyInterval[]) => void
}) {
  const [intervals, setIntervals] = useState(slots)
  const [saved, setSaved] = useState(false)
  const { save, busy, message } = useSave(() => {
    onSaved(intervals)
    setSaved(true)
  })
  function change(id: string, key: 'opens' | 'closes', value: string) {
    setSaved(false)
    setIntervals(rows => rows.map(row => row.id === id ? { ...row, [key]: value } : row))
  }
  return <form className="adm-weekly-day" onSubmit={event => {
    event.preventDefault()
    void save('weekly', 'POST', { weekday, service_id: serviceId || null, intervals: intervals.map(({ opens, closes }) => ({ opens, closes })) })
  }}>
    <div><h3>{weekdays[weekday - 1]}</h3><small>{intervals.length ? 'Disponible' : 'Sin atención'}</small></div>
    <div className="adm-intervals">{intervals.map((row, index) => <div className="adm-inline" key={row.id}>
      <label><span className="adm-sr">Inicio {weekdays[weekday - 1]} {index + 1}</span><input type="time" required value={row.opens}
        onChange={event => change(row.id, 'opens', event.target.value)} /></label>
      <span>a</span>
      <label><span className="adm-sr">Fin {weekdays[weekday - 1]} {index + 1}</span><input type="text" required
        pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00" placeholder="HH:MM" maxLength={5} size={5} value={row.closes}
        onChange={event => change(row.id, 'closes', event.target.value)} /></label>
      <button type="button" onClick={() => { setSaved(false); setIntervals(rows => rows.filter(item => item.id !== row.id)) }}
        aria-label={'Quitar intervalo ' + (index + 1)}><X size={16} /></button>
    </div>)}
      <Notice>{message}</Notice>{saved && <small role="status">Horario guardado.</small>}
    </div>
    <div className="adm-actions">
      <button type="button" disabled={intervals.length >= 8} onClick={() => { setSaved(false); setIntervals(rows =>
        [...rows, { id: crypto.randomUUID(), weekday, service_id: serviceId || null, opens: '', closes: '' }]) }}><Plus size={15} /> Intervalo</button>
      <button className="adm-primary" disabled={busy}>Guardar<span className="adm-sr"> {weekdays[weekday - 1]}</span></button>
    </div>
  </form>
}

type ServiceOption = Pick<AdminService, 'id' | 'name'>

function ExceptionForm({ item, services, serviceId, serviceAvailability, close, refresh }: {
  item?: AvailabilityException; services: ServiceOption[]; serviceId: string; serviceAvailability: boolean; close: () => void; refresh: () => void
}) {
  const [fullDay, setFullDay] = useState(!item || (item.opens === '00:00' && item.closes === '24:00'))
  const { save, busy, message } = useSave(() => { close(); refresh() })
  return <form className="adm-section" onSubmit={event => {
    event.preventDefault()
    void save('exceptions', 'POST', { id: item?.id, ...formValues(event), fullDay })
  }}>
    <div className="adm-row"><h3>{item ? 'Editar bloqueo' : 'Nuevo bloqueo'}</h3><button type="button" onClick={close} aria-label="Cerrar bloqueo"><X size={18} /></button></div>
    <div className="adm-inline">
      {serviceAvailability && <label>Aplicar bloqueo a<select name="service_id" defaultValue={item ? item.service_id ?? '' : serviceId}>
        <option value="">Todos los servicios</option>
        {services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
      </select></label>}
      <label>Fecha del bloqueo<input name="day" type="date" defaultValue={item?.day} required /></label>
      <label className="adm-check"><input type="checkbox" checked={fullDay} onChange={event => setFullDay(event.target.checked)} /> Todo el día</label>
      {!fullDay && <>
        <label>Inicio<input name="opens" type="time" defaultValue={item?.opens} required /></label>
        <label>Fin<input name="closes" type="text" pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00"
          placeholder="HH:MM" maxLength={5} size={5} defaultValue={item?.closes} required /></label>
      </>}
      <label>Motivo<input name="reason" maxLength={160} defaultValue={item?.reason ?? ''} placeholder="Opcional" /></label>
      <button className="adm-primary" disabled={busy}>Guardar bloqueo</button>
    </div>
    <Notice>{message}</Notice>
  </form>
}

function Availability() {
  const { value, error, refresh, update } = useData<AdminAvailability>('availability')
  const [serviceId, setServiceId] = useState('')
  const services = value?.services ?? []
  const [editing, setEditing] = useState<string>()
  const [deleting, setDeleting] = useState<string>()
  const { save, busy, message } = useSave(() => { setDeleting(undefined); refresh() })
  return <>
    <h1>Disponibilidad</h1>
    <p className="adm-intro">Horario de Lima (UTC−5). Los cambios se reflejan en el calendario de reservas.</p>
    {value ? <>
      <section className="adm-card adm-section">
        <h2>Horario semanal</h2>
        {value.serviceAvailability ? <div className="adm-inline">
          <label>Asignar horario a<select value={serviceId} onChange={event => setServiceId(event.target.value)}>
            <option value="">Todos los servicios (general)</option>
            {services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
          </select></label>
        </div> : <p className="adm-caption">El horario general está disponible. La configuración por servicio requiere la migración de Supabase.</p>}
        {serviceId && <p className="adm-caption">
          Al guardar intervalos propios, la semana del servicio reemplaza el horario general. Los días sin intervalos quedan cerrados.
          Para volver al horario general, quita todos los intervalos propios.
        </p>}
        {weekdays.map((day, index) => <WeeklyForm key={JSON.stringify([serviceId, day])} weekday={index + 1}
          serviceId={serviceId}
          slots={value.weekly.filter(row => row.weekday === index + 1 && (row.service_id ?? '') === serviceId)}
          onSaved={intervals => update(current => ({
            ...current,
            weekly: [...current.weekly.filter(row =>
              row.weekday !== index + 1 || (row.service_id ?? '') !== serviceId), ...intervals],
          }))} />)}
      </section>
      <section className="adm-card adm-section">
        <div className="adm-row"><h2>Bloqueos y excepciones</h2>
          <button className="adm-primary" onClick={() => setEditing('new')}><Plus size={17} /> Nuevo bloqueo</button></div>
        <p className="adm-caption">Los bloqueos conservan las citas confirmadas. Aquí verás si coinciden con algún bloqueo.</p>
        {editing && <ExceptionForm key={editing} item={value.exceptions.find(row => row.id === editing)}
          services={services} serviceId={serviceId} serviceAvailability={value.serviceAvailability === true} close={() => setEditing(undefined)} refresh={refresh} />}
        {value.exceptions.length ? <div className="adm-table"><table><thead><tr><th>Fecha</th><th>Horario</th><th>Servicio</th><th>Motivo</th><th>Citas confirmadas</th><th>Acciones</th></tr></thead>
          <tbody>{value.exceptions.map(row => <tr key={row.id}><td>{row.day}</td>
            <td>{row.opens === '00:00' && row.closes === '24:00' ? 'Todo el día' : row.opens + ' a ' + row.closes}</td>
            <td>{row.service_id ? services.find(service => service.id === row.service_id)?.name ?? row.service_id : 'Todos los servicios'}</td>
            <td>{row.reason || '—'}</td><td>{row.affected ? <span className="adm-pill">{row.affected === 1 ? '1 cita coincide' : row.affected + ' citas coinciden'}</span> : 'Ninguna'}</td>
            <td><div className="adm-actions"><button onClick={() => setEditing(row.id)}>Editar</button>
              {deleting === row.id
                ? <button className="adm-danger" disabled={busy} onClick={() => save('exceptions/' + row.id, 'DELETE')}>Confirmar eliminación</button>
                : <button onClick={() => setDeleting(row.id)}>Eliminar</button>}</div></td></tr>)}</tbody></table></div>
          : <p className="adm-empty">No hay bloqueos registrados.</p>}
        <Notice>{message}</Notice>
      </section>
    </> : <ReadState error={error} />}
  </>
}

function Materials() {
  const { value, error, refresh } = useData<SupportMaterial[]>('materiales')
  const form = useRef<HTMLFormElement>(null)
  const [published, setPublished] = useState(false)
  const { save, busy, message } = useSave(() => {
    form.current?.reset()
    setPublished(true)
    refresh()
  })

  return <>
    <h1>Material de apoyo</h1>
    <p className="adm-intro">Los PDFs publicados se pueden descargar desde la página de inicio.</p>
    <form ref={form} className="adm-card adm-section" onSubmit={event => {
      event.preventDefault()
      setPublished(false)
      void save('materiales', 'POST', new FormData(event.currentTarget))
    }}>
      <div className="adm-fields">
        <label>Título<input name="title" maxLength={120} required disabled={busy} /></label>
        <label>Descripción breve (opcional)<input name="description" maxLength={400} disabled={busy} /></label>
        <label>Archivo PDF<input type="file" name="file" accept=".pdf,application/pdf" required disabled={busy} /></label>
      </div>
      <p className="adm-caption">Tamaño máximo de 6 MB.</p>
      <button type="submit" className="adm-primary" disabled={busy}>{busy ? 'Subiendo…' : 'Publicar PDF'}</button>
      <Notice>{message}</Notice>
      {published && <p role="status">PDF publicado.</p>}
    </form>
    {value ? <div className="adm-card adm-table">
      {value.length ? <table><thead><tr><th>Título</th><th>Descripción</th><th>Archivo</th></tr></thead>
        <tbody>{value.map(material => <tr key={material.id}>
          <td>{material.title}</td><td>{material.description || '—'}</td>
          <td><a className="text-link" href={materialDownloadUrl(material.id)} aria-label={'Descargar ' + material.title}>Descargar PDF</a></td>
        </tr>)}</tbody></table> : <p className="adm-empty">Aún no hay materiales publicados.</p>}
    </div> : <ReadState error={error} />}
  </>
}

function ComplaintsList() {
  const { value, error } = useData<ComplaintSummary[]>('reclamaciones')
  return <>
    <h1>Reclamaciones</h1>
    {value ? <div className="adm-card adm-table">
      {value.length ? <table><thead><tr><th>Hoja</th><th>Fecha</th><th>Tipo</th><th>Estado</th><th>Acción</th></tr></thead>
        <tbody>{value.map(row => <tr key={row.id}>
          <td>{complaintNumber(row)}</td><td>{date(row.created_at)}</td><td>{row.kind === 'reclamo' ? 'Reclamo' : 'Queja'}</td>
          <td>{row.status === 'pendiente' ? 'Pendiente' : 'Atendido'}</td>
          <td><Link className="text-link" to={'/admin/reclamaciones/' + row.id}>Ver detalle<span className="sr-only"> {complaintNumber(row)}</span></Link></td>
        </tr>)}</tbody></table> : <p className="adm-empty">Aún no hay reclamaciones registradas.</p>}
    </div> : <ReadState error={error} />}
  </>
}

function ComplaintDetail() {
  const { id } = useParams()
  const path = 'reclamaciones/' + encodeURIComponent(id ?? '')
  const { value, error, refresh } = useData<ComplaintRecord>(path)
  const [saved, setSaved] = useState(false)
  const { save, busy, message } = useSave(() => {
    setSaved(true)
    refresh()
  })
  return <>
    <div className="adm-row complaint-print-hide">
      <h1>Reclamaciones</h1>
      <Link className="text-link" to="/admin/reclamaciones">Volver al listado</Link>
    </div>
    {value ? <>
      <div className="adm-card adm-section complaint-admin-sheet">
        <ComplaintSheet receipt={value} admin={value} />
        <div className="complaint-print-hide"><button type="button" onClick={() => window.print()}>Imprimir o guardar como PDF</button></div>
      </div>
      <form className="adm-card adm-section complaint-print-hide" onSubmit={event => {
        event.preventDefault()
        setSaved(false)
        const input = formValues(event)
        void save(path, 'PATCH', { status: input.status, response: input.response, communicated_on: input.communicated_on || null })
      }}>
        <h2>Respuesta y acciones realizadas</h2>
        <p className="adm-caption">Comunica la respuesta por el medio indicado en la hoja y registra la fecha antes de marcarla como atendida.</p>
        <div className="adm-fields">
          <label>Estado<select name="status" defaultValue={value.status}>
            <option value="pendiente">Pendiente</option><option value="atendido">Atendido</option>
          </select></label>
          <label>Fecha de comunicación de la respuesta<input type="date" name="communicated_on"
            defaultValue={value.communicated_on ?? ''} /></label>
          <label>Respuesta o acciones realizadas<textarea name="response" maxLength={4000} rows={5}
            defaultValue={value.response} /></label>
        </div>
        <Notice>{message}</Notice>
        {saved && <p role="status">Cambios guardados.</p>}
        <button className="adm-primary" type="submit" disabled={busy}>Guardar atención</button>
      </form>
    </> : <ReadState error={error} />}
  </>
}

export default function Admin() {
  const [account, setAccount] = useState<Account | null>()
  const [sessionError, setSessionError] = useState('')
  const justSignedIn = useRef(false)
  const location = useLocation()
  const navigate = useNavigate()
  const onLogin = location.pathname === '/admin/login'
  const { save: signOut, busy, message } = useSave(() => {
    setAccount(null)
    navigate('/admin/login', { replace: true })
  })
  useEffect(() => {
    if (onLogin) {
      setAccount(null)
      return
    }
    if (justSignedIn.current) {
      justSignedIn.current = false
      return
    }
    setSessionError('')
    const controller = new AbortController()
    api<Account>('session', 'GET', undefined, controller.signal).then(setAccount).catch(error => {
      if (controller.signal.aborted) return
      if (error instanceof AdminError && [401, 403].includes(error.status)) setAccount(null)
      else setSessionError(error.message)
    })
    return () => controller.abort()
  }, [onLogin])
  useEffect(() => {
    document.title = (links.find(link => link.to === location.pathname)?.name ?? (location.pathname.startsWith('/admin/reclamaciones/') ? 'Reclamaciones' : 'Acceso')) + ` | Administración ${site.brand.name}`
  }, [location.pathname])
  if (onLogin) return <Login onLogin={next => { justSignedIn.current = true; setAccount(next) }} />
  if (sessionError) return <main id="contenido" className="adm-login"><Notice>{sessionError}</Notice></main>
  if (account === null) return <Navigate to="/admin/login" replace />
  if (!account) return <main id="contenido" className="adm-login"><ReadState /></main>
  const page = links.find(link => link.to === location.pathname)
  return <div className="adm-shell">
    <aside className="adm-sidebar"><Brand /><nav aria-label="Administración">{links.map(link =>
      <NavLink key={link.to} to={link.to} end><link.icon size={20} />{link.name}</NavLink>)}</nav>
      <Link className="adm-site-link" to="/">Volver al sitio <ArrowRight size={15} /></Link>
    </aside>
    <div className="adm-workspace">
      <header className="adm-header"><span>{page?.name ?? 'Administración'}</span><div>
        <span className="adm-avatar" aria-hidden="true">{account.name.split(' ').slice(0, 2).map(part => part[0]).join('')}</span>
        <strong>{account.name}</strong><button type="button" disabled={busy} onClick={() => signOut('logout', 'POST')}><LogOut size={16} /> Cerrar sesión</button></div></header>
      <main id="contenido" className="adm-main"><Notice>{message}</Notice><Routes>
        <Route index element={<Home name={account.name} />} />
        <Route path="citas" element={<Bookings />} />
        <Route path="servicios" element={<Services />} />
        <Route path="disponibilidad" element={<Availability />} />
        <Route path="reclamaciones" element={<ComplaintsList />} />
        <Route path="reclamaciones/:id" element={<ComplaintDetail />} />
        <Route path="materiales" element={<Materials />} />
        <Route path="pagos" element={<Bookings key="payments" payments />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes></main>
    </div>
  </div>
}
