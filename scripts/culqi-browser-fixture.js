// Stand-in for the SDK boundary. This file is only served by the loopback dev server.
if (location.hostname === '127.0.0.1') {
  window.CulqiCheckout = class {
    constructor(_key, config) {
      this.config = config
    }
    open() {
      const { settings, options } = this.config
      if (settings.amount !== 6000 || settings.currency !== 'PEN' || !options.paymentMethods.tarjeta
        || options.paymentMethods.yape) throw new Error('Modo de prueba inesperado')
      this.panel = document.createElement('fieldset')
      const title = document.createElement('legend')
      title.textContent = 'Tarjeta de prueba · Simulación local'
      this.panel.append(title)
      const label = document.createElement('label')
      label.textContent = 'Resultado simulado'
      const choices = document.createElement('select')
      for (const [index, name] of ['Aprobado', 'Rechazado', 'REVIEW', 'Verificación interrumpida'].entries()) {
        choices.add(new Option(name, String(index)))
      }
      label.append(choices)
      const pay = document.createElement('button')
      pay.type = 'button'
      pay.textContent = 'Simular pago con tarjeta'
      pay.onclick = () => {
        this.token = { id: 'tkn_test_' + '0'.repeat(15) + choices.value }
        this.culqi()
      }
      this.panel.append(label, pay)
      document.querySelector(options.container).append(this.panel)
    }
    close() {
      this.panel?.remove()
    }
  }
}
