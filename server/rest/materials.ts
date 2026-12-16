import { materialMaxBytes, type SupportMaterial } from '../../shared/support-material.ts'
import { json, uuid } from '../commercial.ts'
import { HttpError, project, rest } from './supabase.ts'

const materialsTable = 'psico_rest_support_materials'
const bucket = 'psico-support-materials'
const selection = 'id,title,description'

function storage(key: string, id: string, options: { method?: 'POST' | 'DELETE'; body?: File } = {}) {
  const prefix = options.method ? 'object/' : 'object/authenticated/'
  return fetch(project + '/storage/v1/' + prefix + bucket + '/' + id + '.pdf', {
    method: options.method ?? 'GET', redirect: 'manual', signal: AbortSignal.timeout(25_000),
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}),
      ...(options.body ? { 'Content-Type': 'application/pdf', 'x-upsert': 'false' } : {}) },
    body: options.body,
  })
}

export async function listMaterials(key: string) {
  return json(await rest<SupportMaterial[]>(key, materialsTable, {
    query: { select: selection, order: 'created_at.desc,id' },
  }))
}

export async function downloadMaterial(key: string, id: string) {
  if (!uuid.test(id)) throw new HttpError('not_found', 404)
  const [material] = await rest<SupportMaterial[]>(key, materialsTable, {
    query: { select: selection, id: 'eq.' + id },
  })
  if (!material) throw new HttpError('not_found', 404)
  const response = await storage(key, id)
  if (!response.ok || !response.body) throw new HttpError('unavailable', 503)
  const title = material.title.replace(/\.pdf$/i, '')
  const filename = encodeURIComponent(title || 'Material de apoyo').replace(/['()*]/g, char =>
    '%' + char.charCodeAt(0).toString(16).toUpperCase())
  return new Response(response.body, { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': "attachment; filename=material-de-apoyo.pdf; filename*=UTF-8''" + filename + '.pdf',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  } })
}

async function readUpload(request: Request) {
  const contentType = request.headers.get('content-type') ?? ''
  if (!request.body || !/^multipart\/form-data;/i.test(contentType)) throw new HttpError('invalid_request', 415)
  const requestLimit = materialMaxBytes + 16 * 1024
  if (Number(request.headers.get('content-length')) > requestLimit) throw new HttpError('material_too_large', 413)
  let size = 0
  const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength
      if (size > requestLimit) throw new HttpError('material_too_large', 413)
      controller.enqueue(chunk)
    },
  }))
  try {
    return await new Response(limited, { headers: { 'Content-Type': contentType } }).formData()
  } catch (error) {
    if (size > requestLimit) throw new HttpError('material_too_large', 413)
    throw new HttpError('invalid_request')
  }
}

export async function uploadMaterial(request: Request, key: string) {
  const form = await readUpload(request)
  const rawTitle = form.get('title')
  const rawDescription = form.get('description') ?? ''
  const file = form.get('file')
  if (typeof rawTitle !== 'string' || typeof rawDescription !== 'string') throw new HttpError('invalid_request')
  const title = rawTitle.trim()
  const description = rawDescription.trim()
  if (!title || [...title].length > 120 || [...description].length > 400) throw new HttpError('invalid_request')
  if (!(file instanceof File)) throw new HttpError('invalid_pdf', 415)
  if (file.size > materialMaxBytes) throw new HttpError('material_too_large', 413)
  const header = await file.slice(0, 8).text()
  if (!/^%PDF-\d\.\d$/.test(header)) throw new HttpError('invalid_pdf', 415)

  const id = crypto.randomUUID()
  const uploaded = await storage(key, id, { method: 'POST', body: file })
  if (!uploaded.ok) throw new HttpError('unavailable', 503)
  try {
    await rest(key, materialsTable, { method: 'POST', representation: true, body: { id, title, description } })
  } catch (error) {
    // A transport error can leave a committed row. Only clean up on a known rejected write.
    if (error instanceof HttpError && error.status < 500) {
      await storage(key, id, { method: 'DELETE' }).catch(() => {})
    }
    throw error
  }
  return json({ id, title, description }, 201)
}
