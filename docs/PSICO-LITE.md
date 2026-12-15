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
prueba de Culqi. El origen y el importe están limitados a esta prueba de S/ 60.
La cita aparece en Citas y Pagos después de verificar el pago. Si el resultado
es incierto, el horario sigue bloqueado y la misma reserva no permite otro cargo.
