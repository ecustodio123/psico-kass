import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CircleAlert, CircleCheck, LoaderCircle, Plus, X } from 'lucide-react'
import type { Photo } from '../config/site'

export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`site-container ${className}`}>{children}</div>
}

export function Button({ className = '', variant = 'primary', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'quiet' }) {
  return <button type="button" className={`button button--${variant} ${className}`} {...props} />
}

export function BookLink({ children = 'Agenda tu sesión', className = '' }: { children?: ReactNode; className?: string }) {
  return <Link className={`button button--primary ${className}`} to="/reservar">{children}<ArrowRight size={17} aria-hidden="true" /></Link>
}

export function IconButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`icon-button ${props.className ?? ''}`} />
}

export function SectionHeading({ title, label, children }: { title: string; label?: string; children?: ReactNode }) {
  return <div className="section-heading">
    {label && <p className="section-label">{label}</p>}
    <h2>{title}</h2>
    {children}
  </div>
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="badge">{children}</span>
}

export function Accordion({ title, children }: { title: string; children: ReactNode }) {
  return <details className="accordion">
    <summary>{title}<Plus size={19} aria-hidden="true" /></summary>
    <div className="accordion-body">{children}</div>
  </details>
}

export function Dialog({ title, children, onClose, drawer = false }: { title: string; children: ReactNode; onClose: () => void; drawer?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    const opener = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={dialog} className={drawer ? 'drawer' : 'modal'} aria-label={title} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="dialog-heading"><h2>{title}</h2><IconButton aria-label="Cerrar" onClick={onClose}><X size={21} aria-hidden="true" /></IconButton></div>
    {children}
  </dialog>
}

export function Portrait({ photo, eager = false, sizes, className }: { photo?: Photo; eager?: boolean; sizes?: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  if (!photo || failed) return <div className={`portrait-placeholder ${className ?? ''}`}>Fotografía pendiente</div>
  return <img className={className} src={photo.src} srcSet={photo.srcSet} sizes={sizes} alt={photo.alt}
    width={photo.width} height={photo.height} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'}
    decoding={eager ? 'auto' : 'async'} onError={() => setFailed(true)} />
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="empty-state">{children}</div>
}

export function LoadingState({ children }: { children: ReactNode }) {
  return <p className="status" role="status"><LoaderCircle className="spinner" size={19} aria-hidden="true" />{children}</p>
}

export function ErrorState({ children }: { children: ReactNode }) {
  return <div className="status status--error" role="alert"><CircleAlert size={20} aria-hidden="true" /><div>{children}</div></div>
}

export function SuccessState({ children }: { children: ReactNode }) {
  return <div className="status status--success"><CircleCheck size={20} aria-hidden="true" />{children}</div>
}
