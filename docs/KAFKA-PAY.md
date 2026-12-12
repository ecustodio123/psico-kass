# Kafka Pay 0.3.0 en Psico Kass

> Documento histórico de PSICO-2. La instalación y la operación actuales están en [Integración financiera local](INTEGRACION-FINANCIERA.md).

PSICO-2 valida la integración local del checkout. El calendario y los datos de prueba conservan el flujo de Psico Kass. Kafka Pay renderiza el importe de S/ 60.00 y los medios Tarjeta MOCK y Yape MOCK dentro de la pantalla de pago. Hosted Demo ejecuta el motor en su consumidor de referencia. La agenda de Psico Kass se conectará al motor en PSICO-4.

## Entrega e integridad

- Release preliminar 0.3.0, API 1, etiqueta local `v0.3.0`.
- Commit Kafka Pay `0c1b23020f632521bf331b3461cbbaee15ef96d2`.
- Archivo `kafka-pay-0.3.0-preliminar-local.tgz`, SHA-256 `057d15f05e8f5537e028d7ff98f70a929032878e9b5689ebc2161a6d4196d303`.
- Fuente de las huellas, `release/manifest.json` de la entrega. Se verificaron sus 32 entradas.

| Dependencia local | SHA-256 |
| --- | --- |
| `vendor/kafka-pay/kafka-pay-core-0.3.0.tgz` | `855519a9f2fde37f4315a90c67cdbcf3fc4d17ece53bdf7d849aeeb3300b1ec6` |
| `vendor/kafka-pay/kafka-pay-react-0.3.0.tgz` | `7fc7e67eaa7a6402e211a804775ebba15859f11be398fb809d850dd5e9223cee` |

Los dos tarballs quedan en el equipo local e ignorados por Git. El lockfile usa rutas relativas y guarda integridad SHA-512 de npm. Instalaciones nuevas necesitan obtener ambos archivos por un canal privado autorizado antes de ejecutar `npm ci`.

## Verificar la entrega y el consumidor oficial

Desde una terminal con Node 24 o posterior, npm 11 o posterior y Docker local, apunta `archive` al archivo autorizado. El ejemplo crea su propio PostgreSQL y Edge Runtime en una red Docker interna y ejecuta Chromium.

```sh
archive="/ruta/al/kafka-pay-0.3.0-preliminar-local.tgz"
workdir="$(mktemp -d)"
tar -xzf "$archive" -C "$workdir"
release="$workdir/release"

python3 - "$release" <<'PY'
import hashlib, json, sys
from pathlib import Path

release = Path(sys.argv[1])
manifest = json.loads((release / 'manifest.json').read_bytes())
assert (manifest['version'], manifest['apiVersion'], len(manifest['checksums'])) == ('0.3.0', '1', 32)
for path, expected in manifest['checksums'].items():
    assert hashlib.sha256((release / path).read_bytes()).hexdigest() == expected, path
print('32 artefactos verificados')
PY

mkdir "$workdir/consumer"
tar -xzf "$release/hosted-demo-consumer.tgz" -C "$workdir/consumer"
cp -R "$release/packages" "$workdir/consumer/packages"
(
  cd "$workdir/consumer" &&
  npm ci --ignore-scripts &&
  npm run build &&
  npx --no-install playwright install chromium &&
  npm run verify -- "$release"
)
```

El procedimiento de referencia copia los tres tarballs de la entrega a la carpeta del ejemplo. El npm del consumidor React instala únicamente Core y React. La instalación de Psico Kass solo recibe esos dos archivos.

## Instalar en Psico Kass

Desde la raíz de Psico Kass y con `release` apuntando a la entrega verificada:

```sh
mkdir -p vendor/kafka-pay
cp "$release/packages/kafka-pay-core-0.3.0.tgz" vendor/kafka-pay/
cp "$release/packages/kafka-pay-react-0.3.0.tgz" vendor/kafka-pay/
npm ci --ignore-scripts
npm run dev -- --host 127.0.0.1 --port 43871 --strictPort
```

Abre `http://127.0.0.1:43871/reservar`. Elige un horario disponible y usa datos ficticios, por ejemplo `María Ejemplo`, `maria@example.test` y `900000000`. Elige Tarjeta MOCK o Yape MOCK. **Probar pago local** muestra procesamiento y rechazo de prueba. En **Muestras visuales locales** puedes ver procesamiento, rechazo, resultado desconocido y pago simulado confirmado. Esas muestras son de solo lectura. Para volver a la selección editable desde una muestra, usa Atrás del navegador. Volver dentro de la pantalla retorna al formulario.

El checkout de muestra solo se importa en Vite dev y cuando el sitio se abre por loopback. La compilación de producción muestra el aviso de que el backend todavía no está conectado. El estado `paid` de la muestra visual no crea un recibo ni cambia la agenda. `unknown` bloquea ambos medios y el botón. Las pruebas unitarias conservan el repositorio mock anterior para regresión hasta el corte definitivo. La app activa solo reutiliza el generador de disponibilidad, sin importar el repositorio mock.

```sh
npm test
npm run build
npx --no-install playwright install chromium
npm run test:e2e
```

El build incluye `tsc --noEmit`. Antes de ejecutar Playwright, detén la vista previa de desarrollo si está abierta. La suite inicia su propio servidor dev y un preview del build para comprobar ambos comportamientos. Puedes usar Chrome instalado con `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. No hay un script de lint en el proyecto.

## Instalar en otro proyecto React

1. Verifica el release, copia los dos tarballs a `vendor/kafka-pay/` e ignora los binarios privados en Git.
2. Registra ambas dependencias con una sola instalación. Guarda `package.json` y el lockfile en el repositorio consumidor.

   ```sh
   npm install --ignore-scripts --save-exact \
     ./vendor/kafka-pay/kafka-pay-core-0.3.0.tgz \
     ./vendor/kafka-pay/kafka-pay-react-0.3.0.tgz
   npm ci --ignore-scripts
   npm run build
   ```

3. Importa los contratos públicos y conecta la devolución de llamada al servidor autorizado de ese negocio. Obtén `checkout` del servidor, mediante la fachada de Hosted Demo.

   ```tsx
   import { KafkaPayCheckout } from '@kafka-pay/react'
   import type { CheckoutMethod, MerchantCheckout } from '@kafka-pay/core'
   import '@kafka-pay/react/styles.css'

   export function Pago({ checkout, iniciarPago }: {
     checkout: MerchantCheckout
     iniciarPago: (orden: string, metodo: CheckoutMethod) => Promise<void>
   }) {
     return <KafkaPayCheckout checkout={checkout}
       onPay={metodo => iniciarPago(checkout.orderId, metodo)}
       className="psico-checkout"
       labels={{ card: 'Tarjeta MOCK', yape: 'Yape MOCK' }} />
   }
   ```

4. En Psico Kass, `.psico-checkout` configura `--kp-accent`, `--kp-surface`, `--kp-text`, `--kp-line`, `--kp-radius`, `--kp-font`, `--kp-space` y `--kp-button-text`. Lora se aplica a los encabezados y DM Sans a los controles. El wrapper mantiene el resumen comercial aparte.

## Compatibilidad y distribución privada

| Componente | Decisión |
| --- | --- |
| Generación de Kafka Pay | La genera su monorepo y tiene sus propias herramientas y perfiles. Psico Kass consume el archivo entregado. |
| Verificador oficial | Guía para Node 24+, npm 11+, Docker y Chromium. En PSICO-2 se ejecutó con Node 25.1.0 y npm 11.6.2. |
| Psico Kass | Mantiene `.nvmrc` en 22 y mínimo 22.12. Compatibilidad comprobada en Node 22.23.3/npm 10.9.9, con React 19.3.1, Vite 8.4.2 y TypeScript 7.0.2. Core y React son ESM, Core se comparte y el peer React 19 se satisface. |
| Cloudflare Pages | El build v3 permite fijar Node con `.nvmrc` o `NODE_VERSION`. La recepción privada de artefactos es un paso previo que queda para un despliegue autorizado. [Imagen de build de Pages](https://developers.cloudflare.com/pages/configuration/build-image/) |

Propuesta para hosting: un build autorizado obtiene ambos tarballs versionados desde almacenamiento privado o un repositorio privado con acceso de solo lectura, verifica SHA-256 y los coloca en `vendor/kafka-pay/` antes de `npm ci`. El build publica únicamente `dist`, usando un entorno protegido. El bundle de navegador de una futura integración sí incluirá el JavaScript necesario para renderizar Kafka Pay, por lo que autorizar el hosting también implica autorizar esa distribución del frontend. No añadir los tarballs a `public/`, ni publicar contenido de `node_modules` o credenciales.

Para actualizar, verificar el manifiesto nuevo y sustituir ambos paquetes juntos. Regenerar el lockfile con `npm install --ignore-scripts --save-exact` y las dos rutas de la versión nueva, ejecutar una instalación limpia y repetir typecheck, verificador y pruebas visuales. Revisar por separado API, migraciones y compatibilidad de Hosted Demo antes de desplegar una actualización.

## Siguiente bloque

PSICO-3 implementa el catálogo y precio autorizados, la disponibilidad transaccional y el hold comercial de 10 minutos. Consulta la [guía de la agenda comercial](AGENDA-COMERCIAL.md). Mantener 50 minutos de consulta, 10 de descanso y America/Lima. PSICO-4 reemplaza las muestras por una lectura autorizada de Hosted Demo. La recuperación comercial autónoma tras expirar la sesión pertenece al proyecto Kafka Pay.
