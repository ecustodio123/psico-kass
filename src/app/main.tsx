import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import '../styles/globals.css'
import Home from './Home'
import { Footer, Header, PageFocus } from '../components/Layout'
import { Container, LoadingState } from '../components/ui'

const Booking = lazy(() => import('../booking/Booking'))
const Privacy = lazy(() => import('./Privacy'))

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter useTransitions={false}>
    <a className="skip-link" href="#contenido">Saltar al contenido</a>
    <Header />
    <PageFocus />
    <Suspense fallback={<main id="contenido" className="section"><Container><LoadingState>Cargando página…</LoadingState></Container></main>}>
      <Routes>
        <Route index element={<Home />} />
        <Route path="/reservar/*" element={<Booking />} />
        <Route path="/privacidad" element={<Privacy />} />
        <Route path="*" element={<main id="contenido" className="section"><Container><h1>Página no encontrada</h1><Link to="/" className="text-link">Volver al inicio</Link></Container></main>} />
      </Routes>
    </Suspense>
    <Footer />
  </BrowserRouter></StrictMode>,
)
