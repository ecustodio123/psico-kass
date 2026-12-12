import { useCallback, useEffect, useRef, useState } from 'react'
import type { Availability, Catalog, CommercialBooking, CommercialService, HoldRequest } from '../../shared/commercial'
import { CommercialError, commercial } from './commercial-api'

const connectionMessage = 'No pudimos conectar con la agenda. Intenta de nuevo.'

export function useCommercialBooking() {
  const [catalog, setCatalog] = useState<Catalog>()
  const [observed, setObserved] = useState<{ booking: CommercialBooking; at: number }>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [recovered, setRecovered] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(() => performance.now())
  const booking = observed?.booking
  const writePending = useRef(false)
  const holdOperation = useRef<{ payload: string; key: string } | undefined>(undefined)
  const bootRequest = useRef<Promise<{ catalog: Catalog; latest: CommercialBooking | null }> | undefined>(undefined)

  function record(next: CommercialBooking) {
    const at = performance.now()
    setObserved({ booking: next, at })
    setTick(at)
  }

  const load = useCallback(async (active: () => boolean = () => true) => {
    setLoading(true)
    setError('')
    // Coalesce duplicate initial effects so only one local cookie is issued.
    const pending = bootRequest.current ??= (async () => {
      await commercial.session()
      const [services, professionals, latest] = await Promise.all([commercial.services(), commercial.professionals(), commercial.latest()])
      return { catalog: { services, professionals }, latest }
    })()
    try {
      const response = await pending
      if (!active()) return
      setCatalog(response.catalog)
      if (response.latest) {
        record(response.latest)
        setRecovered(response.latest.status === 'held')
      }
    } catch {
      if (active()) setError(connectionMessage)
    } finally {
      if (bootRequest.current === pending) bootRequest.current = undefined
      if (active()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void load(() => active)
    return () => { active = false }
  }, [load])

  const heldId = booking?.status === 'held' ? booking.id : undefined
  useEffect(() => {
    if (!heldId) return
    let active = true
    const countdown = setInterval(() => setTick(performance.now()), 500)
    const poll = setInterval(async () => {
      try {
        const next = await commercial.booking(heldId)
        if (!active || writePending.current) return
        const at = performance.now()
        setObserved(current => current?.booking.id === heldId && current.booking.status === 'held' ? { booking: next, at } : current)
        setTick(at)
        setError(message => message === connectionMessage ? '' : message)
      } catch (error) {
        if (!active || writePending.current) return
        if (error instanceof CommercialError && ['booking_not_found', 'authentication_required'].includes(error.code)) {
          setObserved(current => current?.booking.id === heldId ? undefined : current)
          setRecovered(false)
          setError('La sesión cambió. Vuelve a cargar la agenda.')
        } else setError(connectionMessage)
      }
    }, 4000)
    return () => { active = false; clearInterval(countdown); clearInterval(poll) }
  }, [heldId])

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
      const conflict = error instanceof CommercialError && error.code === 'slot_unavailable'
      setError(conflict ? 'Ese horario dejó de estar disponible. Elige otro para continuar.' : connectionMessage)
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
    } catch {
      setError(connectionMessage)
      return false
    } finally {
      writePending.current = false
      setBusy(false)
    }
  }

  return { catalog, booking, error, setError, loading, recovered, busy, remaining, load, hold, cancel }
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
