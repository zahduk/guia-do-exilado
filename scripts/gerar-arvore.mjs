// Gera public/data/arvore.json a partir da árvore de passivas do PoB (a versão mais nova em TreeData):
// a posição de cada passiva (como o PoB calcula), o tipo, o ícone, o texto e as ligações (retas ou arcos).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const raiz = join(import.meta.dirname, '..')
const pastaDasArvores = join(raiz, 'vendor', 'motor-pob', 'pob', 'src', 'TreeData')
const destino = join(raiz, 'public', 'data', 'arvore.json')

const versoes = readdirSync(pastaDasArvores)
  .filter((v) => /^\d+_\d+$/.test(v) && existsSync(join(pastaDasArvores, v, 'tree.json')))
  .sort((a, b) => {
    const [a1, a2] = a.split('_').map(Number)
    const [b1, b2] = b.split('_').map(Number)
    return a1 - b1 || a2 - b2
  })
const versao = versoes.at(-1)
if (!versao) throw new Error(`Nenhuma árvore em ${pastaDasArvores}`)

const arvore = JSON.parse(readFileSync(join(pastaDasArvores, versao, 'tree.json'), 'utf8'))
const raios = arvore.constants.orbitRadii
const angulos = arvore.constants.orbitAnglesByOrbit

// Tipos: 0 normal, 1 notável, 2 keystone, 3 encaixe de joia, 4 início de classe, 5 início de ascendência.
function tipo(no) {
  if (no.isKeystone) return 2
  if (no.isNotable) return 1
  if (no.isJewelSocket) return 3
  if (no.classesStart) return 4
  if (no.isAscendancyStart) return 5
  return 0
}

const icones = []
const indiceDoIcone = new Map()
function icone(caminho) {
  if (!caminho) return -1
  const limpo = caminho.replace(/\.dds$/i, '')
  if (!indiceDoIcone.has(limpo)) {
    indiceDoIcone.set(limpo, icones.length)
    icones.push(limpo)
  }
  return indiceDoIcone.get(limpo)
}

const ascendencias = []
const indiceDaAscendencia = new Map()
function ascendencia(nome) {
  if (!nome) return -1
  if (!indiceDaAscendencia.has(nome)) {
    indiceDaAscendencia.set(nome, ascendencias.length)
    ascendencias.push(nome)
  }
  return indiceDaAscendencia.get(nome)
}

const posicoes = new Map()
const nos = []
for (const [id, no] of Object.entries(arvore.nodes)) {
  // Os grupos são uma lista (do Lua, que conta a partir de 1).
  const grupo = arvore.groups[no.group - 1]
  if (!grupo || no.orbit === undefined) continue
  const angulo = angulos[no.orbit][no.orbitIndex]
  const raio = raios[no.orbit]
  const x = grupo.x + Math.sin(angulo) * raio
  const y = grupo.y - Math.cos(angulo) * raio
  posicoes.set(Number(id), { x, y, grupo: no.group, orbita: no.orbit, angulo, asc: no.ascendancyName ?? null, inicio: !!no.classesStart })
  // [id, x, y, tipo, ícone, ascendência, nome, linhas do texto]
  nos.push([Number(id), Math.round(x), Math.round(y), tipo(no), icone(no.icon), ascendencia(no.ascendancyName), no.name ?? '', no.stats ?? []])
}

// Ligações como o PoB: arco quando a ligação tem órbita ou quando os dois estão na mesma órbita do mesmo grupo;
// reta no resto. Nada entre ascendências diferentes nem saindo do início de classe para a ascendência.
// [a, b] reta; [a, b, cx, cy, raio] arco (o app desenha o arco menor entre os dois).
const ligacoes = []
const vistas = new Set()
for (const [id, no] of Object.entries(arvore.nodes)) {
  const a = posicoes.get(Number(id))
  if (!a) continue
  for (const c of no.connections ?? []) {
    const b = posicoes.get(c.id)
    if (!b || a.asc !== b.asc) continue
    const chave = [Number(id), c.id].sort((x, y) => x - y).join('-')
    if (vistas.has(chave)) continue
    vistas.add(chave)
    const orbita = Math.abs(c.orbit ?? 0)
    if (orbita !== 0 && raios[orbita]) {
      const r = raios[orbita]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.hypot(dx, dy)
      if (dist < r * 2) {
        const perp = Math.sqrt(r * r - (dist * dist) / 4) * (c.orbit > 0 ? 1 : -1)
        const cx = a.x + dx / 2 + perp * (dy / dist)
        const cy = a.y + dy / 2 - perp * (dx / dist)
        ligacoes.push([Number(id), c.id, Math.round(cx), Math.round(cy), r])
        continue
      }
    } else if (a.grupo === b.grupo && a.orbita === b.orbita && a.orbita !== 0) {
      const g = arvore.groups[a.grupo - 1]
      ligacoes.push([Number(id), c.id, Math.round(g.x), Math.round(g.y), raios[a.orbita]])
      continue
    }
    ligacoes.push([Number(id), c.id])
  }
}

writeFileSync(destino, JSON.stringify({ versao, icones, ascendencias, nos, ligacoes }))
console.log(`Árvore ${versao}: ${nos.length} passivas, ${ligacoes.length} ligações -> ${destino}`)
