import { KafkaPayCheckout } from '@kafka-pay/react'
import type { CheckoutMethod, MerchantCheckout } from '@kafka-pay/core'
import '@kafka-pay/react/styles.css'

export default function KafkaCheckout({ checkout, onPay }: {
  checkout: MerchantCheckout
  onPay: (method: CheckoutMethod) => Promise<void>
}) {
  const { discountTotal, additionalChargeTotal } = checkout.summary
  const totalOnly = discountTotal.minorUnits === 0 && additionalChargeTotal.minorUnits === 0
  return <KafkaPayCheckout checkout={checkout} onPay={onPay} className={totalOnly ? 'psico-checkout psico-checkout--total-only' : 'psico-checkout'} labels={{
    heading: 'Pago de la cita',
    available: '',
    pay: 'Confirmar pago',
    ready: '',
    busy: 'Procesando el pago…',
    processing: 'Procesando el pago…',
    unknown: 'Estamos verificando el pago. Podrás continuar cuando conozcamos el resultado.',
    declined: 'El pago fue rechazado. Puedes volver a intentarlo.',
    paid: 'Pago verificado.',
    error: 'El pago no pudo completarse. Revisa su estado antes de volver a intentarlo.',
  }} />
}
