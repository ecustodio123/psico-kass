# Kafka Pay Lite comercial en PsicologiKass

Cloudflare Pages `psico-kass` y Supabase `gazyuzfdmzckxpatuxcq`. El checkout usa el precio de cada reserva, Tarjeta con 3DS cuando Culqi lo solicita y Yape. La cita solo se confirma con evidencia de Lite para su propia obligación. Los pagos inciertos mantienen el horario bloqueado. Las obligaciones del piloto de S/ 10.04 se conservan en el ledger y no aparecen como citas ni como pagos de citas.

## Compilación

Restaura los paquetes privados que requiere el lockfile según [PSICO-LITE.md](PSICO-LITE.md). Verifica la distribución privada `kafka-pay-lite-psico-kass-live-commercial-f554896e231b.tgz` con SHA-256 `c735e43c969b82940fa84a29d5cdfa3ab2a245fe68476fb5fd5684514a430316` y extrae `kafka-pay-lite/` en `vendor/`. Usa Node 22, `npm ci` y `npm run build`. Conserva el paquete fuera del repositorio.

## Migraciones

En Psico Kass ya se aplicaron la base, 3DS, el soporte LIVE y el alcance de piloto. Esta versión agrega únicamente `20261226133008_lite_verified_yape_live` y `20261226135435_lite_commercial_yape_live`. Ejecuta un dry-run limitado a esas dos versiones si aún faltan. Ambas conservan las filas y los importes.

## Despacho y recuperación

Conserva los bindings Culqi LIVE y Supabase existentes. El binding de producción `PSICO_LIVE_CARD_CHARGES=enabled` habilita el despacho de ambos métodos, incluido `liveYape: true` del lado del servidor. Las rutas de ensayo se retiraron. Para detener nuevos pagos, deshabilita ese binding y publica el mismo código con los demás bindings, o restaura la revisión anterior con despacho cerrado. Conserva las migraciones y el ledger.

El piloto Yape se concilia con `verifyAndRecordLiveYape` de Lite sobre su obligación existente. Esa operación consulta Culqi mediante GET y solo registra un resultado si la evidencia coincide. La simulación del checkout comercial usa respuestas ficticias y comprueba el importe, el bloqueo compartido, la confirmación y el listado administrativo.
