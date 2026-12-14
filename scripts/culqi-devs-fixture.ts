// Compiled only into a loopback test entry, using the distributed Edge sources.
import { createMerchantCulqiHandler } from '../functions/merchant-culqi-devs/api.ts'
import { merchantCulqiConfig } from '../functions/merchant-culqi-devs/config.ts'

const config = merchantCulqiConfig(Deno.env.toObject())
if (!config?.local) throw new Error('Fixture solo local')
const endpoint = 'https://api.culqi.com/v2/charges'
const captures = new Map<string, { data: object; failFirstRead: boolean }>()
const transport: typeof fetch = async (input, init) => {
  const request = new Request(String(input), init)
  if (request.method === 'GET' && request.url.startsWith(endpoint + '/')) {
    const entry = captures.get(request.url.slice(endpoint.length + 1))
    if (!entry) return Response.json({}, { status: 404 })
    if (entry.failFirstRead) {
      entry.failFirstRead = false
      return Response.json({}, { status: 503 })
    }
    return Response.json(entry.data)
  }
  if (request.method !== 'POST' || request.url !== endpoint) throw new Error('Ruta de fixture inesperada')
  const data = await request.json()
  const token = /^tkn_test_0{15}([0-3])$/.exec(data.source_id)
  if (!token || data.amount !== 6000 || data.currency_code !== 'PEN' || data.capture !== true || 'authentication_3DS' in data) {
    throw new Error('Solicitud de fixture inválida')
  }
  if (token[1] === '1') return Response.json({ object: 'error', type: 'card_error', decline_code: 'insufficient_funds' }, { status: 402 })
  if (token[1] === '2') return Response.json({ action_code: 'REVIEW' })
  const id = 'chr_test_' + data.metadata.kafka_attempt_id.replaceAll('-', '').slice(0, 16)
  if (captures.has(id)) throw new Error('Segundo despacho inesperado')
  const now = Date.now()
  const charge = { id, object: 'charge', amount: 6000, currency_code: 'PEN', current_amount: 6000,
    amount_refunded: 0, capture: true, creation_date: now, capture_date: now, dispute: false, duplicated: false,
    outcome: { code: 'AUT0000', type: 'venta_exitosa' }, metadata: data.metadata, source: { id: data.source_id } }
  captures.set(id, { data: charge, failFirstRead: token[1] === '3' })
  return Response.json(charge, { status: 201 })
}
Deno.serve(createMerchantCulqiHandler(config, transport))
