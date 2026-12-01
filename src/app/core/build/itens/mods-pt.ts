// Mods dos itens em português: o PoB traz o texto em inglês com os valores ("+41 to maximum Life"). A lista de
// modificadores do site de trade existe nas duas línguas com o mesmo id; o texto em inglês acha o id e o em
// português recebe os mesmos números ("+41 de Vida máxima").
import { statKey } from '../../item-lang'

type Grupos = { entries: { id: string; text: string }[] }[]
export type ModsEmPortugues = Map<string, string[]>

const NUMERO = /[+-]?\d+(?:\.\d+)?/g

export function montarModsEmPortugues(ingles: Grupos, portugues: Grupos): ModsEmPortugues {
  const ptPorId = new Map<string, string>()
  for (const g of portugues) for (const e of g.entries) ptPorId.set(e.id, e.text)
  const mapa: ModsEmPortugues = new Map()
  const juntar = (en: string, pt: string) => {
    const chave = statKey(en)
    const lista = mapa.get(chave) ?? []
    if (!lista.includes(pt)) lista.push(pt)
    mapa.set(chave, lista)
  }
  for (const g of ingles) {
    for (const e of g.entries) {
      const pt = ptPorId.get(e.id)
      if (!pt) continue
      juntar(e.text, pt)
      // Mod de várias linhas: o item traz uma linha por vez.
      const en = e.text.split('\n')
      const pl = pt.split('\n')
      if (en.length > 1 && en.length === pl.length) en.forEach((l, i) => juntar(l, pl[i]))
    }
  }
  return mapa
}

// Põe os números do mod em inglês no texto em português, na ordem. O sinal segue o número: "+#" com -2 vira "-2".
function preencher(pt: string, numeros: string[]): string | null {
  const partes = pt.split('#')
  if (partes.length - 1 !== numeros.length) return null
  let texto = partes[0]
  for (let i = 0; i < numeros.length; i++) {
    const n = numeros[i]
    const negativo = n.startsWith('-')
    const valor = n.replace(/^[+-]/, '')
    const sinal = texto.at(-1)
    if (sinal === '+' || sinal === '-') texto = texto.slice(0, -1) + (negativo ? '-' : sinal) + valor
    // O texto em português às vezes vem sem o sinal: fica o do item ("+77").
    else texto += (negativo ? '-' : n.startsWith('+') ? '+' : '') + valor
    texto += partes[i + 1]
  }
  return texto
}

// O mod em português, ou null quando a lista do trade não conhece o mod (aí fica o texto em inglês).
export function modEmPortugues(texto: string, mapa: ModsEmPortugues): string | null {
  const candidatos = mapa.get(statKey(texto))
  if (!candidatos?.length) return null
  const numeros = texto.match(NUMERO) ?? []
  for (const pt of candidatos) {
    const r = preencher(pt, numeros)
    if (r !== null) return r
  }
  return null
}
