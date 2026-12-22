import type { ComplaintContact, ComplaintReceipt, ComplaintRecord, ComplaintSubmission, ComplaintSummary } from '../../shared/complaints.ts'
import { legalProvider, legalProviderReady } from '../../src/config/legal.ts'
import { json, uuid } from '../commercial.ts'
import { body, HttpError, respond, rest, type RestEnv } from './supabase.ts'

const table = 'psico_rest_complaints'
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError('invalid_request')
  return value as Record<string, unknown>
}

function text(value: unknown, max: number, required = true) {
  if (typeof value !== 'string') throw new HttpError('invalid_request')
  const result = value.trim()
  if ((required && !result) || result.length > max) throw new HttpError('invalid_request')
  return result
}

function contact(value: Record<string, unknown>): ComplaintContact {
  const email = text(value.email, 254, false)
  const address = text(value.address, 240, false)
  const phone = text(value.phone, 32, false)
  if (email && !emailPattern.test(email)) throw new HttpError('invalid_request')
  return { name: text(value.name, 150), address, email, phone }
}

function submission(input: Record<string, unknown>): ComplaintSubmission {
  const consumerInput = record(input.consumer)
  const consumer = contact(consumerInput)
  const representative = input.representative === null ? null : contact(record(input.representative))
  const documentType = consumerInput.documentType
  const document = text(consumerInput.document, 30)
  if (documentType !== 'DNI' && documentType !== 'CE' && documentType !== 'Pasaporte') throw new HttpError('invalid_request')
  if (documentType === 'DNI' ? !/^\d{8}$/.test(document) : !/^[\p{L}\p{N}-]+$/u.test(document)) throw new HttpError('invalid_request')
  const { kind, amountMinor, channel, accepted, emailCopyRequested } = input
  if (kind !== 'reclamo' && kind !== 'queja' || accepted !== true ||
      (channel !== 'email' && channel !== 'domicilio') || typeof emailCopyRequested !== 'boolean') throw new HttpError('invalid_request')
  const recipient = representative ?? consumer
  if (((channel === 'email' || emailCopyRequested) && !recipient.email) || (channel === 'domicilio' && !recipient.address)) throw new HttpError('invalid_request')
  if (amountMinor !== null && (typeof amountMinor !== 'number' || !Number.isSafeInteger(amountMinor) ||
      amountMinor < 0 || amountMinor > 99999999999)) throw new HttpError('invalid_request')
  return {
    kind, accepted, channel, emailCopyRequested, amountMinor, representative,
    consumer: { ...consumer, documentType, document },
    service: text(input.service, 240), detail: text(input.detail, 3000), request: text(input.request, 2000),
  }
}

export function publicComplaints(request: Request, env: RestEnv) {
  return respond(request, async () => {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
    const id = request.headers.get('idempotency-key') ?? ''
    if (!uuid.test(id)) throw new HttpError('invalid_request')
    const input = submission(await body(request, 32 * 1024))
    const key = env.PSICO_SUPABASE_SECRET_KEY
    if (!key || !legalProviderReady) throw new HttpError('complaints_unavailable', 503)
    const [receipt] = await rest<ComplaintReceipt[]>(key, 'rpc/psico_rest_register_complaint', {
      method: 'POST', body: { p_id: id, p_kind: input.kind, p_provider: legalProvider, p_submission: input },
    })
    return json(receipt, 201)
  })
}

export async function adminComplaints(request: Request, key: string, token: string, resource: string) {
  if (request.method === 'GET' && resource === 'reclamaciones') {
    return json(await rest<ComplaintSummary[]>(key, table, {
      token, query: { select: 'id,number,created_at,kind,status', order: 'number.desc' },
    }))
  }

  const id = resource.split('/')[1] ?? ''
  if (resource !== 'reclamaciones/' + id || !uuid.test(id)) throw new HttpError('not_found', 404)
  const query = { id: 'eq.' + id }
  if (request.method === 'GET') {
    const [row] = await rest<ComplaintRecord[]>(key, table, { token, query })
    if (!row) throw new HttpError('not_found', 404)
    return json(row)
  }

  if (request.method === 'PATCH') {
    const input = await body(request, 20 * 1024)
    const { status, communicated_on } = input
    const response = text(input.response, 4000, false)
    if (status !== 'pendiente' && status !== 'atendido' ||
        status === 'atendido' && (!response || !communicated_on)) throw new HttpError('invalid_request')
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    if (communicated_on !== null && (typeof communicated_on !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(communicated_on) || communicated_on > today)) throw new HttpError('invalid_request')
    const [existing] = await rest<ComplaintSummary[]>(key, table, { token, query: { ...query, select: 'created_at' } })
    if (!existing) throw new HttpError('not_found', 404)
    if (communicated_on && communicated_on < new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(existing.created_at))) throw new HttpError('invalid_request')
    const [row] = await rest<ComplaintRecord[]>(key, table, {
      token, query, method: 'PATCH', body: { status, response, communicated_on }, representation: true,
    })
    if (!row) throw new HttpError('not_found', 404)
    return json(row)
  }
  return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, PATCH' })
}
