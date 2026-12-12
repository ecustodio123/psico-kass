import { useCallback, useEffect, useRef, useState } from 'react'
import type { CheckoutMethod, MerchantCheckout } from '@kafka-pay/core'
import { Button, Card, ErrorState, LoadingState } from '../components/ui'
import KafkaCheckout from './KafkaCheckout'
import { CommercialError, commercial, type FinancialCheckout } from './commercial-api'

export default function HostedCheckout({ id, onUpdate }: { id: string; onUpdate: (id: string) => Promise<void> }) {
  const [result, setResult] = useState<FinancialCheckout>()
  const [error, setError] = useState('')
  const operation = useRef<{ method: CheckoutMethod; key: string } | undefined>(undefined)
  const pending = useRef(false)

  const refresh = useCallback(async () => {
    if (pending.current) return
    pending.current = true
    try {
      setResult(await commercial.checkout(id))
      setError('')
      await onUpdate(id)
    } catch (error) {
      setError(error instanceof CommercialError && error.code === 'authentication_required'
        ? 'La sesión terminó. Solicita ayuda al presentador.' : 'No pudimos consultar el pago. Puedes volver a verificar su estado.')
      if (error instanceof CommercialError && error.code === 'authentication_required') await onUpdate(id)
    } finally {
      pending.current = false
    }
  }, [id, onUpdate])

  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    if (!result?.blocked || result.status === 'confirmed') return
    let count = 0
    const timer = setInterval(() => {
      if (++count <= 8) void refresh()
      else clearInterval(timer)
    }, 6500)
    return () => clearInterval(timer)
  }, [result?.blocked, result?.status, refresh])

  async function pay(method: CheckoutMethod) {
    if (operation.current?.method !== method) operation.current = { method, key: crypto.randomUUID() }
    try {
      await commercial.pay(id, method, operation.current.key)
      operation.current = undefined
    } catch (error) {
      if (error instanceof CommercialError && error.code === 'financial_dispatch_locked') {
        setError('Hay una operación pendiente. Verifica su estado antes de volver a intentar.')
      }
      throw error
    } finally {
      await refresh()
    }
  }

  if (!result?.checkout) return error ? <Card><ErrorState>{error}</ErrorState><Button onClick={() => void refresh()}>Volver a verificar</Button></Card>
    : <LoadingState>Preparando el checkout de demostración…</LoadingState>

  const checkout: MerchantCheckout = result.blocked && (result.checkout.state === 'ready' || result.checkout.state === 'declined' ||
    result.checkout.state === 'paid' && result.status !== 'confirmed')
    ? { ...result.checkout, state: 'unknown' } : result.checkout
  return <>
    <KafkaCheckout checkout={checkout} onPay={pay} />
    {error && <ErrorState>{error}</ErrorState>}
    {(result.blocked || error) && <Button variant="quiet" onClick={() => void refresh()}>Verificar estado del pago</Button>}
  </>
}
