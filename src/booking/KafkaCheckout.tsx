import { KafkaPayCheckout } from '@kafka-pay/react'
import type { CheckoutMethod, MerchantCheckout } from '@kafka-pay/core'
import '@kafka-pay/react/styles.css'

export default function KafkaCheckout({ checkout, onPay }: {
  checkout: MerchantCheckout
  onPay: (method: CheckoutMethod) => Promise<void>
}) {
  return <KafkaPayCheckout checkout={checkout} onPay={onPay} className="psico-checkout" labels={{
    heading: 'Pago de demostración',
    card: 'Tarjeta MOCK',
    yape: 'Yape MOCK',
    available: checkout.state === 'ready' || checkout.state === 'declined' ? 'Disponible' : 'Selección bloqueada',
    pay: 'Probar pago local',
    busy: 'Procesando muestra local',
    processing: 'Procesando muestra local',
    unknown: 'Resultado desconocido. Métodos bloqueados.',
    declined: 'Pago rechazado en la muestra local',
    paid: 'Pago confirmado simulado',
  }} />
}
