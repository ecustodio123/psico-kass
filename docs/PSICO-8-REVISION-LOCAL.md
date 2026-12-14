# PSICO-8 · Kafka Pay 0.5.0 DEVS

[Abrir la agenda de prueba](http://127.0.0.1:43871/reservar). Elige un horario, usa datos ficticios y abre el pago. El componente y el cliente son los que distribuye Kafka Pay. En loopback, el SDK y el transporte de Culqi usan simulaciones sin red. El formulario real se cargará con las llaves DEVS del proyecto de pruebas, sujeto a aprobación.

## Instalación local

La etiqueta `v0.5.0` apunta a `0f5c174`. El SHA-256 exterior cotejado con el archivo de entrega es `97fb222907b96fe795a68683866d8d6aeedb377973c9e41de957d38e71f743b4`. El Installer validó los 50 artefactos y completó `plan`, `install --local --upgrade` y `doctor`. Instaló paquetes y lockfile, aplicó cinco migraciones en su base separada y verificó roles y RLS, origin y el lector de recuperación. El backend instalado conserva el despacho cerrado.

La agenda y la sesión de Psico Kass se reutilizan. Al autorizar una reserva, la fachada guarda su referencia y los identificadores independientes de instalación, comercio y grupo. El servidor autoriza PEN 6000 y exige que la evidencia coincida con la obligación y su intento antes de confirmar una cita. Una respuesta incierta conserva el bloqueo. El equipo puede consultar la prueba tras cerrar la sesión del comprador y, si llega tarde, reasignar con consentimiento. Las devoluciones DEVS siguen deshabilitadas.

El Installer todavía requiere extraer y verificar el archivo antes de invocarlo. No incorpora la fachada comercial, las rutas de Pages, el estado de la agenda ni el transporte simulado integrado. Sus tarballs salen bajo `vendor/kafka-pay/0.5.0/`, excluido de Git. Se adaptaron la fachada y el consumidor React de Psico Kass. El fixture local monta el handler oficial distribuido en la red del propio Installer; solo ese proceso de prueba admite las respuestas sintéticas. El fixture de navegador se incluye exclusivamente en Vite local.

Para repetir después del Installer, con el entorno local de Psico Kass levantado:

```sh
node scripts/prepare-psico-devs-local.mjs
node --env-file=.env.psico.local --env-file=.psico-local/financial.env \
  --env-file="$HOME/.config/psico-kass/psico-8-local/psico-api.env" server/local.ts
# En otra terminal
VITE_PSICO_PAYMENT_PROFILE=culqi_devs PSICO_LOCAL_CULQI_FIXTURE=1 \
  npm run dev -- --host 127.0.0.1 --port 43871 --strictPort
PSICO_DEVS_E2E=1 PLAYWRIGHT_CHANNEL=chrome npm run test:e2e -- psico-devs.spec.ts
```

## Preflight remoto y publicación

Se confirmaron mediante consultas de solo lectura el proyecto `gazyuzfdmzckxpatuxcq`, TLS 1.3 con SSL Enforcement, los esquemas Hosted Demo y la restricción `demo_attempts_only`. Pages sigue en PSICO-7 deployment `f751b22c-7c52-467b-a2d9-c1541ea13872`. La conexión MCP dedicada no figuraba entre las herramientas de esta sesión. Se usaron el token aislado de Psico Kass y una transacción PostgreSQL explícitamente de solo lectura. [Conexión PostgreSQL en Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres).

1. Obtener aprobación y Project Ref de otro Supabase DEVS bajo Psico Kass. Preparar un perfil CLI dedicado, DSN administrativo del pooler de sesión con `verify-full`, CA si corresponde, permisos de migraciones, funciones y secretos, y las llaves de Culqi **Integración**. Completar el par RSA público si Culqi lo exige.
2. Ejecutar en ese proyecto el `plan`, `apply --dry-run`, `apply` aprobado y `doctor` del Installer. Conservar el despacho cerrado y el ledger Hosted Demo actual. Verificar primero TLS, la configuración de Culqi y el formulario real sin enviar cargos. [Checkout Custom de Culqi](https://docs.culqi.com/es/documentacion/checkout/checkout-custom).
3. Preparar la fachada de Psico Kass con `python3 scripts/prepare-psico-devs-edge.py <release-verificado> <directorio-privado-nuevo>`. Incorporar en esa función los valores del Installer con prefijo `PSICO_DEVS_`: `CHECKOUT_ENDPOINT`, `RECOVERY_ENDPOINT`, `BRIDGE_KEY`, `RECOVERY_BEARER`, `INSTALLATION_ID`, `MERCHANT_ID` y `GROUP_ID`. Mantener el operador fuera de Pages y del navegador. La fachada de Pages puede reutilizar sus dos bindings actuales. El alcance DEVS se prueba antes de publicar la compilación `VITE_PSICO_PAYMENT_PROFILE=culqi_devs`, con las rutas `/api/kafka-pay/*` y `/api/commercial/*` en el origen autorizado. [Rutas de Cloudflare Pages](https://developers.cloudflare.com/pages/functions/routing/).
4. Tras aprobación específica para un cargo de Integración, habilitar y conceder por separado el permiso de una sola orden y sesión, y cerrarlo al finalizar. Conservar el deployment PSICO-7 como rollback de Pages y los historiales de ambos perfiles. Yape, 3DS y producción siguen fuera de alcance.

El operador obtiene la sesión autorizada a partir de la obligación en el ledger DEVS con acceso administrativo y usa el endpoint oficial de permiso. La fachada alojada mantiene esa credencial fuera de su configuración y solo consulta la evidencia. La configuración automática del permiso existe exclusivamente en el fixture local.

## Validación

Pasaron 11 pruebas unitarias, 18 de backend y cuatro recorridos Chromium con el modo DEVS local. Se comprobaron el precio, el rechazo de acceso cruzado, el aislamiento del flujo MOCK, el rechazo de tarjeta, REVIEW, el bloqueo tras una respuesta inconclusa, la recuperación tras recargar y la reasignación consentida después del vencimiento. La lectura del ledger de prueba confirmó un máximo de un intento por orden. Se compilaron las dos rutas de Pages y la Edge de Psico Kass con los artefactos privados.
