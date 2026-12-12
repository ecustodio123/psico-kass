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
    <p>El formulario conserva sus valores temporalmente en la memoria de esta pestaña. La aplicación los elimina cuando confirmas o cancelas la reserva, cuando termina tu sesión o cuando recargas la página. La agenda registra la franja, su estado y una referencia asociada a una sesión temporal. Una cookie permite recuperar la reserva tras recargar mientras la sesión siga activa. Para limitar el abuso, el servidor cuenta solicitudes con una huella temporal de la dirección de red.</p>
    <h2>Pagos y comunicaciones</h2>
    <p>La demostración simula los pagos con tarjeta o Yape y registra una referencia y un importe de prueba. No solicita datos bancarios ni envía mensajes o correos. Los enlaces a redes sociales abren servicios externos con sus propias políticas.</p>
    <Link className="text-link" to="/">Volver al inicio</Link>
  </Container></main>
}
