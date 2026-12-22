import { Link } from 'react-router-dom'
import { Container } from '../components/ui'
import type { ComplaintProvider } from '../../shared/complaints'
import { commercialName, commercialPolicy, legalProvider } from '../config/legal'
import { site } from '../config/site'

export function ProviderDetails({ provider = legalProvider }: { provider?: ComplaintProvider }) {
  return <dl className="legal-data">
    <div><dt>Nombre comercial</dt><dd>{commercialName}</dd></div>
    <div><dt>Proveedor</dt><dd>{provider.name || 'Pendiente de confirmar'}</dd></div>
    <div><dt>RUC</dt><dd>{provider.ruc || 'Pendiente de confirmar'}</dd></div>
    <div><dt>Domicilio comercial</dt><dd>{provider.address || 'Pendiente de confirmar'}</dd></div>
    <div><dt>Correo de atención</dt><dd>{provider.email ? <a href={'mailto:' + provider.email}>{provider.email}</a> : 'Pendiente de confirmar'}</dd></div>
  </dl>
}

export function Terms() {
  return <main id="contenido" className="section"><Container className="reading legal-page">
    <h1>Términos y condiciones</h1>
    <h2>Quién presta el servicio</h2>
    <ProviderDetails />
    <p>La atención psicológica está a cargo de {site.professional.name}, {site.professional.registration}.
      El catálogo de reservas indica la modalidad, duración, precio y horarios disponibles para cada servicio.</p>
    <h2>Reservas y pagos en línea</h2>
    <p>Selecciona un servicio y un horario, y revisa los datos y el importe en soles antes de continuar. La reserva temporal
      conserva el horario durante el plazo que muestra el sitio. La cita queda confirmada cuando se verifica el pago y
      aparece la constancia de reserva. Culqi procesa los datos del medio de pago en su formulario.</p>
    <h2>Reprogramación y devoluciones</h2>
    <p>{commercialPolicy.rescheduling}</p>
    <p>Consulta las condiciones en la <Link to="/politica-de-devoluciones">Política de devoluciones</Link>.</p>
    <h2>Privacidad y atención al consumidor</h2>
    <p>Consulta la <Link to="/privacidad">Política de privacidad</Link> para conocer cómo se usan tus datos.
      Puedes presentar una queja o reclamo en el <Link to="/libro-de-reclamaciones">Libro de Reclamaciones</Link>.</p>
  </Container></main>
}

export function RefundPolicy() {
  return <main id="contenido" className="section"><Container className="reading legal-page">
    <h1>Política de devoluciones</h1>
    <h2>Reprogramaciones</h2>
    <p>{commercialPolicy.rescheduling}</p>
    <h2>Cancelaciones</h2>
    <p>{commercialPolicy.cancellation}</p>
    <h2>Inasistencias</h2>
    <p>{commercialPolicy.missedAppointments}</p>
    <h2>Condiciones de devolución</h2>
    <p>{commercialPolicy.refunds}</p>
    <h2>Cómo solicitar atención</h2>
    <p>Para consultar sobre una devolución o un pago, escribe a <a href={'mailto:' + legalProvider.email}>{legalProvider.email}</a> e
      indica tu código de reserva, la fecha y el importe. Usa el <Link to="/libro-de-reclamaciones">Libro de Reclamaciones</Link> si deseas
      presentar formalmente una queja o reclamo.</p>
  </Container></main>
}
