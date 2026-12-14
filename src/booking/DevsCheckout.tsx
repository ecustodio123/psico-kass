import { useMemo } from 'react'
import { KafkaPayCommercialCheckout } from '@kafka-pay/react'
import { createCulqiDevsCheckout } from '@kafka-pay/provider-culqi/browser'
import '@kafka-pay/react/styles.css'

export default function DevsCheckout({ id }: { id: string }) {
  const client = useMemo(() => createCulqiDevsCheckout({
    endpoint: '/api/kafka-pay/checkout/' + encodeURIComponent(id),
    title: 'Psico Kass',
  }), [id])

  return <KafkaPayCommercialCheckout client={client} className="psico-checkout"
    labels={{ heading: 'Pago de la cita', instructions: 'Usa una tarjeta de prueba de Culqi.' }}
    theme={{ accent: '#48243f', accentSoft: '#f5edf6', text: '#302830', surface: '#fffdfa',
      border: '#9b8395', radius: '18px', controlRadius: '12px', providerSpacing: '16px',
      fontFamily: 'DM Sans Variable, system-ui, sans-serif' }} />
}
