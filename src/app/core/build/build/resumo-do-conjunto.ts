import { explicarGema, type BaseDeExplicacoes, type GemaExplicada, type PapelDaSkill } from '../gemas/gemas'
import type { NumerosDoConjunto, TipoDeDano } from '../motor-pob/motor-pob'

const nomeDoTipo: Record<TipoDeDano, string> = { fisico: 'físico', fogo: 'fogo', frio: 'frio', raio: 'raio', caos: 'caos' }

// "dano físico", mas "dano de fogo".
function dano(tipo: TipoDeDano): string {
  return tipo === 'fisico' ? 'dano físico' : `dano de ${nomeDoTipo[tipo]}`
}

const nomeDoDanoAoLongoDoTempo = {
  queimadura: 'queimadura',
  sangramento: 'sangramento',
  veneno: 'veneno',
  'dano-continuo': 'dano contínuo da skill',
}

const DANO_RELEVANTE = 0.05

function juntar(partes: string[]): string {
  return partes.length <= 1 ? partes.join('') : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`
}

// Frases curtas, em português simples, sobre de onde vem o dano do conjunto.
export function descreverDano({ dps, danoDeLacaios, fontesDeDano }: NumerosDoConjunto): string[] {
  if (dps <= 0) return ['A skill principal não causa dano']

  const frases: string[] = []
  if (danoDeLacaios) frases.push('Quem causa o dano são os lacaios')

  const tipos = (Object.entries(fontesDeDano.porTipo) as [TipoDeDano, number][])
    .filter(([, parte]) => parte > 0)
    .sort((a, b) => b[1] - a[1])
  if (tipos.length > 0) frases.push(`Dano de golpes: ${juntar(tipos.map(([tipo, parte]) => `${nomeDoTipo[tipo]} (${parte}%)`))}`)

  for (const c of fontesDeDano.conversoes) {
    frases.push(
      c.tipo === 'conversao'
        ? `${c.porcentagem}% do ${dano(c.de)} vira ${dano(c.para)}`
        : `O ${dano(c.de)} ganha ${c.porcentagem}% a mais como ${dano(c.para)}`,
    )
  }

  // Dano ao longo do tempo muito pequeno perto do total só confunde.
  const relevantes = fontesDeDano.aoLongoDoTempo.filter((d) => d.dps >= dps * DANO_RELEVANTE)
  if (relevantes.length > 0) {
    const partes = relevantes.map((d) => nomeDoDanoAoLongoDoTempo[d.tipo])
    frases.push(`Dano ao longo do tempo: ${juntar(partes)}`)
  }
  return frases
}

// O que segura o dano (reserva) e o que evita ou reduz o dano antes (mitigação).
export type TipoDeDefesa = {
  reserva: 'vida' | 'escudo-de-energia' | 'mista'
  mitigacao: 'evasao' | 'armadura' | 'mista' | 'nenhuma'
}

// Uma camada domina quando tem pelo menos 1,5 vez a outra.
const DOMINA = 1.5
// Evasão ou armadura abaixo de 1/4 da reserva quase não muda a defesa.
const MITIGACAO_MINIMA = 0.25

export function tipoDeDefesa({ vida, escudoDeEnergia, armadura, evasao }: NumerosDoConjunto): TipoDeDefesa {
  const reserva = vida >= escudoDeEnergia * DOMINA ? 'vida' : escudoDeEnergia >= vida * DOMINA ? 'escudo-de-energia' : 'mista'

  const maior = Math.max(armadura, evasao)
  const mitigacao =
    maior < (vida + escudoDeEnergia) * MITIGACAO_MINIMA
      ? 'nenhuma'
      : evasao >= armadura * DOMINA
        ? 'evasao'
        : armadura >= evasao * DOMINA
          ? 'armadura'
          : 'mista'

  return { reserva, mitigacao }
}

export type GemasDoConjunto = {
  principal: GemaExplicada | null
  suportes: GemaExplicada[]
  // Outras skills da build, agrupadas por papel, na ordem de `ordemDosPapeis`.
  outras: { papel: PapelDaSkill; gemas: GemaExplicada[] }[]
  // Cada grupo de gemas ligadas com uma skill, o da skill principal primeiro (grupo só de suportes fica de fora).
  grupos: { principal: boolean; skill: GemaExplicada; suportes: GemaExplicada[] }[]
}

const ordemDosPapeis: PapelDaSkill[] = ['dano', 'movimento', 'aura-buff', 'lacaio', 'maldicao-marca', 'grito', 'gatilho']

export function explicarGemas({ gruposDeGemas, skillPrincipal }: NumerosDoConjunto, base: BaseDeExplicacoes): GemasDoConjunto {
  const grupoPrincipal = gruposDeGemas.find((g) => g.principal)
  const ativasDoPrincipal = grupoPrincipal?.gemas.filter((g) => !g.suporte) ?? []
  const gemaPrincipal = ativasDoPrincipal.find((g) => g.nome === skillPrincipal) ?? ativasDoPrincipal[0]

  // A mesma skill pode aparecer em mais de um grupo; mostramos cada uma uma vez só.
  const vistas = new Set<string>(gemaPrincipal?.nome ? [gemaPrincipal.nome] : [])
  const porPapel = new Map<PapelDaSkill, GemaExplicada[]>()
  for (const grupo of gruposDeGemas) {
    for (const gema of grupo.gemas) {
      if (gema.suporte || gema === gemaPrincipal || vistas.has(gema.nome ?? '')) continue
      vistas.add(gema.nome ?? '')
      const explicada = explicarGema(gema, base)
      const papel = explicada.papel as PapelDaSkill
      porPapel.set(papel, [...(porPapel.get(papel) ?? []), explicada])
    }
  }

  // A mesma skill em mais de um grupo vira um grupo só, com os suportes de todos (sem repetir).
  const grupos: GemasDoConjunto['grupos'] = []
  for (const grupo of [...gruposDeGemas.filter((g) => g.principal), ...gruposDeGemas.filter((g) => !g.principal)]) {
    const skill = grupo === grupoPrincipal && gemaPrincipal ? gemaPrincipal : grupo.gemas.find((g) => !g.suporte)
    if (!skill) continue
    const explicada = explicarGema(skill, base)
    const suportes = grupo.gemas.filter((g) => g.suporte).map((g) => explicarGema(g, base))
    const mesmo = grupos.find((g) => g.skill.nomeIngles === explicada.nomeIngles)
    if (!mesmo) {
      grupos.push({ principal: grupo.principal, skill: explicada, suportes })
      continue
    }
    for (const s of suportes) if (!mesmo.suportes.some((x) => x.nomeIngles === s.nomeIngles)) mesmo.suportes.push(s)
  }

  return {
    grupos,
    principal: gemaPrincipal ? explicarGema(gemaPrincipal, base) : null,
    suportes: (grupoPrincipal?.gemas ?? []).filter((g) => g.suporte).map((g) => explicarGema(g, base)),
    outras: ordemDosPapeis.filter((p) => porPapel.has(p)).map((papel) => ({ papel, gemas: porPapel.get(papel)! })),
  }
}
