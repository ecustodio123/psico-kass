# PSICO-6 · Aceptación online

- URL canónica [psico-kass.pages.dev](https://psico-kass.pages.dev).
- Cloudflare Pages `psico-kass`, conectado a `ecustodio123/psico-kass`. La rama de producción es `main`. El despliegue manual se hizo con Wrangler 4.173.1 y el token aislado de la cuenta.
- Deployment `af4ff94b-355d-4fc1-b2d2-c5f0f5d5bd2c`. El commit publicado es `d1b86aa`. Los commits de cierre y corrección son `a984ff9`, `36b1bb8` y `d1b86aa`.
- Cloudflare mantiene desactivados los despliegues automáticos de producción. La API reporta previews automáticos en `all`. Tanto el enlace GitHub como los controles de rama conservaron su configuración.
- Supabase `psico-kass-demo`, Project Ref `gazyuzfdmzckxpatuxcq`. El backend se mantuvo en el estado aprobado en PSICO-5B, con sesiones de Hosted Demo por invitación y los medios Tarjeta MOCK y Yape MOCK.

## Resolución de los bloqueos

El proyecto Pages usa fecha de compatibilidad `2026-12-10`. Con esa fecha, `redirect:'error'` provocó un TypeError en el Worker antes de contactar con Supabase. Un diagnóstico equivalente con `redirect:'manual'` sí recibió una respuesta JSON. La fachada usa el modo manual y rechaza las respuestas 3xx antes de reenviar cualquier cabecera. Pages comprobó su binding al recibir `401 authentication_required` de la API con una solicitud sin cookie. [Compatibilidad de redirecciones de Workers](https://developers.cloudflare.com/workers/runtime-apis/request/#redirect-handling)

Chrome rechazó la primera respuesta de inicio de sesión con `InvalidDomain` e `InvalidPrefix`. La fachada había combinado la cookie de sesión con una cookie del gateway de Supabase. La fachada lee las cabeceras individualmente y reenvía solo `__Host-kp-demo` con `Path=/`, `Secure`, `HttpOnly` y `SameSite=Strict`. Las solicitudes a Supabase solo incluyen esa cookie. La sesión del navegador fue verificada en el deployment final. [Cabeceras Set-Cookie en Workers](https://developers.cloudflare.com/workers/runtime-apis/headers/#getall-method)

Los despliegues con fallos y los diagnósticos temporales se retiraron de la URL canónica mediante rollback. La edición de la fachada no requirió rotar el secreto de Production ni cambiar variables de Supabase.

## Verificación local

Se verificaron las 34 huellas de la distribución privada Kafka Pay 0.4.0, la instalación limpia por lockfile, TypeScript, Vite, 11 pruebas unitarias, 17 pruebas del backend comercial y la compilación de Pages Functions. Las rutas del Worker se limitan a `/api/commercial/*`. Los tarballs y las credenciales permanecieron fuera de Git. Los archivos públicos del build se revisaron para detectar valores privados, SQL, artefactos del backend y SDK de Culqi.

## Operación de una demo

1. Desde el checkout con sus dependencias instaladas, ejecuta `node scripts/issue-hosted-presenter.mjs`. El script verifica Project Ref, certificado, TLS y grupo antes de emitir. Usa los archivos privados preparados en PSICO-5B y copia el código al portapapeles. La invitación dura 15 minutos y se usa una vez.
2. Abre [la agenda](https://psico-kass.pages.dev/reservar) y canjea la invitación. Desde el panel del presentador crea otra para el comprador, que puede canjearla en un perfil de navegador independiente.
3. Usa solo datos sintéticos, por ejemplo el correo `demo@example.test`. En el checkout elige Tarjeta MOCK o Yape MOCK. El presentador puede preparar un rechazo o un caso incierto. Cierra ambas sesiones al terminar.

## Rollback y revocación

En Cloudflare, abre Workers & Pages, selecciona `psico-kass` y entra a Deployments. El objetivo comprobado de rollback es `43f537cf-1d30-4d99-860c-7c1bbaac7716`. Usa **Rollback to this deployment** y confirma que la URL canónica vuelva al deployment anterior. Verifica la portada con HTTP 200. El rollback de Pages conserva la base y el historial MOCK para auditoría. [Rollback en Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)

Una vez aceptado este informe y conservado el acceso al panel, revoca el token temporal de Cloudflare. Revoca también el token administrativo temporal de Supabase de PSICO-5B cuando concluya su revisión. La emisión de invitaciones usa la conexión PostgreSQL verificada y las funciones publicadas usan sus credenciales dedicadas. [Tokens de Cloudflare](https://dash.cloudflare.com/profile/api-tokens) · [Tokens de Supabase](https://supabase.com/dashboard/account/tokens)

## Resultado de la aceptación online

**Aceptado.** Se conservó el deployment canónico `af4ff94b-355d-4fc1-b2d2-c5f0f5d5bd2c`. La reanudación usó las referencias de prueba ya creadas. El administrador carece de EXECUTE sobre `psico_kass.booking_view`, por diseño. Los casos pendientes se verificaron con el listado del presentador, la disponibilidad del comprador y lecturas acotadas de las tablas. No se ampliaron privilegios.

| Área | Verificación |
| --- | --- |
| Interfaz y navegación | Portada, calendario y acceso desde desktop, tablet y móvil. Compra con tarjeta desde Chrome. Confirmación persistente tras recargar. Sin datos del formulario en las solicitudes de la API ni llamadas de pago fuera del mismo origen. |
| Agenda y permisos | Importe autorizado de 6000 céntimos PEN, una sola reserva por franja concurrente y separación entre compradores. Invitaciones de un uso, sesiones de comprador y presentador y rechazo de orígenes ajenos. La API del alias de deployment respondió 403. |
| Pago y recuperación | Tarjeta MOCK y Yape MOCK. Solicitudes concurrentes de pago y recuperación repetida mantuvieron un intento efectivo y una confirmación en el caso de Yape. Rechazo definitivo seguido de un reintento autorizado. El pago incierto bloqueó ambos métodos. |
| Vencimiento y resolución | Tres reservas vencieron por su plazo real y las franjas volvieron a estar disponibles. Dos pagos tardíos se conciliaron. Una cita se reasignó tras comprobar consentimiento y el otro pago se devolvió íntegramente. Ambos mantuvieron un intento por orden. |
| Limpieza y auditoría | Cero reservas temporales activas y cero sesiones de prueba activas. Se revocaron las sesiones del lote y sus invitaciones canjeadas quedaron consumidas. Se conservaron **7 reservas de prueba, 6 órdenes, 7 intentos, 5 capturas y 1 devolución total**, todos MOCK. Resultado comercial de las reservas: 4 confirmadas, 1 devuelta, 1 cancelada y 1 vencida con evidencia incierta. |

Los cinco archivos JavaScript y CSS publicados coincidieron por SHA-256 con el build local revisado. Los contenedores y procesos locales de Psico Kass quedaron detenidos con los volúmenes conservados. Esta aceptación cubre exclusivamente Hosted Demo MOCK.

Capturas locales disponibles en `.hallmark/shots/psico-6/`. [Checkout desktop](../.hallmark/shots/psico-6/04-checkout-tarjeta-desktop.png) · [Confirmación desktop](../.hallmark/shots/psico-6/05-confirmacion-desktop.png) · [Rechazo y reintento en móvil](../.hallmark/shots/psico-6/07-rechazo-movil.png).
