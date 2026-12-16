# Google Calendar de Psicologi Kass

Kassandra crea o elige un calendario de citas en su cuenta de Google Calendar.
En el proyecto de Google Cloud se habilita Google Calendar API y se crea una
cuenta de servicio. Kassandra comparte el calendario con el correo de esa
cuenta y le da permiso para modificar eventos. El ID del calendario está en
Configuración → Integrar el calendario.

Configurar en Cloudflare Pages Production:

- `GOOGLE_CALENDAR_ID` con el ID del calendario compartido.
- `GOOGLE_CALENDAR_CREDENTIALS` como Secret con el JSON de la cuenta de servicio.
- `GOOGLE_CALENDAR_JOB_SECRET` como Secret con un valor aleatorio de al menos
  32 caracteres. Guardar el mismo valor en Supabase Vault bajo el nombre
  `psico_google_calendar_job_secret`.

Aplicar la migración `20261216171147_psico_rest_calendar_sync.sql` y desplegar
las Pages Functions. Con Supabase Cron y pg_net habilitados, programar este
trabajo una sola vez:

```sql
select cron.schedule(
  'psico-calendar-sync',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://psico-kass.pages.dev/api/tasks/calendar-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || decrypted_secret
      ),
      body := '{}'::jsonb
    ) from vault.decrypted_secrets
    where name = 'psico_google_calendar_job_secret';
  $job$
);
```

Solo una transición nueva a cita confirmada genera un evento. El evento usa
el ID de la cita, el horario de Lima y el título «Cita reservada». Si Google
falla, el trabajo vuelve a estar disponible tras cinco minutos. La referencia
de la cita permite reconocer un evento creado antes de perder la respuesta.
