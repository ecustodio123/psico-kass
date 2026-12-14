import { useEffect, useState, type FormEvent } from 'react'
import { Button, Card, ErrorState, LoadingState } from '../components/ui'
import { CommercialError, commercial, type PresenterBooking } from './commercial-api'

export function AuthForm({ onLogin }: { onLogin: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    setBusy(true)
    setError('')
    try {
      await commercial.login(String(values.get('email')), String(values.get('password')))
      form.reset()
      await onLogin()
    } catch (error) {
      setError(error instanceof CommercialError && error.status === 429
        ? 'Espera un momento antes de volver a intentar.'
        : 'No pudimos iniciar sesión. Revisa tus datos y usa una cuenta confirmada.')
    } finally { setBusy(false) }
  }
  return <Card><form onSubmit={submit}>
    <h2>Inicia sesión con tu cuenta de prueba</h2>
    <div className="form-field"><label htmlFor="auth-email">Correo electrónico</label>
      <input id="auth-email" name="email" type="email" autoComplete="username" required /></div>
    <div className="form-field"><label htmlFor="auth-password">Contraseña</label>
      <input id="auth-password" name="password" type="password" autoComplete="current-password" required /></div>
    {error && <ErrorState>{error}</ErrorState>}
    <div className="form-actions"><Button type="submit" disabled={busy}>{busy ? 'Iniciando sesión…' : 'Iniciar sesión'}</Button></div>
  </form></Card>
}

export function InvitationForm({ onRedeem }: { onRedeem: () => Promise<void> }) {
  const [invite, setInvite] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function enter(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await commercial.redeem(invite.trim())
      setInvite('')
      await onRedeem()
    } catch (error) {
      setError(error instanceof CommercialError && error.status < 500
        ? 'La invitación no es válida, ya se usó o venció.' : 'No pudimos iniciar la sesión de demostración.')
    } finally { setBusy(false) }
  }
  return <Card><form onSubmit={enter}>
    <h2>Ingresa con una invitación</h2>
    <p>Usa un código de un solo uso asignado al equipo de la demostración.</p>
    <div className="form-field"><label htmlFor="demo-invite">Invitación de demostración</label>
      <input id="demo-invite" autoComplete="off" value={invite} maxLength={64} required onChange={event => setInvite(event.target.value)} /></div>
    {error && <ErrorState>{error}</ErrorState>}
    <div className="form-actions"><Button type="submit" disabled={busy}>{busy ? 'Validando invitación…' : 'Entrar'}</Button></div>
  </form></Card>
}

const scenarios = [
  ['success','Éxito'],['rejected','Rechazo'],['unknown','Resultado incierto'],
  ['pending','Pendiente'],['lost','Respuesta perdida conciliable'],
]

function PresenterActions({ record, run, busy, devs }: {
  record: PresenterBooking; busy: boolean; devs: boolean; run: (action: string, input?: object) => Promise<void>
}) {
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [consent, setConsent] = useState(false)
  return <Card className="presenter-record">
    <h2>{record.slot}</h2><p><strong>{record.status}</strong> {record.financialBlocked ? '· Pago bloqueado' : ''}
      {record.refundStatus ? ` · Devolución ${record.refundStatus}` : ''}</p>
    <p>Referencia <code>{record.reference}</code></p>
    {!devs && <div className="form-field"><label htmlFor={`scenario-${record.id}`}>Escenario del próximo intento</label>
      <select id={`scenario-${record.id}`} value={record.scenario} disabled={busy || record.financialBlocked || record.status !== 'held'}
        onChange={event => void run('scenario', { scenario: event.target.value })}>
        {scenarios.map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select></div>}
    <div className="presenter-actions">
      <Button variant="outline" disabled={busy} onClick={() => void run('recover')}>Consultar evidencia</Button>
      {(!devs || import.meta.env.DEV) && <Button variant="outline" disabled={busy} onClick={() => void run('reconcile')}>Conciliar en Kafka Pay</Button>}
      {!devs && <Button variant="quiet" disabled={busy} onClick={() => void run('revoke')}>Revocar sesión del comprador</Button>}
    </div>
    {record.status === 'paid_pending_resolution' && <details>
      <summary>Resolver pago tardío</summary>
      <form onSubmit={event => { event.preventDefault(); void run('reassign', { date, time, consent }) }}>
        <div className="form-field"><label htmlFor={`date-${record.id}`}>Nueva fecha en Lima</label>
          <input id={`date-${record.id}`} type="date" required value={date} onChange={event => setDate(event.target.value)} /></div>
        <div className="form-field"><label htmlFor={`time-${record.id}`}>Nueva hora en Lima</label>
          <input id={`time-${record.id}`} type="time" required value={time} onChange={event => setTime(event.target.value)} /></div>
        <label className="consent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />El comprador aceptó el nuevo horario.</label>
        <div className="presenter-actions">
          <Button type="submit" disabled={busy || !consent || Boolean(record.refundStatus)}>Reasignar la cita</Button>
          {!devs && <Button variant="outline" disabled={busy} onClick={() => void run('refund')}>Devolver pago MOCK</Button>}
        </div>
      </form>
    </details>}
  </Card>
}

export function PresenterPanel({ devs = false }: { devs?: boolean }) {
  const [bookings, setBookings] = useState<PresenterBooking[]>()
  const [busy, setBusy] = useState(false)
  const [invite, setInvite] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const load = () => commercial.presenterBookings(devs).then(setBookings)
  useEffect(() => { void load().catch(() => setError('No pudimos consultar las reservas de este grupo.')) }, [])

  async function execute(work: () => Promise<void>) {
    setBusy(true)
    setError('')
    setMessage('')
    try { await work() } catch (error) {
      const code = error instanceof CommercialError ? error.code : ''
      setError(code === 'slot_unavailable' ? 'La nueva franja no está disponible.'
        : code === 'financial_dispatch_locked' ? 'El intento anterior debe resolverse primero.'
        : 'La operación no está disponible para esta reserva o sesión.')
    } finally { setBusy(false) }
  }
  return <section aria-label="Herramientas de presentación">
    <p>{devs ? 'Consulta las reservas de tarjeta de prueba y resuelve confirmaciones tardías.' : 'Los escenarios se aplican en el servidor. Las conciliaciones y devoluciones son simuladas.'}</p>
    <div className="presenter-actions">
      <Button disabled={busy} onClick={() => void execute(async () => setInvite((await commercial.invite()).invite))}>Crear invitación de comprador</Button>
      <Button variant="outline" disabled={busy} onClick={() => void execute(load)}>Actualizar reservas</Button>
    </div>
    {invite && <div className="form-field"><label htmlFor="buyer-invite">Invitación de comprador de un solo uso</label>
      <input id="buyer-invite" readOnly value={invite} onFocus={event => event.target.select()} /></div>}
    {error && <ErrorState>{error}</ErrorState>}
    {message && <p role="status" className="hold-status">{message}</p>}
    {!bookings && !error && <LoadingState>Consultando las reservas del grupo…</LoadingState>}
    {bookings?.length === 0 && <p>Las reservas aparecen al abrir su checkout.</p>}
    {bookings?.map(item => <PresenterActions key={item.id} record={item} busy={busy} devs={devs}
      run={(action, input) => execute(async () => {
        const result = await commercial.presenterAction(item.id, action, input, devs)
        setMessage(result.observation ? `Evidencia: ${result.observation.state}. Reserva: ${result.status}.` : 'Operación completada.')
        await load()
      })} />)}
  </section>
}
