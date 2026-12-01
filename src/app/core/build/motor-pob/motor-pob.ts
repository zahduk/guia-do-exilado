import type { Resistencias } from '../fases/fases'
import { fork, type ChildProcess } from 'node:child_process'

// Números de um conjunto da build (árvore, itens e gemas de um loadout do PoB).
export type NumerosDoConjunto = {
  titulo: string | null
  nivel: number
  // Conjunto que estava selecionado no PoB quando o código foi gerado.
  ativo: boolean
  skillPrincipal: string | null
  dps: number
  // Build de lacaios: `dps` é a soma de todos os lacaios, já com a quantidade de cada um.
  danoDeLacaios: boolean
  vida: number
  escudoDeEnergia: number
  mana: number
  espirito: number
  armadura: number
  evasao: number
  // Sem a penalidade de ato; `resistenciasNaFase` aplica a da fase.
  resistencias: Resistencias
  fontesDeDano: FontesDeDano
  // Grupos de gemas ligadas ativos no conjunto; `principal` é o grupo da skill principal.
  gruposDeGemas: { principal: boolean; gemas: { id: string | null; nome: string | null; suporte: boolean }[] }[]
  // Itens equipados. `nome` é o nome do único; nos outros, o da base do item.
  itens: ItemEquipado[]
  passivas: Passivas
}

// Pontos gastos na árvore (sem contar o início da classe) e os notáveis e keystones escolhidos.
export type Passivas = {
  pontos: number
  pontosDeAscendencia: number
  notaveis: { nome: string; keystone: boolean; ascendencia: boolean }[]
  // Ids de todas as passivas pegas (os da árvore do PoB). Cálculos antigos não têm.
  nos?: number[]
  // Passivas de atributo pegas e o atributo escolhido em cada uma ("Strength", "Dexterity", "Intelligence").
  atributos?: { id: number; nome: string }[]
}

export type TipoDeDano = 'fisico' | 'fogo' | 'frio' | 'raio' | 'caos'

// De onde vem o dano da skill principal (do jogador ou do lacaio, conforme `danoDeLacaios`).
export type FontesDeDano = {
  // Parte de cada tipo no dano dos golpes, em porcentagem.
  porTipo: Record<TipoDeDano, number>
  // "conversao": parte do dano de um tipo vira outro. "ganho": a skill ganha dano extra de outro tipo.
  conversoes: { de: TipoDeDano; para: TipoDeDano; porcentagem: number; tipo: 'conversao' | 'ganho' }[]
  aoLongoDoTempo: { tipo: 'queimadura' | 'sangramento' | 'veneno' | 'dano-continuo'; dps: number }[]
}

export type CalculoDaBuild = { conjuntos: NumerosDoConjunto[] }

export type MotorPob = {
  calcular(xml: string): Promise<CalculoDaBuild>
  encerrar(): void
}

type MensagemDoTrabalhador =
  | { tipo: 'pronto' }
  | { tipo: 'falha-ao-iniciar'; erro: string }
  | { id: number; ok: true; calculo: CalculoDaBuild }
  | { id: number; ok: false; erro: string }

type Pendente = { resolver: (c: CalculoDaBuild) => void; rejeitar: (e: Error) => void }

// O Path of Building roda num processo filho que fica aberto e é reaproveitado entre cálculos.
// Se o processo morrer ou travar, os cálculos pendentes falham e o próximo cálculo abre um processo novo.
export function iniciarMotorPob(opcoes: { pastaPob: string; trabalhador: string; tempoLimiteMs?: number }): MotorPob {
  const tempoLimiteMs = opcoes.tempoLimiteMs ?? 120_000
  let processo: ChildProcess | null = null
  let pronto: Promise<void> | null = null
  let proximoId = 1
  const pendentes = new Map<number, Pendente>()

  function falharPendentes(motivo: string) {
    for (const p of pendentes.values()) p.rejeitar(new Error(`Falha no motor PoB: ${motivo}`))
    pendentes.clear()
  }

  function abrir(): Promise<void> {
    const filho = fork(opcoes.trabalhador, [opcoes.pastaPob], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    processo = filho
    let saidaDeErro = ''
    filho.stderr?.on('data', (parte) => (saidaDeErro += parte))

    return new Promise((resolver, rejeitar) => {
      filho.on('message', (mensagem: MensagemDoTrabalhador) => {
        if ('tipo' in mensagem) {
          if (mensagem.tipo === 'pronto') resolver()
          else rejeitar(new Error(`Falha ao iniciar o motor PoB: ${mensagem.erro}`))
          return
        }
        const pendente = pendentes.get(mensagem.id)
        pendentes.delete(mensagem.id)
        if (mensagem.ok) pendente?.resolver(mensagem.calculo)
        else pendente?.rejeitar(new Error(`Falha no motor PoB: ${mensagem.erro}`))
      })
      filho.on('exit', (codigo) => {
        const motivo = `processo terminou (código ${codigo}) ${saidaDeErro.trim()}`.trim()
        rejeitar(new Error(`Falha ao iniciar o motor PoB: ${motivo}`))
        falharPendentes(motivo)
        if (processo === filho) {
          processo = null
          pronto = null
        }
      })
      // Processo que não abriu ou mensagem para um processo que acabou de morrer: sem este aviso, o Node derrubaria
      // o app inteiro. Os pendentes falham pelo 'exit'; se nem abriu, falham aqui.
      filho.on('error', (erro) => {
        rejeitar(new Error(`Falha ao iniciar o motor PoB: ${erro.message}`))
        if (filho.exitCode === null && filho.pid === undefined) {
          falharPendentes(erro.message)
          if (processo === filho) {
            processo = null
            pronto = null
          }
        }
      })
    })
  }

  async function calcularAgora(xml: string): Promise<CalculoDaBuild> {
    pronto ??= abrir()
    await pronto
    const id = proximoId++
    const filho = processo
    // O processo pode ter morrido logo depois de ficar pronto; o próximo cálculo abre outro.
    if (!filho) throw new Error('Falha no motor PoB: o processo terminou antes do cálculo')
    return new Promise((resolver, rejeitar) => {
      // Um cálculo que passa do tempo limite derruba o processo; o evento 'exit' rejeita os pendentes.
      const relogio = setTimeout(() => filho.kill(), tempoLimiteMs)
      pendentes.set(id, {
        resolver: (calculo) => (clearTimeout(relogio), resolver(calculo)),
        rejeitar: (erro) => (clearTimeout(relogio), rejeitar(erro)),
      })
      filho.send({ id, xml })
    })
  }

  // Um cálculo por vez: o tempo limite de cada um só começa quando chega a vez dele.
  let fila: Promise<unknown> = Promise.resolve()

  return {
    calcular(xml) {
      const vez = fila.then(() => calcularAgora(xml))
      fila = vez.catch(() => {})
      return vez
    },
    encerrar() {
      processo?.kill()
      processo = null
      pronto = null
    },
  }
}

export type LinhaDeMod = { texto: string; tipo: 'normal' | 'criado' | 'fraturado' | 'profanado' | 'mutado' }

// Um item equipado como o jogo mostra: nome, base, runas e mods (com os valores escolhidos no PoB).
export type ItemEquipado = {
  slot: string
  nome: string
  raridade: string | null
  titulo?: string | null
  base?: string | null
  nivelDoItem?: number | null
  qualidade?: number | null
  corrompido?: boolean
  sockets?: number
  runas?: string[]
  encantamentos?: LinhaDeMod[]
  modsDeRuna?: LinhaDeMod[]
  implicitos?: LinhaDeMod[]
  explicitos?: LinhaDeMod[]
}
