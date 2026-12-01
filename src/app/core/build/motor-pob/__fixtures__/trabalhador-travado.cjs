// Trabalhador falso que inicia mas nunca responde: simula o PoB travado num cálculo.
process.send({ tipo: 'pronto' })
setInterval(() => {}, 1000)
process.on('disconnect', () => process.exit(0))
