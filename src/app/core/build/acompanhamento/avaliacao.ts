import { resistenciasNaFase, type Elemento } from '../fases/fases'
import dados from '../fases/fases-do-jogo.json'
import type { NumerosDoConjunto } from '../motor-pob/motor-pob'

// Os valores mínimos de defesa que um personagem deveria ter na fase. O dano não entra: o que falta
// para ele aparece na comparação com a build seguida (mods, gemas e passivas).
export type MetaDaFase = { vidaMaisEscudo: number; resistenciaElemental: number; resistenciaCaos: number | null }

export type PontoFraco =
  { tipo: 'resistencia'; elemento: Elemento; tem: number; meta: number } | { tipo: 'vida'; tem: number; meta: number }

// Sem pontos fracos, o personagem está bem para a fase.
export type Veredito = {
  fase: string
  meta: MetaDaFase
  resistencias: Record<Elemento, number>
  pontosFracos: PontoFraco[]
}

const ELEMENTAIS: Elemento[] = ['fogo', 'frio', 'raio']

export function metaDaFase(fase: string): MetaDaFase {
  return (dados.fases.find((f) => f.id === fase) ?? dados.fases[0]).meta
}

// Quando o Client.txt não diz a fase, o nível do personagem dá uma ideia.
export function faseDoNivel(nivel: number): string {
  const fases = dados.fases.filter((f) => f.nivelInicial <= nivel)
  return (fases[fases.length - 1] ?? dados.fases[0]).id
}

export function avaliarPersonagem(numeros: NumerosDoConjunto, fase: string): Veredito {
  const meta = metaDaFase(fase)
  const resistencias = resistenciasNaFase(numeros.resistencias, fase)
  const pontosFracos: PontoFraco[] = []

  for (const elemento of ELEMENTAIS) {
    if (resistencias[elemento] < meta.resistenciaElemental) {
      pontosFracos.push({ tipo: 'resistencia', elemento, tem: resistencias[elemento], meta: meta.resistenciaElemental })
    }
  }
  if (meta.resistenciaCaos !== null && resistencias.caos < meta.resistenciaCaos) {
    pontosFracos.push({ tipo: 'resistencia', elemento: 'caos', tem: resistencias.caos, meta: meta.resistenciaCaos })
  }
  const vida = numeros.vida + numeros.escudoDeEnergia
  if (vida < meta.vidaMaisEscudo) pontosFracos.push({ tipo: 'vida', tem: vida, meta: meta.vidaMaisEscudo })

  return { fase, meta, resistencias, pontosFracos }
}
