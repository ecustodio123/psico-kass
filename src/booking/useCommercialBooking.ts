import { useCallback, useEffect, useRef, useState } from 'react'
import type { Availability, Catalog, CommercialBooking, CommercialService, HoldRequest } from '../../shared/commercial'
import { CommercialError, commercial } from './commercial-api'

const connectionMessage = 'No pudimos conectar con la agenda. Intenta de nuevo.'
const expiredMessage = 'Tu sesión de reserva terminó. Puedes volver a abrir la agenda.'
const limitMessage = 'Hubo demasiadas solicitudes. Espera un momento antes de volver a intentar.'

async function startSession(staff: boolean, auth: boolean) {
  if (staff || auth) return commercial.session()
  // Tabs in the same browser share a cookie. Recheck it inside the lock before issuing a guest session.
  return navigator.locks ? navigator.locks.request('psico-booking-session', commercial.guest) : commercial.guest()
}

export function useCommercialBooking(requestedId: string | null, staff: boolean, auth = false) {
  const [catalog, setCatalog] = useState<Catalog>()
  const [observed, setObserved] = useState<{ booking: CommercialBooking; at: number }>()
  const [error, setError] = useState('')
  const [role, setRole] = useState<'buyer' | 'presenter'>()
  const [needsInvite, setNeedsInvite] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadedId, setLoadedId] = useState<string | null>()
  const [recovered, setRecovered] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(() => performance.now())
  const booking = observed?.booking
  const writePending = useRef(false)
  const holdOperation = useRef<{ payload: string; key: string } | undefined>(undefined)
  const bootRequest = useRef<{
    id: string | null
    staff: boolean
    task: Promise<{ catalog: Catalog | null; latest: CommercialBooking | null; role: 'buyer' | 'presenter' }>
  } | undefined>(undefined)

  function record(next: CommercialBooking) {
    const at = performance.now()
    setObserved({ booking: next, at })
    setTick(at)
  }

  const load = useCallback(async (active: () => boolean = () => true) => {
    setLoading(true)
    setError('')
    if (!bootRequest.current || bootRequest.current.id !== requestedId || bootRequest.current.staff !== staff) {
      const task = (async () => {
        const { role } = await startSession(staff, auth)
        if (staff || role === 'presenter') return { catalog: null, latest: null, role }
        const selection = requestedId ? commercial.booking(encodeURIComponent(requestedId)).catch(error => {
          if (error instanceof CommercialError && ['booking_not_found', 'invalid_request'].includes(error.code)) return null
          throw error
        }) : commercial.latest()
        const [services, professionals, latest] = await Promise.all([commercial.services(), commercial.professionals(), selection])
        return { catalog: { services, professionals }, latest, role }
      })()
      bootRequest.current = { id: requestedId, staff, task }
    }
    const pending = bootRequest.current
    try {
      const response = await pending.task
      if (!active()) return
      setRole(response.role)
      setNeedsInvite(staff && response.role !== 'presenter')
      setCatalog(response.catalog ?? undefined)
      if (response.latest) record(response.latest)
      else setObserved(undefined)
      setRecovered(response.latest?.status === 'held')
    } catch (error) {
      if (!active()) return
      if (error instanceof CommercialError && error.code === 'authentication_required') {
        setRole(undefined)
        setCatalog(undefined)
        setObserved(undefined)
        setNeedsInvite(staff || auth)
        if (!staff && !auth) setError(expiredMessage)
      } else setError(error instanceof CommercialError && error.status === 429 ? limitMessage : connectionMessage)
    } finally {
      if (bootRequest.current === pending) bootRequest.current = undefined
      if (active()) {
        setLoadedId(requestedId)
        setLoading(false)
      }
    }
  }, [requestedId, staff, auth])

  useEffect(() => {
    let active = true
    void load(() => active)
    return () => { active = false }
  }, [load])

  const heldId = booking && (booking.status === 'held' || booking.financialBlocked &&
    !['confirmed','refunded'].includes(booking.status)) ? booking.id : undefined
  useEffect(() => {
    if (!heldId) return
    let active = true
    const countdown = setInterval(() => setTick(performance.now()), 500)
    const poll = setInterval(async () => {
      try {
        const next = await commercial.booking(heldId)
        if (!active || writePending.current) return
        const at = performance.now()
        setObserved(current => current?.booking.id === heldId && current.booking.status !== 'cancelled' && current.booking.status !== 'confirmed' && current.booking.status !== 'refunded' ? { booking: next, at } : current)
        setTick(at)
        setError(message => message === connectionMessage ? '' : message)
      } catch (error) {
        if (!active || writePending.current) return
        if (error instanceof CommercialError && ['booking_not_found', 'authentication_required'].includes(error.code)) {
          setObserved(current => current?.booking.id === heldId ? undefined : current)
          setRecovered(false)
          setRole(undefined)
          setCatalog(undefined)
          setNeedsInvite(auth)
          setError(expiredMessage)
        } else setError(connectionMessage)
      }
    }, 4000)
    return () => { active = false; clearInterval(countdown); clearInterval(poll) }
  }, [heldId, auth])

  const remaining = observed ? Math.max(0, Math.ceil(
    (Date.parse(observed.booking.expiresAt) - Date.parse(observed.booking.serverNow) - Math.max(0, tick - observed.at)) / 1000,
  )) : 0

  async function hold(input: HoldRequest) {
    if (writePending.current) return { ok: false, conflict: false }
    const payload = JSON.stringify(input)
    if (holdOperation.current?.payload !== payload) holdOperation.current = { payload, key: crypto.randomUUID() }
    writePending.current = true
    setBusy(true)
    setError('')
    try {
      const next = await commercial.hold(input, holdOperation.current.key)
      holdOperation.current = undefined
      record(next)
      setRecovered(false)
      return { ok: true, conflict: false }
    } catch (error) {
      const code = error instanceof CommercialError ? error.code : ''
      const conflict = code === 'slot_unavailable'
      if (code === 'active_hold_exists') {
        await load()
        setError('Ya hay un horario reservado en esta sesión.')
      } else if (code === 'authentication_required') {
        setRole(undefined)
        setCatalog(undefined)
        setNeedsInvite(auth)
        setError(expiredMessage)
      } else {
        setError(conflict ? 'Ese horario dejó de estar disponible. Elige otro para continuar.'
          : code === 'booking_rate_limited' ? 'Llegaste al límite temporal de reservas. Vuelve a intentar más tarde.'
          : error instanceof CommercialError && error.status === 429 ? limitMessage : connectionMessage)
      }
      return { ok: false, conflict }
    } finally {
      setBusy(false)
      writePending.current = false
    }
  }

  async function cancel() {
    if (!booking || booking.status !== 'held' || writePending.current) return false
    writePending.current = true
    setBusy(true)
    setError('')
    try {
      record(await commercial.cancel(booking.id))
      setRecovered(false)
      return true
    } catch (error) {
      setError(error instanceof CommercialError && error.code === 'booking_not_cancellable' ? 'El pago aún está en revisión. La reserva no se puede cancelar en este momento.' : connectionMessage)
      return false
    } finally {
      writePending.current = false
      setBusy(false)
    }
  }

  const refreshBooking = useCallback(async (id: string) => {
    try {
      const next = await commercial.booking(id)
      const at = performance.now()
      setObserved(current => current?.booking.id === id && !['confirmed','refunded','cancelled'].includes(current.booking.status)
        ? { booking: next, at } : current)
      setTick(at)
    } catch (error) {
      if (error instanceof CommercialError && error.code === 'authentication_required') {
        setRole(undefined)
        setCatalog(undefined)
        setObserved(undefined)
        setNeedsInvite(auth)
        setError(expiredMessage)
      } else setError(connectionMessage)
    }
  }, [auth])
  return { catalog, role, needsInvite, booking, error, setError, loading: loading || loadedId !== requestedId, recovered, busy, remaining, load, hold, cancel, refreshBooking }
}

export function useCommercialAvailability(service: CommercialService | undefined) {
  const [data, setData] = useState<{ serviceId: string; availability: Availability }>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)
  useEffect(() => {
    if (!service) return
    const selected = service
    let active = true
    async function load() {
      try {
        const availability = await commercial.availability(selected)
        if (active) {
          setData({ serviceId: selected.id, availability })
          setError('')
        }
      } catch {
        if (active) setError(connectionMessage)
      }
    }
    void load()
    const timer = setInterval(load, 30_000)
    return () => { active = false; clearInterval(timer) }
  }, [service, revision])
  return { availability: data?.serviceId === service?.id ? data?.availability : undefined, error, refresh }
}
