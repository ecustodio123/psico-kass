# Prueba local de Kafka Pay Lite

Distribución privada de Kafka Pay Lite `34a1ebccff54`. El SHA-256 del archivo
`kafka-pay-lite-34a1ebccff54.tgz` es
`796264125851626bcd61501df9198feadeb938f174df99c3d7d7bb4cf6dd57bf`.
Extraer con `tar -xzf /ruta/al/paquete.tgz -C vendor` si falta en el checkout.
`vendor/kafka-pay-lite/` queda fuera de Git.

En `psico-kass-demo` se registraron las migraciones Lite `20261215031614`
y `20261215031618`, seguidas de la confirmación comercial `20261215031621`.

Con `.dev.vars` apuntando a la configuración privada de Psico Kass,
reiniciar la vista local desde esta rama con:

```sh
npm run build
wrangler pages dev dist --ip 127.0.0.1 --port 43872 --compatibility-date 2026-12-08 --compatibility-flag fetch_redirect_error
```

Abrir `http://127.0.0.1:43872/reservar` y usar datos ficticios y una tarjeta de
prueba de Culqi o los datos Yape DEVS. El origen y el importe están limitados a
esta prueba de S/ 60. El checkout ofrece tarjeta directa, Yape y tarjeta con 3DS.
Yape confirma bajo el criterio provisional de Lite en DEVS, habilitado en la
función comercial por la migración `20261215032613`. El administrador obtiene
el método del registro verificado de Lite.
La cita aparece en Citas y Pagos después de verificar el pago. Si el resultado
es incierto, el horario sigue bloqueado y la misma reserva no permite otro cargo.

## Resultado de la prueba manual del 14 de diciembre de 2026

- **Culqi DEVS:** `GET /v2/charges/{id}` autenticado devolvió HTTP 200.
  El cargo terminado en `HZD6rS` quedó capturado a las 22:19:21 (Lima) por
  S/ 60.00 PEN, con resultado `AUT0000`, importe íntegro, cero devoluciones,
  sin disputa y con `duplicated: false`.
- **Supabase:** la referencia de reserva e intento
  `702d74c8-c190-4da2-9780-fac6aabdc3ea` coincidió con la correlación
  devuelta por Culqi. Lite registró `paid` a las 22:19:22 (Lima).
  La cita del 15 de diciembre a las 09:00 (Lima) figuró como `confirmed`.
- **Duplicados:** el conteo exacto devolvió un pago por referencia, un pago por
  cargo y una cita por clave de idempotencia del comprador.

La verificación usó consultas de solo lectura. La prueba manual fue el único
cargo observado para la reserva y no se publicó ningún despliegue.

## Despliegue manual

Cloudflare Pages Production usa `CHECKOUT_ORIGIN=https://psico-kass.pages.dev`
y la bandera de compatibilidad `fetch_redirect_error`. El checkout mantiene las
llaves Culqi DEVS y valida el origen de cada solicitud. Para volver a la demo
simulada, elegir el despliegue `bca9d008-1cd2-4725-8ca5-9bc0154c14fd` en Pages.
