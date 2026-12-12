// Discard one successful creation response after the real Edge Runtime commits it.
const fetchReal = globalThis.fetch
let dropped = false
globalThis.fetch = async function (url, options) {
  const response = await fetchReal(url, options)
  if (!dropped && options?.method === 'POST'
    && String(url) === 'http://127.0.0.1:43921/functions/v1/merchant-hosted-demo/v1/orders' && response.ok) {
    dropped = true
    await response.body?.cancel()
    throw new TypeError('Respuesta de creación descartada por la prueba')
  }
  return response
}
