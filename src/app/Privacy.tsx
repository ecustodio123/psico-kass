import { Link } from 'react-router-dom'
import { Container } from '../components/ui'
import { site } from '../config/site'

export default function Privacy() {
  return <main id="contenido" className="section"><Container className="reading">
    <h1>Privacidad en la demostración</h1>
    <p>{site.demoNotice}</p>
    <h2>Datos de prueba</h2>
    <p>El formulario acepta un nombre, un correo y un número ficticios de la persona adulta que realiza la prueba. Usa datos inventados y evita ingresar información personal o clínica real.</p>
    <h2>Uso y conservación</h2>
    <p>Al solicitar un horario se guardan el contacto y la reserva temporal en la base de datos privada. Una cookie permite recuperar esa reserva desde el mismo navegador. Usa únicamente datos ficticios en este entorno de prueba.</p>
    <h2>Pagos y comunicaciones</h2>
    <p>El pago está deshabilitado en este entorno. El formulario no solicita datos bancarios ni envía mensajes o correos.</p>
    <Link className="text-link" to="/">Volver al inicio</Link>
  </Container></main>
}
