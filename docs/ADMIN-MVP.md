# Panel administrativo de Psico Kass

## Revisión local

Abre [el panel administrativo local](http://127.0.0.1:43871/admin/login) con un usuario confirmado de la instancia local. La preparación no crea cuentas. Si hace falta vincular una cuenta local existente, usa `node scripts/admin-local.mjs link <UUID>`.

Para levantar el entorno local con los artefactos MOCK ya preparados:

```sh
npm run demo:start
node scripts/admin-local.mjs start
node --env-file=.env.psico.local --env-file=.psico-local/financial.env \
  --env-file=.psico-local/admin/api.env server/local.ts
# En otra terminal
npm run dev -- --host 127.0.0.1 --port 43871 --strictPort
```

Usa `node scripts/admin-local.mjs stop` y `npm run demo:stop` al terminar. La sesión del panel persiste al recargar durante la vigencia del token, hasta una hora. Usa una cookie propia HttpOnly y SameSite=Strict. La API verifica el usuario en Supabase Auth y la membresía activa por UUID en cada operación. En HTTPS debe usar la cookie `__Host-psico-admin` con Secure. [Supabase Auth en servidor](https://supabase.com/docs/guides/auth/server-side/creating-a-client)

## Alcance compatible

- Inicio con citas del día, próximas confirmadas y reservas pendientes. Búsqueda por código, filtros de citas y detalle. Las reservas vigentes sin checkout iniciado se pueden cancelar o mover de forma atómica usando el mismo bloqueo de agenda, su duración y su pausa históricas. La asistencia se registra tras finalizar una cita confirmada.
- Servicios con precios en céntimos. El calendario público ya consume los servicios activos y el servidor fija el importe al reservar. Se pueden preparar otros precios en servicios inactivos. Activar un servicio exige S/ 60, el importe que autoriza actualmente la fachada financiera. Las reservas vigentes y los pagos por resolver impiden desactivar su servicio o cambiar la duración o la pausa mientras exista ese riesgo.
- Una sola agenda persistida en `America/Lima`. Los horarios semanales y las excepciones alimentan el mismo cálculo de disponibilidad que comprueba una reserva. Los bloqueos muestran coincidencias con citas confirmadas y preservan esas citas.
- Pagos de solo lectura sobre estados comerciales y resúmenes de intentos. El ambiente se identifica con el alcance financiero configurado. Cuando no hay un alcance reconocido, se deja el campo vacío. El rol del panel carece de acceso a los esquemas financieros de Kafka Pay.
- La cadena histórica `supabase/migrations` y los empaquetadores de las fachadas PSICO-7 y PSICO-8 conservan sus entradas. La extensión administrativa vive en `supabase/admin-migrations` y usa las tablas comerciales existentes `professionals`, `services`, `bookings`, `allocations` y una proyección de `payment_intents`. Agrega `admin_users`, `weekly_availability` y `availability_exceptions`, protegidas con RLS. [RLS en Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Preparación remota

La función independiente `psico-admin` verifica la sesión en Auth de `psico-kass-demo` y autoriza cada operación mediante el UUID activo en `psico_kass.admin_users`. Cloudflare reenvía únicamente la cookie administrativa a esa función. La conexión PostgreSQL usa un rol exclusivo del panel y el pooler en modo sesión con validación de CA y nombre de host. [Validación de identidad en Supabase Auth](https://supabase.com/docs/reference/javascript/auth-getuser) · [TLS de PostgreSQL en Supabase](https://supabase.com/docs/guides/platform/ssl-enforcement)

Las vistas remotas de inicio, citas, detalle y pagos exigen un comprador confirmado de Supabase Auth. Quedan fuera los UUID de prueba configurados, los sujetos registrados en Hosted Demo y las obligaciones del alcance MOCK configurado. Los pagos se consultan en la proyección comercial. La agenda sigue respetando la ocupación histórica y la comprobación de cruces. Los registros excluidos se conservan.

Inicio y Citas muestran citas confirmadas. Pagos incluye las citas confirmadas con evidencia de captura, un intento verificado coincidente y sin devolución registrada. Las demás citas e intentos conservan sus registros comerciales.

El corte DEVS ensayado comprueba un respaldo restaurado de exactamente 62 huellas y valida las tablas comerciales durante el rollback. Las tablas administrativas agregan huellas, `bookings` y `services` agregan columnas que cambian el JSON usado para calcularlas, y el alta del propietario cambia la huella de `auth.users` si ocurre después del respaldo. La migración inicial reemplaza además el cálculo comercial de disponibilidad que consume el checkout. **Aplicar el panel después de validar la transición DEVS y su pago de S/ 60**, con un nuevo respaldo y comprobación de restauración para el panel. Mantener las migraciones administrativas fuera del historial que el corte archiva.

Con autorización posterior:

1. Confirmar el proyecto `gazyuzfdmzckxpatuxcq` y aplicar en orden los archivos de `supabase/admin-migrations/` con un operador que pueda crear el rol administrativo, modificar el esquema comercial y referenciar `auth.users`. Registrar esas versiones fuera del historial financiero. Confirmar la inicialización del servicio de S/ 60, 50 minutos, 10 de pausa y la jornada semanal.
2. El propietario crea su cuenta confirmada desde Authentication y comparte únicamente el correo o UUID. Resolver el UUID exacto y vincular esa fila en `psico_kass.admin_users`. Configurar la clave del nuevo rol de aplicación fuera de Git. La URL del rol debe terminar en `/postgres?sslmode=verify-full`. Comprobar `current_user`, TLS y alcance de lectura antes de habilitar el acceso.
3. Preparar el paquete con `python3 scripts/prepare-psico-admin-edge.py <directorio-privado-nuevo>`. Mantener en la función `PSICO_ADMIN_AUTH_PUBLISHABLE_KEY`, `PSICO_ADMIN_DATABASE_URL`, `PSICO_ADMIN_POOLER_CA`, `PSICO_ADMIN_FACADE_KEY`, `PSICO_ADMIN_MOCK_SCOPE` y `PSICO_ADMIN_EXCLUDED_BUYER_IDS`. El alcance MOCK es la terna instalación, comercio y grupo, delimitada por comas y verificada con el historial de Psico Kass. La lista de UUID de prueba también se delimita por comas e incluye la cuenta DEVS de prueba. `PSICO_ADMIN_DEVS_SCOPE` es opcional para identificar el ambiente de pagos. Pages usa únicamente `PSICO_ADMIN_FACADE_KEY` como secreto compartido con la Edge administrativa.
4. Publicar la función y el frontend solo con la aprobación correspondiente. Probar acceso del propietario, rechazo de otras cuentas, estados vacíos y persistencia bajo el rol administrativo. Verificar que los registros MOCK y de prueba estén ausentes de la vista y que sus huellas históricas se mantengan.

Para el Preview, configurar `PSICO_ADMIN_ORIGIN=https://demo-admin.psico-kass.pages.dev` en Pages Preview. La fachada permite en ese origen las consultas, el login y el cierre de sesión. Las operaciones de edición siguen reservadas al origen principal. Mantener Access activo hasta verificar el login de Supabase y el rechazo de usuarios ajenos al panel. El Preview estático publicado solo representa el checkout. El flujo MOCK funcional exige conectar el alias a Hosted Demo y mantener el despacho Culqi deshabilitado. Verificar el respaldo de corte antes de habilitar reservas de prueba sobre el historial comercial activo.

Quedan pendientes los datos de contacto y la búsqueda por nombre porque el flujo actual conserva esos datos en el formulario y las reservas históricas no los guardan. La referencia del proveedor y las devoluciones manuales requieren un contrato de lectura autorizado que entregue la referencia y los importes de devoluciones del proveedor. El resumen comercial actual no permite verificar de forma segura cuánto queda por devolver. La reprogramación y cancelación de citas con checkout iniciado quedan pendientes de una operación compatible con las referencias y la recuperación financiera.

## Validación

- `npm run build` incluye typecheck.
- `PSICO_ADMIN_E2E=1 PLAYWRIGHT_CHANNEL=chrome npm run test:e2e -- admin.spec.ts` valida acceso, rechazo de un usuario Auth sin membresía, recarga, cierre, origen, servicios, intervalos, bloqueos, agenda pública, concurrencia, reprogramación, cancelación y consulta de pagos.
- Regresiones dirigidas: confirmación MOCK PSICO-7 tras pérdida de respuesta y recarga, y confirmación PSICO-8 con el fixture loopback de tarjeta de Kafka Pay 0.5.1, transporte sintético, idempotencia y recarga. Cada regresión conserva su registro sintético en los entornos locales de prueba.
- Capturas en `.hallmark/shots/admin-mvp/`.
