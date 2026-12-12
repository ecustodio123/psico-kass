import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { createMoney, type CheckoutMethod, type MerchantCheckout, type MerchantPaymentState } from '@kafka-pay/core'
import KafkaCheckout from './KafkaCheckout'

const zero = createMoney('PEN', 0)
const makeMethods = (amountMinor: number) => (['card', 'yape'] as const).map(method => ({
  method,
  available: true,
  capabilities: {
    method,
    provider: 'mock',
    environment: 'test',
    confirmation: method === 'card' ? 'capture' : 'wallet_settlement',
    interaction: 'simulate_authorization',
    currencies: ['PEN'],
    minimum: amountMinor,
    maximum: amountMinor,
    threeDS: false,
    deferredCapture: false,
    financialCancellation: false,
    subscriptions: false,
    credentialStorage: false,
    refunds: { total: false, partial: false, successive: false, lookup: false, reconcile: false },
  },
} as const)) satisfies MerchantCheckout['methods']

const samples = [
  { state: 'processing', label: 'Procesando' },
  { state: 'declined', label: 'Pago rechazado' },
  { state: 'unknown', label: 'Resultado desconocido' },
  { state: 'paid', label: 'Pago confirmado simulado' },
] as const satisfies ReadonlyArray<{ state: MerchantPaymentState; label: string }>

function CheckoutSample({ initialState, readOnly, amountMinor }: { initialState: MerchantPaymentState; readOnly: boolean; amountMinor: number }) {
  const [state, setState] = useState(initialState)
  const total = createMoney('PEN', amountMinor)
  const summary = { subtotal: total, discountTotal: zero, additionalChargeTotal: zero, total }
  const methods = makeMethods(amountMinor)
  const checkout: MerchantCheckout = {
    orderId: 'psico-kass-local-sample', state, summary,
    methods: readOnly && state === 'declined'
      ? methods.map(({ method }) => ({ method, available: false, reason: 'method_disabled' }))
      : methods,
  }
  async function onPay(_method: CheckoutMethod) {
    if (readOnly) return
    setState('processing')
    await new Promise<void>(resolve => setTimeout(resolve, 900))
    setState('declined')
  }

  return <>
    <KafkaCheckout checkout={checkout} onPay={onPay} />
    <p className="local-checkout-note">Muestra visual local con datos sintéticos. No genera una orden ni confirma una cita.</p>
    {!readOnly && <details className="local-checkout-samples">
      <summary>Muestras visuales locales</summary>
      <ul>{samples.map(({ state, label }) => <li key={state}>
        <Link to={`?vista=${state}`}>{label}</Link>
      </li>)}</ul>
    </details>}
  </>
}

export default function LocalCheckout({ amountMinor }: { amountMinor: number }) {
  const [query] = useSearchParams()
  const sample = samples.find(({ state }) => state === query.get('vista'))
  return <CheckoutSample key={sample?.state ?? 'ready'} initialState={sample?.state ?? 'ready'} readOnly={Boolean(sample)} amountMinor={amountMinor} />
}
