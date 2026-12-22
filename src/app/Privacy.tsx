import { Link } from 'react-router-dom'
import { Container } from '../components/ui'
import { site } from '../config/site'

export default function Privacy() {
  return <main id="contenido" className="section"><Container className="reading">
    <h1>Privacidad en la demostración</h1>
    <p>{site.demoNotice}</p>
    <h2>Datos de la reserva</h2>
    <p>El formulario solicita nombre, correo y teléfono. Al solicitar un horario, se guardan esos datos de contacto y la reserva temporal en la base de datos privada. Una cookie permite recuperar la reserva desde el mismo navegador. Evita incluir información clínica.</p>
    <h2>Pagos y comunicaciones</h2>
    <p>Culqi procesa el pago de prueba en su propio formulario. {site.brand.name} guarda la confirmación del pago y la referencia de la reserva.</p>
    <Link className="text-link" to="/">Volver al inicio</Link>
  </Container></main>
}
