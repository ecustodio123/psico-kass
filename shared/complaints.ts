export type ComplaintKind = 'reclamo' | 'queja'
export type ComplaintStatus = 'pendiente' | 'atendido'

export interface ComplaintProvider {
  name: string
  ruc: string
  address: string
  email: string
}

export interface ComplaintContact {
  name: string
  address: string
  email: string
  phone: string
}

export interface ComplaintSubmission {
  kind: ComplaintKind
  consumer: ComplaintContact & { documentType: 'DNI' | 'CE' | 'Pasaporte'; document: string }
  representative: ComplaintContact | null
  channel: 'email' | 'domicilio'
  emailCopyRequested: boolean
  service: string
  amountMinor: number | null
  detail: string
  request: string
  accepted: true
}

export interface ComplaintReceipt {
  number: number
  created_at: string
  provider: ComplaintProvider
  submission: ComplaintSubmission
}

export interface ComplaintSummary {
  id: string
  number: number
  created_at: string
  kind: ComplaintKind
  status: ComplaintStatus
}

export interface ComplaintRecord extends ComplaintReceipt, ComplaintSummary {
  response: string
  communicated_on: string | null
}

const limaYear = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', year: 'numeric' })
export function complaintNumber(record: Pick<ComplaintReceipt, 'number' | 'created_at'>) {
  return String(record.number).padStart(9, '0') + '-' + limaYear.format(new Date(record.created_at))
}
