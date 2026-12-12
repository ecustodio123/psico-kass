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
    <p>El formulario conserva sus valores temporalmente en la memoria de esta pestaña. La aplicación los elimina cuando finalizas o cancelas el flujo, o cuando recargas la página. Al tomar una reserva temporal, la agenda local guarda una referencia, el identificador de tu sesión de prueba, la franja y su estado. Los datos del formulario permanecen en el navegador. Una cookie de sesión permite recuperar la reserva y consultar su confirmación tras recargar.</p>
    <h2>Pagos y comunicaciones</h2>
    <p>Kafka Pay procesa pagos simulados con Tarjeta MOCK o Yape MOCK. La demostración registra la operación con una referencia y un importe de prueba. No solicita datos bancarios ni envía mensajes o correos. Los enlaces a redes sociales abren servicios externos con sus propias políticas.</p>
    <Link className="text-link" to="/">Volver al inicio</Link>
  </Container></main>
}
