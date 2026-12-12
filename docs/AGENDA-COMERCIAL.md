# PSICO-3 · Agenda comercial local

> Documento histórico de PSICO-3. La instalación y la operación actuales están en [Integración financiera local](INTEGRACION-FINANCIERA.md).

Psico Kass conserva la portada, el calendario, el formulario y el resumen. El formulario valida datos de prueba en memoria y envía al servidor únicamente servicio, profesional, fecha y hora. PostgreSQL autoriza el precio, calcula la disponibilidad y conserva la reserva temporal. El checkout Kafka Pay 0.3.0 sigue siendo una muestra visual de desarrollo.

## Iniciar y detener

Requisitos: Node 22.12 o posterior, Docker Compose y los dos tarballs privados de PSICO-2. Instala con `npm ci --ignore-scripts` según la [guía de Kafka Pay](KAFKA-PAY.md).

```sh
npm run db:start
npm run api:local
```

En otra terminal:

```sh
npm run dev -- --host 127.0.0.1 --port 43871 --strictPort
```

Abre [la agenda local](http://127.0.0.1:43871/reservar). Vite reenvía el prefijo `/api/commercial` al puerto local 43919. Los puertos por defecto son 43871 para la app, 43919 para el API y 55493 para PostgreSQL. Para detener la vista y el API, usa Ctrl+C en sus terminales. `npm run db:stop` detiene solo PostgreSQL de Psico Kass y conserva su volumen. `npm run db:status` muestra el estado del contenedor.

El proyecto Compose `psico-kass-commercial` usa una imagen oficial PostgreSQL 16 fijada por digest. En un volumen nuevo aplica la migración comercial con `ON_ERROR_STOP` y habilita el login local del rol de API. Para conservar datos, aplica migraciones futuras explícitamente y en orden sobre el volumen existente. Editar una migración de arranque no vuelve a ejecutarla en un volumen ya inicializado.

| Variable de servidor | Finalidad |
| --- | --- |
| `PSICO_DB_ADMIN_PASSWORD` | Administración de PostgreSQL local y pruebas de permisos. El proceso de API abre su conexión con el rol runtime. |
| `PSICO_DB_RUNTIME_PASSWORD` | Contraseña generada para `psico_kass_runtime`. |
| `PSICO_DB_PORT` | Puerto enlazado a loopback por Compose. Predeterminado 55493. |
| `PSICO_API_PORT` | Puerto local del API. Predeterminado 43919. Si lo cambias, ajusta el destino del proxy Vite. |
| `PSICO_SESSION_KEY` | HMAC para la cookie sintética, guardada al reiniciar para recuperar la misma identidad. |
| `PSICO_ENABLE_LOCAL_DEMO` | Opt-in local exigido antes de iniciar. |
| `PSICO_HOLD_MINUTES` | Duración configurada en servidor. Predeterminada 10, en el intervalo de 1 a 120 minutos. |

El primer inicio genera `.env.psico.local` con modo restringido. El archivo está ignorado por Git y sus valores no deben usar prefijo `VITE_`. Usar el mismo archivo permite recuperar reservas tras reiniciar la API. Cambiar la llave de sesión invalida las cookies anteriores.

## Arquitectura y API

`React → Vite (proxy de mismo origen) → API Fetch/Node en loopback → PostgreSQL`

El módulo HTTP comercial recibe un repositorio e identidad verificada por inyección y usa `Request` y `Response` estándar. Las reglas y transacciones viven en PostgreSQL. Para Edge Functions quedará un adaptador de entrada que provea identidad desde Hosted Demo y use el pooler en modo transacción, con credenciales de servidor y `prepare: false`. El adaptador Node local no se despliega.

| Método y ruta bajo `/api/commercial` | Operación |
| --- | --- |
| `GET /session` | Inicializa o conserva la cookie sintética en local. |
| `GET /services`, `GET /professionals` | Leen el catálogo autorizado. |
| `GET /availability?serviceId=…&professionalId=…` | Devuelve calendario y franjas con estados calculados por PostgreSQL. |
| `POST /bookings` | Toma una reserva temporal. JSON exacto con `serviceId`, `professionalId`, `date` y `time`. Requiere `Idempotency-Key` UUID. |
| `GET /bookings` | Recupera la reserva activa más reciente del dueño o su último estado registrado. |
| `GET /bookings/:id` | Consulta la reserva y su estado efectivo. |
| `POST /bookings/:id/cancel` | Cancela una reserva temporal propia. Puede repetirse y devuelve el estado persistido. |

Todas las respuestas del API usan `Cache-Control: no-store`. Una reserva ajena y una inexistente devuelven 404. Una franja no disponible o reutilizar una clave de una creación registrada con otro contenido devuelve 409. El mismo comprador, clave y contenido recuperan la misma reserva, sin reiniciar el vencimiento. Las solicitudes rechazadas antes de crear la reserva no generan un registro de idempotencia. El frontend conserva la clave al repetir un envío cuyo resultado desconoce y recupera su reserva al recargar mediante la cookie.

## Modelo y disponibilidad

- `psico_kass.services` y `psico_kass.professionals` contienen el catálogo activo. Semillas: Kassandra Carrera, sesión virtual de 6000 céntimos PEN, 50 minutos y 10 de descanso en America/Lima.
- `psico_kass.bookings` conserva titular sintético, clave de idempotencia, referencia opaca única, instantánea de precio/servicio y versión vigente. Incluye columnas reservadas para la futura vinculación financiera. La creación solo puede guardar el estado `held`.
- `psico_kass.allocations` conserva cada versión, inicio, fin de consulta, fin con descanso, vencimiento y estado. La exclusión GiST por profesional usa el intervalo semiabierto `[inicio, fin con descanso)`. Una franja exactamente adyacente pasa. Los índices parciales delimitan las asignaciones activas y los holds por expirar.
- El reloj y las reglas viven en PostgreSQL. Horizonte de 60 días incluyendo hoy, anticipación mínima de 120 minutos, lunes a viernes de 09:00 a 18:00 y sábados de 09:00 a 13:00. Descanso incluido antes del cierre. Las excepciones sintéticas se anclan al día actual de Lima: cierre +3, bloqueo de 12:00 a 14:00 en +5, cambio de 10:00 a 16:00 en +7, además de ocupaciones ficticias de 11:00 y 15:00 entre semana.
- Las tablas rechazan solapamientos aunque dos transacciones intenten asignar el mismo profesional. Las creaciones serializan por comprador para idempotencia y por profesional para limpiar vencidos y reservar. La lectura deja de contar holds vencidos de inmediato. La siguiente creación o cancelación para ese profesional registra la expiración y conserva la asignación previa. El contador visual estima el tiempo a partir de la hora del servidor.

## Permisos y privacidad

El runtime solo ejecuta las funciones públicas del API dentro del esquema privado. No tiene acceso directo a tablas ni puede asumir el rol `psico_kass_engine`. Las funciones privilegiadas fijan `search_path`, tienen dueño sin login ni BYPASSRLS, comprueban titularidad explícitamente y reciben solo los grants de columnas necesarios. Las cuatro tablas tienen RLS y FORCE RLS. Al instalar en Supabase, mantener el esquema fuera de Data API y verificar grants efectivos. La migración no habilita acceso para los roles públicos de Supabase.

El adaptador local exige loopback y opt-in, valida origen exacto de escrituras y usa una cookie HttpOnly, SameSite=Strict, firmada y de 24 horas. Está desactivado en producción y no tiene una ruta Edge desplegable. No almacenar datos reales ni clínicos. Los datos del formulario permanecen en la pestaña. El navegador no envía esos campos al API, que rechaza campos adicionales. Los registros de agenda contienen identidad sintética, estado y datos operativos de la franja.

## Pruebas

Con PostgreSQL iniciado:

```sh
npm run test:backend
npm test
npm run build
npm run api:local
```

En una segunda terminal, con la vista Vite manual detenida:

```sh
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
```

La suite de backend abre un proceso de API temporal en 43920 sobre el PostgreSQL local, prueba reinicio del proceso y cierra el puerto. Las pruebas de expiración ajustan el vencimiento de una fila sintética bajo el rol de pruebas, en lugar de esperar diez minutos. Playwright arranca Vite dev y un preview de producción para comprobar accesibilidad, disponibilidad real, sesión, pérdida de respuesta y restauración.

## Preparación para PSICO-4

Kafka Pay 0.4.0 preliminar se comprobó por tag, commit y SHA-256 exterior. El consumo npm permanece en 0.3.0. El contrato 0.4.0 añade `GET /functions/v1/merchant-recovery/v1/obligations/{reference}/confirmation`, un lector autenticado de servidor, con alcance por instalación, comercio y grupo. El backend comercial deberá comparar esa evidencia con la referencia, orden, moneda e importe congelados, exigir una observación elegible y aplicar la prueba una sola vez. Si el hold ya venció, deberá abrir resolución comercial sin confirmar una franja liberada. Una operación financiera incierta conserva su bloqueo aunque la franja expire. El repositorio actual reserva campos para esos vínculos y pruebas. Las funciones de PSICO-3 carecen de permisos para escribirlos o confirmar citas. Todavía no hay integración de sesiones Hosted Demo, conciliación, resolución tardía ni E2E alojado.

[Guía de recuperación de Kafka Pay](/Users/enriquecustodio/Desktop/desktop/Trabajos/kafka/kafka-pay/docs/f2b-instalacion-recuperacion.md) · [PostgreSQL desde Edge Functions](https://supabase.com/docs/guides/functions/connect-to-postgres) · [Restricciones de rangos en PostgreSQL](https://www.postgresql.org/docs/16/rangetypes.html#RANGETYPES-CONSTRAINT)
