import { useEffect, useState } from 'react'
import { CalendarDays, Flower2, Menu } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { navigation, site } from '../config/site'
import { businessHours } from '../config/booking'
import { Container, Dialog, IconButton } from './ui'

const { brand, professional } = site

function Wordmark() {
  return <Link to="/" className="wordmark" aria-label={`${brand.name} — Inicio`}>
    {brand.logo ? <img src={brand.logo} alt={brand.name} /> : <><Flower2 size={25} strokeWidth={1.45} aria-hidden="true" />{brand.wordmark}</>}
  </Link>
}

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const location = useLocation()
  const current = location.pathname + location.hash
  return navigation.map(([label, href]) => <Link key={href} to={href} onClick={onNavigate} aria-current={current === href ? 'page' : undefined}>{label}</Link>)
}

export function Header() {
  const [menu, setMenu] = useState(false)
  return <header className="site-header">
    <Container className="header-inner">
      <Wordmark />
      <nav className="desktop-nav" aria-label="Navegación principal"><Nav /></nav>
      <div className="header-actions">
        <Link to="/reservar" className="button button--outline header-book"><CalendarDays size={17} aria-hidden="true" />Agendar sesión</Link>
        <IconButton className="mobile-menu" aria-label="Abrir menú" aria-expanded={menu} onClick={() => setMenu(true)}><Menu size={22} aria-hidden="true" /></IconButton>
      </div>
    </Container>
    {menu && <Dialog title="Menú" drawer onClose={() => setMenu(false)}>
      <nav className="drawer-nav" aria-label="Navegación principal"><Nav onNavigate={() => setMenu(false)} /></nav>
    </Dialog>}
  </header>
}

const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
function describeHours() {
  const groups: { first: number; last: number; hours: string }[] = []
  for (const [key, ranges] of Object.entries(businessHours).sort(([a], [b]) => (Number(a) || 7) - (Number(b) || 7))) {
    const day = Number(key) || 7
    const hours = (ranges ?? []).map(range => `${range.start}–${range.end}`).join(', ')
    const previous = groups.at(-1)
    if (!hours) continue
    if (previous && previous.last === day - 1 && previous.hours === hours) previous.last = day
    else groups.push({ first: day, last: day, hours })
  }
  return groups.map(({ first, last, hours }) => `${days[first % 7]}${first === last ? '' : `–${days[last % 7]}`} ${hours}`)
}

export function Footer() {
  return <footer className="site-footer">
    <Container>
      <div className="footer-grid">
        <div><Wordmark /><p>{professional.name}<br />{professional.registration}</p></div>
        <div><h2>Atención</h2><p>{professional.modality}<br />{describeHours().map(hours => <span className="block" key={hours}>{hours}</span>)}</p></div>
        <div><h2>Encuéntrame</h2><div className="socials">
          <a href={professional.instagram} aria-label="Instagram">Instagram</a>
          <a href={professional.linkedin} aria-label="LinkedIn">LinkedIn</a>
          {professional.whatsapp && <a href={professional.whatsapp}>WhatsApp</a>}
        </div></div>
      </div>
      <div className="footer-bottom">
        <span>Pagos en línea procesados por Culqi.</span>
        <nav className="footer-legal" aria-label="Información legal">
          <Link to="/terminos-y-condiciones">Términos y condiciones</Link>
          <Link to="/politica-de-devoluciones">Política de devoluciones</Link>
          <Link to="/privacidad">Privacidad</Link>
          <Link className="complaints-notice-link" to="/libro-de-reclamaciones">
            <img src="/images/legal/libro-de-reclamaciones.png" alt="Libro de Reclamaciones" width={160} height={90} />
          </Link>
        </nav>
      </div>
    </Container>
  </footer>
}

export function PageFocus() {
  const { pathname, hash, search } = useLocation()
  useEffect(() => {
    const titles: Record<string, string> = {
      '/privacidad': 'Privacidad',
      '/terminos-y-condiciones': 'Términos y condiciones',
      '/politica-de-devoluciones': 'Política de devoluciones',
      '/libro-de-reclamaciones': 'Libro de Reclamaciones',
      '/reservar/pago': 'Pago de demostración',
      '/reservar/confirmacion': 'Confirmación',
      '/reservar': 'Reserva',
    }
    const title = titles[pathname]
    document.title = title ? `${title} | ${site.brand.name}` : site.title
    let observer: MutationObserver | undefined
    function moveFocus() {
      const target = hash ? document.getElementById(hash.slice(1)) : document.querySelector('main h1')
      if (!(target instanceof HTMLElement)) return false
      target.setAttribute('tabindex', '-1')
      if (hash) {
        target.focus({ preventScroll: true })
        target.scrollIntoView()
      } else {
        window.scrollTo(0, 0)
        if (pathname !== '/') target.focus({ preventScroll: true })
      }
      return true
    }
    if (!moveFocus()) {
      observer = new MutationObserver(() => { if (moveFocus()) observer?.disconnect() })
      observer.observe(document.getElementById('root')!, { childList: true, subtree: true })
    }
    return () => observer?.disconnect()
  }, [pathname, hash, search])
  return null
}
