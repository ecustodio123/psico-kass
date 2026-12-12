# PSICO-4 · Integración financiera local

La portada sigue siendo pública. Un comprador invitado puede tomar una reserva con la agenda de Lima, pagar S/ 60.00 con Tarjeta MOCK o Yape MOCK y obtener una referencia persistente. El presentador tiene una sesión independiente y herramientas de invitación, escenario, lectura de evidencia, conciliación, reasignación y devolución. La integración opera con fondos y datos de prueba.

## Distribución e instalación

Kafka Pay 0.4.0 preliminar, API 1, tag `v0.4.0`, commit `17a5b5b32a9bcea91a861bf0608e800060b27eed`. SHA-256 del archivo exterior `dbd9bbfdafbe72013082d8177ad7ac1ac1fc808db862a701b028622c6e02d796`. El verificador valida las 34 huellas y extrae Core, React, ESZIP del checkout y del lector, y las migraciones oficiales Hosted Demo. Git excluye todos esos artefactos.

```sh
npm run demo:prepare -- /ruta/kafka-pay-0.4.0-preliminar-local.tgz
npm ci
npm run demo:start
npm run demo:status
npm run demo:invite
npm run api:local
```

En otra terminal, ejecuta `npm run dev -- --host 127.0.0.1 --port 43871 --strictPort`. [Abrir la agenda local](http://127.0.0.1:43871/reservar). La invitación de presentador queda en `.psico-local/presenter-invite.txt` con permisos 0600. Pégala en el formulario. Para probar al comprador, genera un código desde ese panel y úsalo en otro perfil del navegador. El panel muestra las últimas 50 reservas del grupo que abrieron checkout.

`npm run demo:start` reutiliza la extracción y el volumen existente. `npm run demo:stop` detiene los cuatro contenedores y conserva el volumen. Vite y la API se detienen desde sus propias terminales. Los alias `db:start`, `db:stop` y `db:status` apuntan al entorno integrado.

## Base de datos, sesiones y permisos

PostgreSQL 17 integrado escucha en loopback 55493. El checkout y la recuperación usan dos instancias aisladas de Supabase Edge Runtime. El gateway local 43921 enruta exclusivamente a `merchant-hosted-demo` y `merchant-recovery`. Vite sirve React y reenvía `/api/commercial` a la API local en 43919. El navegador usa rutas del mismo origen.

| Elemento | Función |
| --- | --- |
| `psico_kass` | Conserva el catálogo, las reglas de disponibilidad de Lima, reservas y asignaciones de PSICO-3. Las migraciones PSICO-4 `20261212042234` y `20261212042747` amplían la reserva con vínculo financiero y prueba, agregan intenciones idempotentes y enlazan invitaciones emitidas con sujetos verificados. |
| `kafka_pay`, `kafka_pay_demo`, `kafka_pay_recovery` | Esquemas privados del ledger, sesiones y recuperación. Se instalan en una transacción con las migraciones incluidas en el release Hosted Demo. |
| `psico_kass_runtime`, `psico_kass_engine` | Rol de conexión y rol NOLOGIN para las funciones comerciales con permisos mínimos. Los permisos comerciales quedan separados de los financieros. |
| `psico_kass_finance` | Rol de servidor con operaciones limitadas a las columnas de integración y RLS por sujeto comprador o grupo de presentador. |
| `kafka_pay_demo_runtime`, `kafka_pay_recovery_runtime` | Roles separados para las funciones oficiales. La credencial comercial F.2b está limitada a lecturas del grupo autorizado. |

Hosted Demo emite y revoca sesiones de una hora e invitaciones de un uso de 15 minutos. El servicio verifica `/v1/me` y el vínculo local antes de autorizar cada petición. La cookie local es HttpOnly, SameSite=Strict y tiene alcance `/api/commercial`. El servidor exige loopback y coincidencia de origen en escrituras. Las reservas históricas conservan sus dueños y referencias. Los formularios de prueba viven en memoria del navegador. Kafka Pay recibe un concepto genérico, referencias opacas y el importe en unidades menores.

| Archivo de variables (modo 0600) | Variables |
| --- | --- |
| `.env.psico.local` | `PSICO_ENABLE_LOCAL_DEMO`, `PSICO_HOLD_MINUTES`, `PSICO_DB_PORT`, `PSICO_DB_ADMIN_PASSWORD`, `PSICO_DB_RUNTIME_PASSWORD`. Sobrescritura opcional de API `PSICO_API_PORT` para pruebas. |
| `.psico-local/financial.env` | `PSICO_FINANCE_PASSWORD`, `PSICO_KAFKA_CHECKOUT_PASSWORD`, `PSICO_KAFKA_RECOVERY_PASSWORD`, `KAFKA_DEMO_BRIDGE_KEY`, `PSICO_KAFKA_INSTALLATION`, `PSICO_KAFKA_MERCHANT`, `PSICO_KAFKA_GROUP`, `PSICO_KAFKA_RECOVERY_ID`, `PSICO_KAFKA_RECOVERY_SECRET`. Las guarda el instalador, con identificadores de la instalación local. |
| Compose, solo Edge | `KAFKA_DEMO_PROJECT_REF`, `KAFKA_DEMO_POOLER_HOST`, `KAFKA_DEMO_DATABASE_URL`, `KAFKA_DEMO_ORIGIN`, `KAFKA_DEMO_BRIDGE_KEY`, `KAFKA_RECOVERY_DATABASE_URL`, `KAFKA_RECOVERY_INSTALLATION_ID`. |

Vigencia inicial de recuperación de 30 días. Para renovar, emite una nueva credencial bajo el mismo grupo con la función oficial de administración y actualiza el identificador y secreto del proceso comercial. Mantén las variables de servidor fuera de `VITE_*` y de cualquier paquete o log.

## Flujo, reintentos y carreras

- PostgreSQL congela el importe, la moneda y la referencia por reserva. La creación de orden se recupera por referencia F.2b y usa la misma autorización idempotente si se repite. Una expiración concurrente puede dejar una orden sin cargo. Un nuevo despacho exige la asignación vigente.
- Cada intento fija las claves de interacción y despacho, el medio, el escenario y la versión de la asignación. No hay transacción abierta durante solicitudes HTTP. La cancelación y el despacho usan el mismo bloqueo por profesional. El primer paso que obtiene el bloqueo decide si queda vigente para el otro.
- El rechazo exige un checkout declinado y F.2b `not_paid` para el intento correlacionado. Un estado pendiente o incierto bloquea ambos medios. El vencimiento libera la franja manteniendo la obligación. Si se interrumpe el proceso tras registrar el despacho y antes de que Edge reciba la operación, puede faltar evidencia. Conserva el bloqueo y requiere revisión del presentador.
- F.2b usa `GET /functions/v1/merchant-recovery/v1/obligations/{reference}/confirmation` con una credencial de servidor. Comprueba instalación, comercio, grupo, dominio, simulación, referencia, orden, intento, importe, moneda y prueba. Solo aplica una captura elegible sin devoluciones y con observación reciente. Las consultas concurrentes se agrupan, se reutilizan lecturas breves y se respeta `Retry-After`. El navegador reconsulta un caso bloqueado como máximo ocho veces por montaje.
- La confirmación toma el bloqueo por profesional y valida la versión y vigencia en PostgreSQL. Los índices únicos protegen la referencia de confirmación, la prueba y la orden. Una captura verificada después del vencimiento queda en `paid_pending_resolution` sin recuperar la franja original.
- La reasignación verifica una nueva franja con la misma obligación y exige aceptación del comprador registrada por el presentador. La devolución se autoriza por la sesión oficial del presentador, persiste su clave y bloquea una reasignación concurrente. La prueba histórica se conserva. La reserva confirmada no admite devolución por este flujo.
- La evidencia es una instantánea de otro sistema. La coordinación transaccional evita el doble cumplimiento en Psico Kass. Una intervención privilegiada directamente en Kafka Pay posterior a esa prueba requiere reconciliación operativa. El lector comercial consulta evidencia. El comando de conciliación del presentador ejecuta una operación separada en Kafka Pay.

## Respaldo y recuperación

El origen PG16 quedó detenido con su volumen. El respaldo previo `.psico-local/backup/psico-3.dump` se validó con `pg_restore --list`, SHA-256 y comparación de huellas por tabla antes y después de restaurar en PG17. La coincidencia inicial fue de 1 servicio, 1 profesional, 38 reservas y 38 asignaciones.

Para un respaldo integrado, detén la API durante la ventana, usa `pg_dump -Fc -U supabase_admin -d postgres` dentro del contenedor PostgreSQL y protege el archivo con permisos 0600. Guarda su SHA-256 y prueba `pg_restore --list`. Conserva de forma privada las variables de instalación y los roles necesarios para restaurar. Restaura en un PostgreSQL 17 compatible separado con `pg_restore --single-transaction --exit-on-error`, antes de abrir la API. Comprueba esquema, RLS, conteos, identidades de la instalación y un flujo MOCK. El paquete requiere roles Supabase y Realtime, por eso la migración de PG16 se hizo en una nueva base compatible.

## Preparación para PSICO-5

El build ya produce un frontend estático que utiliza `/api/commercial`. Una instalación posterior necesitará las Edge Functions `merchant-hosted-demo` y `merchant-recovery` del release y una Pages Function para `/api/commercial/*` que aplique las mismas verificaciones de sesión, origen y rol, conserve métodos, cuerpos, idempotencia y `Retry-After`, y mantenga secretos de servidor. Definir la conexión de roles privados por un pooler compatible con el runtime. Validar TLS y CA, el host permitido para el pooler, el dominio exacto y una cookie `Secure`. Confirmar rotación de credenciales, límites y revisión de concurrencia en el destino. Los paquetes Core y React deben llegar al paso de build por distribución privada, con checksum y bloqueo de versiones. La instalación y el despliegue remotos quedan fuera de esta fase.

Referencias de configuración de Supabase. [PostgreSQL desde Edge Functions](https://supabase.com/docs/guides/functions/connect-to-postgres), [conexiones y pooler](https://supabase.com/docs/guides/database/connecting-to-postgres), [changelog de base de datos](https://supabase.com/changelog?tags=database).

### Límites del cierre local

La recuperación F.2b observa el ledger y queda disponible para el presentador aunque la sesión del comprador haya caducado. Si Kafka Pay carece de un intento correlacionable, la conciliación puede dejar el caso incierto. Aplazar el cumplimiento y conservar el bloqueo evita otro cargo. La demostración requiere intervención del presentador para resolver pagos tardíos y carece de un conciliador en segundo plano. La ruta de devolución de la demo cubre la devolución total MOCK de un pago pendiente de resolución comercial.

Las pruebas de pérdida de respuesta descartaron una respuesta real de Edge tras crear una orden y ejercitaron el escenario oficial de pago con respuesta perdida. Para cubrir devoluciones pendientes, la suite preparó ese estado en el ledger sintético porque la ruta pública de devolución de Hosted Demo completa el MOCK inmediatamente. El aislamiento y la validez de TLS, el pooler remoto y la ejecución del backend comercial en hosting requieren validación en la fase remota.
