import { useRef, useState, type FormEvent } from 'react'
import { Container } from '../components/ui'
import type { ComplaintContact, ComplaintReceipt } from '../../shared/complaints'
import { legalProvider, legalProviderReady } from '../config/legal'
import { ComplaintNotice, ComplaintSheet } from './ComplaintSheet'
import { ProviderDetails } from './Legal'

const localReview = import.meta.env.DEV

function ContactFields({ prefix }: { prefix: 'consumer' | 'representative' }) {
  return <>
    <label>Nombre completo<input name={prefix + 'Name'} maxLength={150} required /></label>
    <label>Domicilio<input name={prefix + 'Address'} maxLength={240} /></label>
    <label>Teléfono<input name={prefix + 'Phone'} type="tel" maxLength={32} /></label>
    <label>Correo electrónico<input name={prefix + 'Email'} type="email" maxLength={254} /></label>
  </>
}

export default function Complaints() {
  const [minor, setMinor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<ComplaintReceipt>()
  const previous = useRef<{ payload: string; id: string } | undefined>(undefined)
  const saving = useRef(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (localReview || saving.current || !legalProviderReady) return
    const form = new FormData(event.currentTarget)
    const read = (name: string) => String(form.get(name) ?? '').trim()
    const contact = (prefix: string): ComplaintContact => ({
      name: read(prefix + 'Name'), address: read(prefix + 'Address'),
      phone: read(prefix + 'Phone'), email: read(prefix + 'Email'),
    })
    const consumer = { ...contact('consumer'), documentType: read('documentType'), document: read('document') }
    const representative = minor ? contact('representative') : null
    const channel = read('channel')
    const recipient = representative ?? consumer
    const emailCopyRequested = form.has('emailCopyRequested')
    if ((channel === 'email' || emailCopyRequested) && !recipient.email) {
      setError('Completa el correo de la persona que recibirá la respuesta o la copia.')
      return
    }
    if (channel === 'domicilio' && !recipient.address) {
      setError('Completa el domicilio de la persona que recibirá la respuesta.')
      return
    }
    const amount = read('amount').replace(',', '.')
    if (amount && !/^\d{1,9}(?:\.\d{1,2})?$/.test(amount)) {
      setError('Indica el monto en soles, con un máximo de dos decimales.')
      return
    }
    const payload = JSON.stringify({
      consumer, representative, channel, emailCopyRequested, amountMinor: amount ? Math.round(Number(amount) * 100) : null,
      kind: read('kind'), service: read('service'), detail: read('detail'), request: read('request'),
      accepted: form.has('accepted'),
    })
    if (previous.current?.payload !== payload) previous.current = { payload, id: crypto.randomUUID() }
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/reclamaciones', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': previous.current.id }, body: payload,
      })
      if (!response.ok) {
        if (response.status === 400) throw new Error('Revisa los campos y el número de documento. El DNI debe tener ocho dígitos.')
        if (response.status === 409) throw new Error('El registro anterior no coincide con esta hoja. Revisa los datos antes de continuar.')
        throw new Error('No pudimos confirmar el registro. Vuelve a intentarlo con los mismos datos para conservar el intento.')
      }
      setReceipt(await response.json())
      window.scrollTo(0, 0)
    } catch (failure) {
      setError(failure instanceof Error && !(failure instanceof TypeError) ? failure.message :
        'No pudimos confirmar el registro. Vuelve a intentarlo con los mismos datos.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return <main id="contenido" className="section"><Container className="reading legal-page">
    <h1 className="complaint-print-hide">Libro de Reclamaciones</h1>
    {receipt ? <>
      <div className="complaint-print-hide">
        <p role="status">Recibimos tu hoja. Guarda una copia para tu seguimiento.</p>
        <button className="button button--primary" type="button" onClick={() => window.print()}>Imprimir o guardar como PDF</button>
      </div>
      <ComplaintSheet receipt={receipt} />
    </> : <>
      <ComplaintNotice />
      <ProviderDetails />
      <p>Utilizamos los datos de este formulario para registrar y atender tu solicitud. Para ejercer tus derechos sobre estos datos,
        escribe a <a href={'mailto:' + legalProvider.email}>{legalProvider.email}</a>. Evita incluir diagnósticos, historias clínicas o datos de tarjeta.</p>
      {localReview && <p id="complaint-local-review" className="legal-notice">Vista local de revisión. Puedes revisar los campos. El registro de hojas se habilitará al activar el Libro de Reclamaciones.</p>}
      {!legalProviderReady && <p className="legal-notice">El formulario estará habilitado cuando se confirme la identificación del proveedor.</p>}
      <form className="complaint-form" onSubmit={submit} autoComplete={localReview ? 'off' : undefined}>
        <fieldset disabled={busy}>
          <legend>1. Consumidor</legend>
          <div className="complaint-fields">
            <ContactFields prefix="consumer" />
            <label>Tipo de documento<select name="documentType"><option>DNI</option><option>CE</option><option>Pasaporte</option></select></label>
            <label>Número de documento<input name="document" maxLength={30} required /></label>
          </div>
          <label className="complaint-check"><input type="checkbox" checked={minor}
            onChange={event => setMinor(event.target.checked)} /> El consumidor es menor de edad</label>
        </fieldset>
        {minor && <fieldset disabled={busy}>
          <legend>Padre, madre o representante</legend>
          <div className="complaint-fields"><ContactFields prefix="representative" /></div>
        </fieldset>}
        <fieldset disabled={busy}>
          <legend>2. Servicio</legend>
          <div className="complaint-fields">
            <label>Servicio contratado o consultado<input name="service" maxLength={240} required /></label>
            <label>Monto reclamado en soles (si corresponde)<input name="amount" inputMode="decimal" maxLength={12} /></label>
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>3. Detalle y pedido</legend>
          <label>Tipo<select name="kind">
            <option value="reclamo">Reclamo sobre el servicio</option>
            <option value="queja">Queja sobre la atención</option>
          </select></label>
          <label>Detalle<textarea name="detail" rows={5} maxLength={3000} required /></label>
          <label>Pedido<textarea name="request" rows={3} maxLength={2000} required /></label>
          <label>Medio por el que deseas recibir la respuesta<select name="channel">
            <option value="email">Correo electrónico</option><option value="domicilio">Carta al domicilio indicado</option>
          </select></label>
          <label className="complaint-check"><input type="checkbox" name="emailCopyRequested" /> Solicito también una copia por correo electrónico.</label>
          <label className="complaint-check"><input type="checkbox" name="accepted" required /> Confirmo mi conformidad con la información registrada.</label>
        </fieldset>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button className="button button--primary" disabled={localReview || busy || !legalProviderReady}
          aria-describedby={localReview ? 'complaint-local-review' : undefined}>
          {busy ? 'Registrando…' : 'Registrar hoja'}
        </button>
      </form>
    </>}
  </Container></main>
}
