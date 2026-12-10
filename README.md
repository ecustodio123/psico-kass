# Psico Kass

Demostración comercial de Kafka Tech para presentar el trabajo de Kassandra Carrera y probar una experiencia de reserva online. Incluye una portada editorial, un ejemplo interactivo del modelo ABC de la TREC y un flujo de cuatro pasos con calendario, datos de prueba, pago y confirmación.

## Ejecución local

Usa Node.js 22.12 o posterior y npm.

```sh
npm ci
npm run dev
```

Para validar y previsualizar la compilación de producción:

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run preview
```

También puedes ejecutar las pruebas de navegador con Chrome instalado mediante `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`.

## Despliegue en Cloudflare Pages

Importa el repositorio y usa la plantilla React (Vite), con `npm run build` como comando de compilación y `dist` como directorio de salida. La versión de Node está indicada en `.nvmrc`. Para una subida directa, genera `dist` con `npm ci` seguido de `npm run build` y sube su contenido. Cloudflare Pages resuelve las rutas de la SPA mediante su [fallback nativo](https://developers.cloudflare.com/pages/configuration/serving-pages/#single-page-application-spa-rendering); conserva la raíz de la compilación sin un `404.html`.

La etiqueta `noindex, nofollow` está activada de forma predeterminada. `robots.txt` permite leer la etiqueta. La privacidad de una demo compartida requiere un mecanismo de control de acceso aparte.

## Estructura

| Ruta | Responsabilidad |
| --- | --- |
| `src/app` | Portada, privacidad y enrutado React. |
| `src/config` | Marca, profesional, fotos, servicios, disponibilidad y métodos de pago. |
| `src/content` | Contenido editorial, metodología, preguntas y recursos educativos. |
| `src/components` | Navegación, pie de página y componentes reutilizables. |
| `src/booking` | Calendario, formularios, estado en memoria, repositorio y proveedor de pago simulados. |
| `src/styles` | Estilos responsive, fuentes locales y tokens. |
| `public` | Fotos optimizadas, licencias y configuración estática de Cloudflare Pages. |

Consulta [CUSTOMIZATION.md](CUSTOMIZATION.md) para adaptar la marca y los horarios sin reescribir el flujo.

## Probar las reservas

La sesión individual de demostración dura 50 minutos, tiene 10 minutos de descanso y cuesta S/ 60.00 como referencia. El calendario ofrece 60 días contando el día actual y exige un mínimo de dos horas de anticipación. La disponibilidad se calcula con la hora de Lima y combina el horario semanal con excepciones y ocupaciones ficticias deterministas.

En el formulario puedes usar datos como `María Ejemplo`, `maria@example.test` y `900000000`. En la pantalla de pago, abre **Opciones de la simulación** para probar un pago fallido, un reintento o un horario que se ocupa. Una reserva confirmada bloquea el horario durante la navegación de la pestaña. Los datos de contacto se eliminan al terminar, cancelar, salir del flujo o recargar la página.

## Antes de una versión comercial

La aplicación funciona en el navegador. Reservas, pagos y códigos son ficticios. El precio, la duración, la disponibilidad, la biografía y las áreas de acompañamiento requieren revisión profesional. La colegiatura fue proporcionada para el contenido de la demo y está pendiente de validación. El logotipo tipográfico y los retratos suministrados pueden actualizarse por configuración.

Para operar con pacientes reales se requiere una revisión de los requisitos peruanos aplicables y un backend transaccional. El repositorio y el proveedor de pago tienen interfaces propias para futuras integraciones, como persistencia, confirmación de pagos desde el servidor y notificaciones.
