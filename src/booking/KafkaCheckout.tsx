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
    pay: 'Confirmar pago MOCK',
    busy: 'Procesando pago simulado',
    processing: 'Procesando pago simulado',
    unknown: 'Pago pendiente de verificación. Métodos bloqueados.',
    declined: 'Pago rechazado',
    paid: 'Pago confirmado simulado',
  }} />
}
