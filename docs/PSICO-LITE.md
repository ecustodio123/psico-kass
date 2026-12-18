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
prueba de Culqi o los datos Yape DEVS. El servidor autoriza el origen y usa el importe guardado
en la reserva. El checkout ofrece Tarjeta y Yape. Tarjeta usa 3DS
automáticamente si Culqi devuelve `REVIEW`.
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

## Pruebas manuales en el dominio principal · 14 de diciembre de 2026

Despliegue `1a7c6ce5-68ff-4f6d-ab45-1d6ae29e48ac`. Los tres GET autenticados
de Culqi devolvieron HTTP 200 y `AUT0000` por S/ 60.00 PEN cada uno. La
correlación de cada cargo coincidió con la referencia de Lite y la cita.
Horas de Lima.

| Prueba | Cargo DEVS (sufijo) | Hora en Culqi | Referencia de reserva e intento | Cita del 15 de diciembre |
| --- | --- | --- | --- | --- |
| Tarjeta | `NDFU2v` | 23:33:42 | `14ced53c-3e27-45c5-bf04-6378e363e6ce` | 11:00 |
| Yape | `BY6pDI` | 23:34:22 | `29aeb91b-0114-4d31-a466-53a995d247a5` | 12:00 |
| Tarjeta con 3DS reportada en la prueba manual | `IHyWW2` | 23:35:25 | `2814e378-0175-4436-99a9-4d2dc4432e68` | 13:00 |

Los cargos de tarjeta mostraron captura íntegra. Yape devolvió una venta
autorizada e íntegra bajo el criterio provisional DEVS de Lite, con
`capture: null`. El GET del último cargo y el registro Lite lo identifican
como tarjeta. La identificación de 3DS proviene de la ejecución manual.

Supabase devolvió un pago `paid` por referencia y por cargo, y una cita
`confirmed` por clave de idempotencia. Los tres cargos eran distintos y
Culqi marcó `duplicated: false` en cada uno. La verificación remota fue de
solo lectura.

## Restaurar desde el respaldo privado

El respaldo `kafka-lite-34a1ebccff54-psico-b40a518` contiene los cuatro
paquetes, su manifiesto SHA-256 y el commit compilable
`b40a5182a4a3103c8ceacd1de5f8713c93ace82d`. Está fuera de Git en
`~/.config/psico-kass/backups/`. La clave se guarda por separado en el Llavero
de macOS, con el nombre **Psico Kass Kafka Pay Lite 34a1ebccff54 b40a518** y la
cuenta `psico-kass-backup`. Si macOS solicita permiso para leerla, autoriza
solo ese acceso. Conserva una copia de recuperación de la clave en un gestor
privado separado del archivo cifrado para poder restaurar en otro equipo.

Desde una copia limpia de Psico Kass, con Node 22 y OpenSSL disponibles:

```sh
git checkout --detach b40a5182a4a3103c8ceacd1de5f8713c93ace82d
umask 077
backup="$HOME/.config/psico-kass/backups/kafka-lite-34a1ebccff54-psico-b40a518"
restauracion="$(mktemp -d)"
(
  set -e
  set -o pipefail
  (cd "$backup" && shasum -a 256 -c SHA256SUMS)
  security find-generic-password -a psico-kass-backup \
    -s 'Psico Kass Kafka Pay Lite 34a1ebccff54 b40a518' -w |
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 \
      -pass stdin -in "$backup/packages.tar.gz.enc" |
    tar -xzf - -C "$restauracion"
  (cd "$restauracion" && shasum -a 256 -c SHA256SUMS)
  test "$(git rev-parse HEAD)" = "$(cat "$restauracion/PSICO-KASS-COMMIT")"
  mkdir -p vendor/kafka-pay/0.5.1
  tar -xzf "$restauracion/kafka-pay-lite-34a1ebccff54.tgz" -C vendor
  cp "$restauracion/"kafka-pay-*-0.5.1.tgz vendor/kafka-pay/0.5.1/
  npm ci
  npm run build
)
```

La clave pasa directamente del Llavero a OpenSSL. La carpeta temporal contiene
copias privadas de los paquetes descifrados y se puede eliminar al terminar.

Verificación: se descifró el respaldo, se cotejó el manifiesto y se ejecutaron
`npm ci` y `npm run build` correctamente en una copia limpia con Node
`22.23.3`.

## Prueba del checkout unificado · 14 de diciembre de 2026

Despliegue `1158121b-1ff9-4262-8a5d-b10211aaab64`, commit `d3fd60a`.
Los dos GET autenticados de Culqi devolvieron HTTP 200, `AUT0000` y una
captura íntegra de S/ 60.00 PEN, sin devoluciones ni disputas. Horas de Lima.

| Prueba manual reportada | Cargo DEVS (sufijo) | Captura | Referencia de reserva e intento | Cita confirmada del 15 de diciembre |
| --- | --- | --- | --- | --- |
| Tarjeta convencional | `3u3ppC` | 23:46:01 | `060a0724-ecf8-4a17-a5c0-2da9aa72bddc` | 18:00 |
| Tarjeta con 3DS | `OxuUum` | 23:46:40 | `8ea3003b-e138-41b1-aef8-9a1e368e9f5d` | 19:00 |

Cada referencia coincidió con la correlación del cargo en Culqi, un pago
`paid` en Lite y una cita `confirmed` en Supabase. Los conteos exactos dieron
un pago por referencia y por cargo, y una cita por clave de idempotencia.
Culqi devolvió `duplicated: false` en ambos cargos. El GET identifica ambos
como tarjeta. La distinción 3DS proviene de la prueba manual.

## Prueba manual 3DS con OTP · 17 de diciembre de 2026

La prueba manual en el dominio publicado completó el desafío 3DS con el OTP
genérico de DEVS confirmado por soporte de Culqi. El GET autenticado del cargo
terminado en `NfKlPz` devolvió HTTP 200 y `AUT0000`. La captura íntegra de
S/ 60.00 PEN fue a las 21:53:46 de Lima, sin devolución ni disputa.
El GET registra una tarjeta. El paso de OTP quedó constatado en la prueba manual.

La correlación de Culqi coincidió con la reserva e intento
`a7ddb510-f886-4e62-a7ba-73568088f9b8`. Lite registró el pago como `paid`
a las 21:53:48. Supabase mostró la cita del 18 de diciembre a las 09:00 de
Lima como `confirmed`. Culqi devolvió `duplicated: false` y Supabase devolvió
un pago por referencia, un pago por cargo y una cita por clave de idempotencia.
