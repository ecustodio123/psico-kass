# Psico Kass

Demostración comercial de Kafka Tech para presentar el trabajo de Kassandra Carrera y probar una experiencia de reserva online. Incluye una portada editorial, un ejemplo interactivo del modelo ABC de la TREC y un flujo de demostración con calendario, datos de prueba y una muestra de checkout Kafka Pay.

## Ejecución local

Usa Node.js 22.12 o posterior y npm. Copia los dos tarballs privados verificados a `vendor/kafka-pay/` antes de instalar. Consulta la [guía de Kafka Pay](docs/KAFKA-PAY.md).

```sh
npm ci
npm run db:start
npm run api:local
```

En otra terminal, ejecuta `npm run dev -- --host 127.0.0.1 --port 43871 --strictPort` y abre [la agenda local](http://127.0.0.1:43871/reservar). Consulta la [guía de la agenda comercial](docs/AGENDA-COMERCIAL.md) para migraciones, seguridad y comandos de parada.

Para validar y previsualizar la compilación de producción:

```sh
npm run test:backend
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run preview
```

También puedes ejecutar las pruebas de navegador con Chrome instalado mediante `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`.

## Despliegue en Cloudflare Pages

Importa el repositorio y usa la plantilla React (Vite), con `npm run build` como comando de compilación y `dist` como directorio de salida. La versión de Node está indicada en `.nvmrc`. Un despliegue de esta rama requiere que el build reciba ambos artefactos mediante un canal privado aprobado. El checkout de muestra queda excluido de producción. Cloudflare Pages resuelve las rutas de la SPA mediante su [fallback nativo](https://developers.cloudflare.com/pages/configuration/serving-pages/#single-page-application-spa-rendering); conserva la raíz de la compilación sin un `404.html`.

La etiqueta `noindex, nofollow` está activada de forma predeterminada. `robots.txt` permite leer la etiqueta. La privacidad de una demo compartida requiere un mecanismo de control de acceso aparte.

## Estructura

| Ruta | Responsabilidad |
| --- | --- |
| `src/app` | Portada, privacidad y enrutado React. |
| `src/config` | Marca, profesional, fotos, servicios y disponibilidad. |
| `src/content` | Contenido editorial, metodología, preguntas y recursos educativos. |
| `src/components` | Navegación, pie de página y componentes reutilizables. |
| `src/booking` | Calendario, formularios, estado en memoria, cliente de agenda, formulario y checkout visual local. |
| `server`, `supabase/migrations` | API comercial y esquema de PostgreSQL. |
| `src/styles` | Estilos responsive, fuentes locales y tokens. |
| `public` | Fotos optimizadas, licencias y configuración estática de Cloudflare Pages. |

Consulta [CUSTOMIZATION.md](CUSTOMIZATION.md) para adaptar la marca y los horarios sin reescribir el flujo.

## Probar las reservas

La sesión individual de demostración dura 50 minutos, tiene 10 minutos de descanso y cuesta S/ 60.00 como referencia. El calendario ofrece 60 días contando el día actual y exige un mínimo de dos horas de anticipación. PostgreSQL calcula la disponibilidad con la hora de Lima, el horario semanal, las excepciones sintéticas y las reservas activas. La reserva temporal vence a los 10 minutos y puede recuperarse al recargar.

En el formulario puedes usar datos como `María Ejemplo`, `maria@example.test` y `900000000`. En desarrollo por loopback, el checkout muestra Tarjeta MOCK y Yape MOCK. Puedes abrir **Muestras visuales locales** para revisar los estados financieros de prueba. El checkout actual no confirma citas. Los datos de contacto se eliminan al cancelar, salir del flujo o recargar la página.

## Antes de una versión comercial

La demostración guarda reservas temporales en PostgreSQL local con una identidad sintética. Los estados financieros siguen siendo muestras visuales. El precio, la duración, la disponibilidad, la biografía y las áreas de acompañamiento requieren revisión profesional. La colegiatura fue proporcionada para el contenido de la demo y está pendiente de validación. El logotipo tipográfico y los retratos suministrados pueden actualizarse por configuración.

Para operar con pacientes reales se requiere una revisión de los requisitos peruanos aplicables y un backend transaccional. PSICO-4 conectará las órdenes y la confirmación de pagos desde el servidor.
