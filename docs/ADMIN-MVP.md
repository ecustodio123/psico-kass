# Panel administrativo de Psico Kass

## Revisión local

Abre [el panel administrativo](http://127.0.0.1:43871/admin/login) con `tester@psicokass.example`. Supabase Auth reutiliza la cuenta confirmada local si ya existe. En una base de desarrollo donde falta, la preparación crea una cuenta sintética y guarda su contraseña en `.psico-local/admin/login-password`, con permiso 0600. Puedes copiarla al portapapeles del Mac con `pbcopy < .psico-local/admin/login-password`.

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

## Pendientes de publicación

Después de validar el pago DEVS de S/ 60 y con autorización explícita:

1. Ensayar la extensión sobre una copia del esquema comercial resultante del corte. Confirmar el Project Ref `gazyuzfdmzckxpatuxcq`, aplicar la migración administrativa por separado y registrar su versión con el mecanismo de migraciones que se apruebe para el panel. Se necesita un operador con permisos DDL sobre el esquema comercial, permiso de crear el rol del panel y acceso a referenciar `auth.users(id)`. El rol de ejecución queda limitado a las concesiones de la migración.
2. Confirmar el UUID de la cuenta existente en `auth.users` por su correo y su confirmación, y habilitar exclusivamente ese UUID en `psico_kass.admin_users`. Usar el UUID devuelto por Auth para autorizar operaciones. No se necesita una cuenta nueva ni cambiar la contraseña de la existente. [Identidad de usuarios en Supabase](https://supabase.com/docs/guides/auth/users)
3. Conectar `/api/admin/*` en una fachada HTTPS separada, con la URL y llave pública de Supabase Auth, y una credencial PostgreSQL propia del panel guardada en el servidor. Validar TLS, mismo origen, cookie Secure y sesiones en esa fachada antes de habilitar acceso online. La ruta administrativa actual está conectada a la API local de Vite.

Quedan pendientes los datos de contacto y la búsqueda por nombre porque el flujo actual conserva esos datos en el formulario y las reservas históricas no los guardan. La referencia del proveedor y las devoluciones manuales requieren un contrato de lectura autorizado que entregue la referencia y los importes de devoluciones del proveedor. El resumen comercial actual no permite verificar de forma segura cuánto queda por devolver. La reprogramación y cancelación de citas con checkout iniciado quedan pendientes de una operación compatible con las referencias y la recuperación financiera.

## Validación

- `npm run build` incluye typecheck.
- `PSICO_ADMIN_E2E=1 PLAYWRIGHT_CHANNEL=chrome npm run test:e2e -- admin.spec.ts` valida acceso, rechazo de un usuario Auth sin membresía, recarga, cierre, origen, servicios, intervalos, bloqueos, agenda pública, concurrencia, reprogramación, cancelación y consulta de pagos.
- Regresiones dirigidas: confirmación MOCK PSICO-7 tras pérdida de respuesta y recarga, y confirmación PSICO-8 con el fixture loopback de tarjeta de Kafka Pay 0.5.1, transporte sintético, idempotencia y recarga. Cada regresión conserva su registro sintético en los entornos locales de prueba.
- Capturas en `.hallmark/shots/admin-mvp/`.
