import type { ComplaintProvider } from '../../shared/complaints'

export const legalProvider: ComplaintProvider = {
  name: 'Kassandra Edith Carrera Llontop',
  ruc: '10714834270',
  address: 'Jr. Hernando de Soto 216, San Miguel',
  email: 'psicologikass@gmail.com',
}

export const legalProviderReady = Boolean(legalProvider.name.trim() && /^\d{11}$/.test(legalProvider.ruc) &&
  legalProvider.address.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legalProvider.email))

export const commercialName = 'PsicologiKass'

export const commercialPolicy = {
  cancellation: 'Si necesitas cancelar tu cita, avisa a la psicóloga por el correo de atención e indica tu código de reserva. Si PsicologiKass cancela la cita, puedes elegir entre coordinar una nueva fecha o solicitar la devolución del importe pagado.',
  rescheduling: 'Se aceptan reprogramaciones previa coordinación con la psicóloga por el correo de atención.',
  missedAppointments: 'Si no pudiste asistir a tu cita, contacta a la psicóloga para revisar tu caso y coordinar, si corresponde, una nueva fecha.',
  refunds: 'Puedes solicitar una devolución si hubo un cobro duplicado o si el servicio no se prestó por una causa atribuible a PsicologiKass. Las demás solicitudes se evaluarán según las circunstancias de la reserva y los derechos aplicables del consumidor.',
}
