import { complaintNumber, type ComplaintContact, type ComplaintReceipt, type ComplaintRecord } from '../../shared/complaints'
import { ProviderDetails } from './Legal'

export function ComplaintNotice() {
  return <aside className="legal-notice">
    <p>Puedes registrar un reclamo o una queja en este libro. El proveedor debe responder por escrito en un plazo máximo
      de <strong>15 días hábiles, improrrogables</strong>.</p>
    <p>Puedes acudir directamente a Indecopi o a otras vías de solución. Presentar esta hoja es opcional para esos trámites.</p>
  </aside>
}

const complaintDate = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', dateStyle: 'medium', timeStyle: 'short' })
const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' })

function ContactDetails({ person, document }: { person: ComplaintContact; document?: string }) {
  return <dl className="legal-data">
    <div><dt>Nombre</dt><dd>{person.name}</dd></div>
    {document && <div><dt>Documento</dt><dd>{document}</dd></div>}
    <div><dt>Domicilio</dt><dd>{person.address || 'Sin indicar'}</dd></div>
    <div><dt>Teléfono</dt><dd>{person.phone || 'Sin indicar'}</dd></div>
    <div><dt>Correo electrónico</dt><dd>{person.email || 'Sin indicar'}</dd></div>
  </dl>
}

export function ComplaintSheet({ receipt, admin }: { receipt: ComplaintReceipt; admin?: ComplaintRecord }) {
  const data = receipt.submission
  return <article className="complaint-sheet" id="complaint-print">
    <h2>Hoja de reclamación N.º {complaintNumber(receipt)}</h2>
    <p>{complaintDate.format(new Date(receipt.created_at))} (Lima) · Copia del consumidor</p>
    <ProviderDetails provider={receipt.provider} />
    <h3>Identificación del consumidor</h3>
    <ContactDetails person={data.consumer} document={data.consumer.documentType + ' ' + data.consumer.document} />
    {data.representative && <>
      <h3>Padre, madre o representante del menor</h3>
      <ContactDetails person={data.representative} />
    </>}
    <p><strong>Medio de respuesta</strong> {data.channel === 'email' ? 'Correo electrónico' : 'Carta al domicilio indicado'}</p>
    {data.emailCopyRequested && <p><strong>Copia por correo solicitada</strong> {(data.representative ?? data.consumer).email}
      {admin && <span className="complaint-print-hide"> · Enviar la hoja manualmente desde el correo de atención.</span>}</p>}
    <h3>Servicio contratado</h3>
    <dl className="legal-data">
      <div><dt>Descripción</dt><dd>{data.service}</dd></div>
      <div><dt>Monto reclamado</dt><dd>{data.amountMinor === null ? 'No indicado' : money.format(data.amountMinor / 100)}</dd></div>
    </dl>
    <h3>{data.kind === 'reclamo' ? 'Reclamo' : 'Queja'}</h3>
    <dl className="legal-data complaint-detail">
      <div><dt>Detalle</dt><dd>{data.detail}</dd></div>
      <div><dt>Pedido</dt><dd>{data.request}</dd></div>
      <div><dt>Conformidad del consumidor</dt><dd>Confirmada al registrar la hoja.</dd></div>
      <div><dt>Observaciones y acciones del proveedor</dt><dd>{admin?.response || 'Pendientes de atención al momento de emitir esta copia.'}</dd></div>
      <div><dt>Fecha de comunicación de la respuesta</dt><dd>{admin?.communicated_on || 'Pendiente'}</dd></div>
    </dl>
    <ComplaintNotice />
  </article>
}
