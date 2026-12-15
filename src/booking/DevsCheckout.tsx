import { useState } from 'react'
import { KafkaPayLiteCheckout } from '../../vendor/kafka-pay-lite/lite/react'
import '../../vendor/kafka-pay-lite/packages/react/src/checkout.css'

const methods = [
  { mode: 'card', label: 'Tarjeta' },
  { mode: 'yape', label: 'Yape' },
  { mode: '3ds', label: 'Tarjeta con 3DS' },
] as const

export default function DevsCheckout({ id, locked }: { id: string; locked: boolean }) {
  const [mode, setMode] = useState<typeof methods[number]['mode']>('card')

  return <div className="psico-checkout">
    <fieldset className="choice-group" disabled={locked}>
      <legend>Método de pago</legend>
      {methods.map(method => <label key={method.mode}>
        <input type="radio" name="devs-method" checked={mode === method.mode}
          onChange={() => setMode(method.mode)} />
        {method.label}
      </label>)}
    </fieldset>
    <KafkaPayLiteCheckout key={mode}
      endpoint={'/api/commercial/bookings/' + encodeURIComponent(id) + '/checkout?mode=' + mode} title="Psico Kass" mode={mode}
      theme={{ accent: '#48243f', accentSoft: '#f5edf6', text: '#302830', surface: '#fffdfa',
        border: '#9b8395', radius: '18px', controlRadius: '12px', providerSpacing: '16px',
        fontFamily: 'DM Sans Variable, system-ui, sans-serif' }} />
  </div>
}
