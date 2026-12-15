import { KafkaPayLiteCheckout } from '../../vendor/kafka-pay-lite/lite/react'
import '../../vendor/kafka-pay-lite/packages/react/src/checkout.css'

export default function DevsCheckout({ id }: { id: string }) {
  return <div className="psico-checkout"><KafkaPayLiteCheckout
    endpoint={'/api/commercial/bookings/' + encodeURIComponent(id) + '/checkout'} title="Psico Kass" mode="card"
    theme={{ accent: '#48243f', accentSoft: '#f5edf6', text: '#302830', surface: '#fffdfa',
      border: '#9b8395', radius: '18px', controlRadius: '12px', providerSpacing: '16px',
      fontFamily: 'DM Sans Variable, system-ui, sans-serif' }} /></div>
}
