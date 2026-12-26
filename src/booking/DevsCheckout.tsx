import { useState } from 'react'
import { site } from '../config/site'
import { KafkaPayLiteCheckout } from '../../vendor/kafka-pay-lite/lite/react'
import '../../vendor/kafka-pay-lite/packages/react/src/checkout.css'

const methods = [
  { mode: '3ds', label: 'Tarjeta' },
  { mode: 'yape', label: 'Yape' },
] as const

export function PsicoLiteCheckout({ endpoint, mode, environment }: {
  endpoint: string; mode: '3ds' | 'yape'; environment: 'test' | 'live'
}) {
  return <KafkaPayLiteCheckout endpoint={endpoint} title={site.brand.name} mode={mode} environment={environment}
    theme={{ accent: '#48243f', accentSoft: '#f5edf6', text: '#302830', surface: '#fffdfa',
      border: '#9b8395', radius: '18px', controlRadius: '12px', providerSpacing: '16px',
      fontFamily: 'DM Sans Variable, system-ui, sans-serif' }} />
}

export default function DevsCheckout({ id, locked, environment = 'test' }: {
  id: string; locked: boolean; environment?: 'test' | 'live'
}) {
  const [mode, setMode] = useState<typeof methods[number]['mode']>('3ds')

  return <div className="psico-checkout">
    <fieldset className="choice-group" disabled={locked}>
      <legend>Método de pago</legend>
      {methods.map(method => <label key={method.mode}>
        <input type="radio" name="payment-method" checked={mode === method.mode}
          onChange={() => setMode(method.mode)} />
        {method.label}
      </label>)}
    </fieldset>
    <PsicoLiteCheckout key={mode + environment}
      endpoint={'/api/commercial/bookings/' + encodeURIComponent(id) + '/checkout?mode=' + mode}
      mode={mode} environment={environment} />
  </div>
}
