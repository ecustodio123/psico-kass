export interface Photo {
  src: string
  alt: string
  width: number
  height: number
  srcSet?: string
}

export interface ProfessionalProfile {
  name: string
  shortName: string
  firstName: string
  title: string
  registration: string
  approach: string
  modality: string
  audience: string
  instagram: string
  linkedin: string
  whatsapp?: string
  photos: { hero: Photo; about: Photo; session?: Photo }
}

export interface BrandConfiguration {
  name: string
  wordmark: string
  studio: string
  logo?: string
}

const brand: BrandConfiguration = { name: 'Psico Kass', wordmark: 'psico kass.', studio: 'Kafka Tech' }

const professional: ProfessionalProfile = {
  name: 'Kassandra Edith Carrera Llontop',
  shortName: 'Kassandra Carrera',
  firstName: 'Kassandra',
  title: 'Psicóloga',
  registration: 'C.Ps.P. 69201',
  approach: 'Terapia Racional Emotiva Conductual',
  modality: 'Atención psicológica virtual',
  audience: 'Adolescentes y adultos',
  instagram: 'https://www.instagram.com/psicologikass/',
  linkedin: 'https://pe.linkedin.com/in/kassandra-edith-carrera-llontop-4a9729216',
  photos: {
    hero: {
      src: '/images/professional/kassandra-hero.webp',
      srcSet: '/images/professional/kassandra-hero-small.webp 540w, /images/professional/kassandra-hero.webp 960w',
      alt: 'Kassandra Carrera sonríe en un parque',
      width: 960,
      height: 960,
    },
    about: {
      src: '/images/professional/kassandra-about.webp',
      alt: 'Retrato de Kassandra Carrera',
      width: 200,
      height: 200,
    },
  },
}

export const site = {
  brand,
  professional,
  title: `${brand.name} | Terapia psicológica online`,
  description: `Acompañamiento psicológico virtual para adolescentes y adultos con ${professional.shortName}. Explora el enfoque TREC y la demo de reservas.`,
  indexable: false,
  locale: 'es-PE',
  currency: 'PEN',
  timeZone: 'America/Lima',
  timeZoneLabel: 'Hora de Lima (Perú)',
  demoNotice: `Sitio web de demostración desarrollado por ${brand.studio}. Las reservas y los pagos son simulados.`,
}

export const navigation = [
  ['Inicio', '/'],
  ['Sobre mí', '/#sobre-mi'],
  ['Enfoque TREC', '/#enfoque'],
  ['Terapia psicológica', '/#terapia'],
  ['Preguntas frecuentes', '/#preguntas'],
]
