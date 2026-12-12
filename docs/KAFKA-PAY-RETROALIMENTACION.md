# Retroalimentación para Kafka Pay · 0.3.0

Resultado observado al integrar la entrega 0.3.0 preliminar en Psico Kass, con React 19.3.1, Vite 8.4.2 y TypeScript 7.0.2.

| Categoría | Resultado y reproducción |
| --- | --- |
| Compatibilidad | El verificador oficial compiló con Node 25.1.0/npm 11.6.2. El consumidor Psico Kass instaló y compiló también con Node 22.23.3/npm 10.9.9. Diferenciar esos requisitos en la guía ayuda a evitar actualizar el consumidor por el runtime del verificador. |
| Empaquetado e instalación | Verificar las 32 entradas del manifiesto. Extraer el consumidor oficial, copiar su carpeta `packages` y ejecutar `npm ci --ignore-scripts`, `npm run build` y `npm run verify -- "$release"`. En Psico Kass, registrar ambos tarballs en la misma invocación de npm permite resolver Core una sola vez. |
| TypeScript | Las declaraciones se consumieron con TypeScript 7.0.2. `CheckoutMethod` admite `card` y `yape`, y `PaymentEnvironment` usa `test` para este fixture. El término MOCK designa el proveedor y el comportamiento de la demo. Aclarar esta diferencia en el ejemplo de un `MerchantCheckout` sintético evitaría confusiones. |
| API y personalización | `labels`, `className` y los ocho tokens permitieron adaptar el checkout. La API actual no expone ranuras ni un prop para personalizar el desglose financiero o su interacción. Si otros consumidores necesitan ese nivel, documentar las extensiones previstas antes de que dependan del DOM interno. |
| Seguridad y documentación | El consumidor oficial completó las pruebas en red interna y Chromium verificó cero solicitudes externas. Psico Kass limita las muestras al desarrollo local y las excluye del build. Si el checkout se conecta en hosting, la fachada del negocio es responsable de leer la orden autorizada y limitar los escenarios. |
| Recuperación tras expirar sesión | Pendiente conocido de PSICO-1. La prueba de confirmación se consulta con la sesión del comprador titular. Una invitación nueva crea otro sujeto. El presentador puede leer y conciliar órdenes de su grupo, pero eso no le entrega la misma prueba que recibe el titular. Una futura verificación de servicio debe tener alcance acotado, revocación y auditoría. |
| Actualización | La integración combina ambos tarballs, su lockfile, la API HTTP y la versión del backend. Sería útil una matriz de compatibilidad entre SDK, fachada, versión API y migraciones para probar actualizaciones sin perder órdenes ni estados inciertos. |
