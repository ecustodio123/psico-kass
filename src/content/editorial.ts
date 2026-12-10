export const home = {
  title: 'Un espacio para',
  titleEmphasis: 'comprenderte y crecer.',
  introduction: 'Te acompaño a comprender tus pensamientos, emociones y conductas desde la Terapia Racional Emotiva Conductual.',
  aboutSubtitle: 'Un acompañamiento psicológico desde la comprensión y el respeto.',
  about: [
    'Te acompaño a explorar la relación entre tus pensamientos, emociones y conductas.',
    'En terapia puedes conocerte mejor y desarrollar herramientas para afrontar los desafíos cotidianos.',
    'Avanzamos según tus necesidades, circunstancias y ritmo.',
  ],
  areas: [
    ['Ansiedad y preocupaciones', 'Comprende cómo respondes a la incertidumbre.'],
    ['Estrés cotidiano', 'Identifica qué situaciones te sobrecargan.'],
    ['Autoestima y autoconocimiento', 'Reconoce tus necesidades y fortalezas.'],
    ['Regulación emocional', 'Explora cómo entiendes y expresas emociones.'],
    ['Relaciones interpersonales', 'Reflexiona sobre tus vínculos y límites.'],
    ['Autoexigencia y perfeccionismo', 'Explora expectativas y respuestas más flexibles.'],
    ['Adaptación a cambios personales', 'Adáptate a cambios a tu ritmo.'],
  ],
  benefits: [
    'Comprender mejor tus emociones', 'Identificar patrones de pensamiento', 'Desarrollar herramientas de afrontamiento',
    'Fortalecer el autoconocimiento', 'Mejorar la comunicación', 'Afrontar cambios y desafíos personales',
  ],
  steps: [
    ['Elige tu horario', 'Consulta la disponibilidad.'],
    ['Reserva tu sesión', 'Completa los datos de contacto de prueba.'],
    ['Confirma tu reserva', 'Revisa tu selección y simula el pago.'],
    ['Conéctate a tu sesión', 'La versión comercial incluiría instrucciones para conectarte.'],
  ],
}

export const methodology = {
  title: 'Comprender lo que pensamos puede transformar cómo afrontamos lo que sentimos.',
  description: 'La TREC, desarrollada por Albert Ellis, explora cómo nuestras interpretaciones influyen en emociones y conductas, considerando las circunstancias de cada persona.',
  steps: [
    { letter: 'A', title: 'Acontecimiento', meaning: 'Lo que sucede en nuestra vida.', example: 'Recibo una crítica en el trabajo.' },
    { letter: 'B', title: 'Creencias', meaning: 'Cómo interpretamos lo que sucede.', example: 'Pienso que no puedo cometer errores y que debo hacerlo todo perfectamente.' },
    { letter: 'C', title: 'Consecuencias', meaning: 'Las emociones y conductas ligadas a esa interpretación.', example: 'Experimento ansiedad y comienzo a evitar nuevas responsabilidades.' },
  ],
  alternative: 'Puedo reconocer mis errores, aprender de ellos y continuar desarrollándome sin exigir perfección.',
  extension: 'En terapia, el paso D explora y cuestiona ciertas creencias. El paso E busca desarrollar creencias más flexibles y efectivas.',
  source: 'https://albertellis.org/rebt-international-excellence-research-network/',
}

export const articles = [
  ['¿Qué es la TREC?', 'La Terapia Racional Emotiva Conductual propone observar cómo interpretamos lo que nos pasa. En terapia podemos practicar formas más flexibles de responder ante situaciones difíciles.'],
  ['Mitos sobre acudir a terapia', 'Puedes buscar acompañamiento en momentos de cambio o cuando quieres comprenderte mejor. Cada persona puede explorar sus objetivos y su ritmo en el proceso.'],
  ['Comprender la autoexigencia', 'Hay una diferencia entre querer hacer algo bien y sentir que todo tiene que salir perfecto. Observar ese cambio en el lenguaje puede ayudar a reconocer expectativas rígidas.'],
]

export function getFaq(duration?: number) {
  return [
    ['¿Qué es la Terapia Racional Emotiva Conductual?', 'Es un enfoque que explora la relación entre nuestras creencias, emociones y conductas para desarrollar formas más flexibles de responder.'],
    ['¿Necesito estar atravesando una crisis para ir a terapia?', 'Puedes buscar acompañamiento para conocerte mejor, desarrollar herramientas personales o afrontar cambios cotidianos.'],
    ['¿Cómo funcionan las sesiones online?', 'Las sesiones se realizan de forma virtual. Necesitas conexión a Internet y un espacio privado donde puedas conversar con tranquilidad.'],
    ...(duration ? [['¿Cuánto dura una sesión?', `La duración referencial de la sesión en esta demostración es de ${duration} minutos.`]] : []),
    ['¿La terapia es confidencial?', 'La atención psicológica se rige por principios de confidencialidad y por los límites éticos y legales aplicables.'],
    ['¿Cómo puedo reservar?', 'Elige una fecha y un horario, completa los datos de prueba y confirma la simulación de pago.'],
    ['¿Puedo cambiar o cancelar una cita?', 'Puedes salir del flujo de demostración en cualquier momento. Las políticas comerciales de cambio y cancelación están pendientes de definición por la profesional.'],
    ['¿Atiendes emergencias psicológicas?', 'El servicio está pensado para sesiones programadas. Ante un peligro inmediato, contacta con los servicios de emergencia de tu localidad.'],
  ]
}
