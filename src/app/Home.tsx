import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, CalendarDays, Check, Clock3, Download, FileText, Flower2, HeartHandshake, Leaf, LockKeyhole, Monitor, ShieldCheck, Sparkles, Sprout, Waves, Wind } from 'lucide-react'
import { materialDownloadUrl, type SupportMaterial } from '../../shared/support-material'
import { services } from '../config/booking'
import { site } from '../config/site'
import { articles, getFaq, home, methodology } from '../content/editorial'
import { Accordion, Badge, BookLink, Container, Portrait, SectionHeading } from '../components/ui'
import { priceLabel } from '../booking/format'

const { professional } = site
const areaIcons = [Wind, Waves, Sprout, HeartHandshake, ShieldCheck, Sparkles, Leaf]
const trustItems = [[HeartHandshake, 'Atención personalizada'], [Sprout, 'Enfoque TREC'], [Monitor, 'Terapia online'], [LockKeyhole, 'Respeto y confidencialidad']] as const

function Hero() {
  return <>
    <section className="hero">
      <Container className="hero-layout">
        <div className="hero-copy">
          <h1>{home.title} <span>{home.titleEmphasis}</span></h1>
          <p className="hero-intro"><span className="section-label hero-label">Psicología y terapia online</span>Soy {professional.shortName}, {professional.title.toLowerCase()}. {home.introduction}</p>
          <div className="hero-actions"><BookLink /><a className="text-link" href="#enfoque">Conoce mi enfoque <ArrowDown size={16} aria-hidden="true" /></a></div>
          <div className="hero-meta"><Monitor size={16} aria-hidden="true" /><span>Atención virtual para {professional.audience.toLowerCase()}</span></div>
        </div>
        <figure className="hero-figure">
          <span className="portrait-outline" aria-hidden="true" />
          <div className="hero-image"><Portrait photo={professional.photos.hero} eager sizes="(max-width: 760px) 87vw, 480px" /></div>
          <span className="portrait-flower" aria-hidden="true"><Flower2 size={49} strokeWidth={0.8} /></span>
          <figcaption><Flower2 size={28} strokeWidth={1.1} aria-hidden="true" /><span><strong>{professional.shortName}</strong><small>{professional.title} <span aria-hidden="true">/</span> {professional.registration}</small></span></figcaption>
        </figure>
      </Container>
    </section>
    <div className="trust-band"><Container><ul>{trustItems.map(([Icon, label]) => <li key={label}><Icon size={21} strokeWidth={1.55} aria-hidden="true" />{label}</li>)}</ul></Container></div>
  </>
}

function About() {
  return <section id="sobre-mi" className="section">
    <Container className="about-layout">
      <figure className="about-photo"><Portrait photo={professional.photos.about} /><Flower2 aria-hidden="true" size={66} strokeWidth={0.65} /></figure>
      <div>
        <SectionHeading label="Sobre mí" title={`Hola, soy ${professional.firstName}.`}><p className="lead">{home.aboutSubtitle}</p></SectionHeading>
        {home.about.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        <dl className="bio-facts"><div><dt>Profesional</dt><dd>{professional.name}</dd></div><div><dt>Colegiatura indicada</dt><dd>{professional.registration}</dd></div><div><dt>Enfoque</dt><dd>{professional.approach}</dd></div><div><dt>Modalidad y público</dt><dd>{professional.modality} para {professional.audience.toLowerCase()}</dd></div></dl>
        <a className="text-link" href={professional.linkedin}>Perfil profesional en LinkedIn <ArrowUpRight size={17} aria-hidden="true" /></a>
      </div>
    </Container>
  </section>
}

function Methodology() {
  const [active, setActive] = useState(0)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  function handleKeys(event: KeyboardEvent<HTMLButtonElement>) {
    const count = methodology.steps.length
    const key = event.key
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    const next = key === 'Home' ? 0 : key === 'End' ? count - 1 : (active + (key === 'ArrowLeft' ? -1 : 1) + count) % count
    setActive(next)
    tabs.current[next]?.focus()
  }
  return <section id="enfoque" className="section methodology">
    <Container className="methodology-layout">
      <div><SectionHeading label="Mi enfoque terapéutico" title={methodology.title}><p className="lead">{professional.approach} (TREC)</p></SectionHeading>
        <p>{methodology.description}</p><a href={methodology.source} className="text-link">Fuente del modelo <ArrowUpRight size={16} aria-hidden="true" /></a></div>
      <div className="abc">
        <h3>El modelo ABC</h3>
        <div className="abc-tabs" role="tablist" aria-label="Modelo ABC">
          {methodology.steps.map((item, index) => <button key={item.letter} ref={node => { tabs.current[index] = node }} id={`abc-tab-${index}`}
            type="button" role="tab" aria-selected={active === index} aria-controls={`abc-panel-${index}`} tabIndex={active === index ? 0 : -1}
            onClick={() => setActive(index)} onKeyDown={handleKeys}><span>{item.letter}</span>{item.title}</button>)}
        </div>
        {methodology.steps.map((item, index) => <div key={item.letter} className="abc-panel" role="tabpanel" id={`abc-panel-${index}`} aria-labelledby={`abc-tab-${index}`} tabIndex={0} hidden={active !== index}>
          <p>{item.meaning}</p><blockquote>“{item.example}”</blockquote>
        </div>)}
        <Accordion title="Explora una interpretación más flexible"><p>“{methodology.alternative}”</p><p>{methodology.extension}</p></Accordion>
        <small>Ejemplo educativo. Cada situación requiere una valoración profesional.</small>
      </div>
    </Container>
  </section>
}

function SupportMaterials() {
  const [materials, setMaterials] = useState<SupportMaterial[] | 'unavailable'>()
  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/commercial/materiales', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('materiales')
        return response.json() as Promise<SupportMaterial[]>
      })
      .then(rows => { if (!controller.signal.aborted) setMaterials(rows) })
      .catch(() => { if (!controller.signal.aborted) setMaterials('unavailable') })
    return () => controller.abort()
  }, [])

  return <section id="material-de-apoyo" className="section support-materials" aria-labelledby="materials-heading">
    <Container>
      <h2 id="materials-heading">Material de apoyo</h2>
      {materials === undefined ? <>
        <p className="sr-only" role="status">Cargando material de apoyo…</p>
        <div className="materials-grid" aria-hidden="true">
          {[0, 1, 2].map(item => <div className="material-card material-skeleton" key={item}><span /><span /><span /></div>)}
        </div>
      </> : materials === 'unavailable' ? <p>El material de apoyo no está disponible en este momento.</p>
        : materials.length ? <ul className="materials-grid">
          {materials.map(material => <li className="material-card" key={material.id}>
            <div className="material-icon"><FileText size={24} aria-hidden="true" /></div>
            <h3>{material.title}</h3>
            {material.description && <p>{material.description}</p>}
            <a className="text-link" href={materialDownloadUrl(material.id)} aria-label={'Descargar ' + material.title + ' en PDF'}>
              Descargar PDF <Download size={16} aria-hidden="true" />
            </a>
          </li>)}
        </ul> : <p>Aún no hay materiales publicados.</p>}
    </Container>
  </section>
}

export default function Home() {
  const service = services.find(item => item.active)
  return <main id="contenido">
    <Hero />
    <About />
    <Methodology />
    <section id="terapia" className="section">
      <Container className="areas-layout">
        <SectionHeading label="Acompañamiento psicológico" title="¿En qué puedo acompañarte?"><p>Algunas áreas que podemos explorar según tus necesidades.</p></SectionHeading>
        <ul className="areas-list">{home.areas.map(([title, description], index) => {
          const Icon = areaIcons[index % areaIcons.length]
          return <li key={title}><Icon size={23} strokeWidth={1.5} aria-hidden="true" /><div><h3>{title}</h3><p>{description}</p></div></li>
        })}</ul>
      </Container>
    </section>
    <section className="section benefits"><Container className="benefits-layout">
      <div><Flower2 size={57} strokeWidth={0.9} aria-hidden="true" /><SectionHeading title="Cuidar tu salud mental también es cuidar de ti." /><p>Cada proceso es individual. Puedes buscar acompañamiento antes de que una situación se vuelva insostenible.</p></div>
      <ul>{home.benefits.map(benefit => <li key={benefit}><Check size={20} aria-hidden="true" />{benefit}</li>)}</ul>
    </Container></section>
    <section className="section online"><Container>
      <SectionHeading label="Cómo funciona" title="Tu proceso puede comenzar desde donde estés." />
      <ol className="online-steps">{home.steps.map(([title, detail], index) => <li key={title}><span aria-hidden="true">{index + 1}</span><h3>{title}</h3><p>{detail}</p></li>)}</ol>
      {service && <div className="service-line"><div><h3>{service.name}</h3><p><Monitor size={16} aria-hidden="true" />Espacio privado y conexión a Internet <Clock3 size={16} aria-hidden="true" />{service.duration} minutos</p></div><div><strong>{priceLabel(service.price)}</strong><br /><Badge>Valores referenciales</Badge></div><BookLink /></div>}
      {professional.photos.session && <Portrait photo={professional.photos.session} className="session-photo" />}
    </Container></section>
    <section className="section learning"><Container>
      <SectionHeading title="Un espacio para aprender sobre salud mental." />
      <div className="article-list">{articles.map(([title, detail]) => <Accordion key={title} title={title}><p>{detail}</p></Accordion>)}</div>
    </Container></section>
    <SupportMaterials />
    <section id="preguntas" className="section"><Container className="faq-layout">
      <SectionHeading label="Antes de empezar" title="Preguntas frecuentes." />
      <div>{getFaq(service?.duration).map(([question, answer]) => <Accordion key={question} title={question}><p>{answer}</p></Accordion>)}</div>
    </Container></section>
    <section className="section final-cta"><Container>
      <CalendarDays size={31} strokeWidth={1.3} aria-hidden="true" /><SectionHeading title="Dar el primer paso también es una forma de cuidarte." />
      <p>Consulta los horarios disponibles y elige el momento que mejor se adapte a ti.</p>
      <div className="hero-actions"><BookLink /><a href="#enfoque" className="text-link">Conoce más sobre mi enfoque <ArrowRight size={16} aria-hidden="true" /></a></div>
    </Container></section>
  </main>
}
