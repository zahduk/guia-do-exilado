// Roda o motor PoB de verdade nas builds de src/core/build/__fixtures__ e grava as respostas em
// calculos-gravados.json. Os testes de "importar build" usam essas respostas no lugar do motor.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { fork } from 'node:child_process'

const raiz = join(import.meta.dirname, '..')
const pastaFixtures = join(raiz, 'src', 'app', 'core', 'build', 'build', '__fixtures__')
const filho = fork(join(raiz, 'electron', 'motor-pob', 'trabalhador.cjs'), [join(raiz, 'vendor', 'motor-pob', 'pob')], {
  stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
})

const fixtures = readdirSync(pastaFixtures).filter((f) => f.endsWith('.txt'))
const gravados = {}
let proxima = 0

function pedirProxima() {
  if (proxima === fixtures.length) {
    writeFileSync(join(pastaFixtures, 'calculos-gravados.json'), JSON.stringify(gravados, null, 2) + '\n')
    console.log(`Gravados ${fixtures.length} cálculos`)
    filho.kill()
    return
  }
  const codigo = readFileSync(join(pastaFixtures, fixtures[proxima]), 'utf8').trim()
  const xml = inflateSync(Buffer.from(codigo.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString('utf8')
  filho.send({ id: proxima, xml })
}

filho.on('message', (mensagem) => {
  if (mensagem.tipo === 'falha-ao-iniciar') throw new Error(mensagem.erro)
  if (mensagem.tipo === 'pronto') return pedirProxima()
  if (!mensagem.ok) throw new Error(`${fixtures[mensagem.id]}: ${mensagem.erro}`)
  gravados[fixtures[mensagem.id]] = mensagem.calculo
  proxima++
  pedirProxima()
})
