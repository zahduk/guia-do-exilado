// A árvore de passivas do PoB (public/data/arvore.json, gerada por scripts/gerar-arvore.mjs) e o estado de cada
// passiva quando a build seguida é comparada com o seu personagem.

// 0 normal, 1 notável, 2 keystone, 3 encaixe de joia, 4 início de classe, 5 início de ascendência.
export type TipoDePassiva = 0 | 1 | 2 | 3 | 4 | 5

export type ArvoreGravada = {
  versao: string
  icones: string[]
  ascendencias: string[]
  // [id, x, y, tipo, ícone (-1 sem), ascendência (-1 sem), nome, linhas do texto]
  nos: [number, number, number, TipoDePassiva, number, number, string, string[]][]
  // [a, b] reta; [a, b, cx, cy, raio] arco
  ligacoes: ([number, number] | [number, number, number, number, number])[]
}

export type Passiva = {
  id: number
  x: number
  y: number
  tipo: TipoDePassiva
  icone: string | null
  ascendencia: string | null
  nome: string
  linhas: string[]
}

export type Ligacao = { a: Passiva; b: Passiva; arco: { cx: number; cy: number; r: number } | null }

export type Arvore = { versao: string; passivas: Map<number, Passiva>; ligacoes: Ligacao[] }

export function lerArvore(g: ArvoreGravada): Arvore {
  const passivas = new Map<number, Passiva>()
  for (const [id, x, y, tipo, icone, asc, nome, linhas] of g.nos) {
    passivas.set(id, { id, x, y, tipo, icone: g.icones[icone] ?? null, ascendencia: g.ascendencias[asc] ?? null, nome, linhas })
  }
  const ligacoes: Ligacao[] = []
  for (const l of g.ligacoes) {
    const a = passivas.get(l[0])
    const b = passivas.get(l[1])
    if (!a || !b) continue
    ligacoes.push({ a, b, arco: l.length === 5 ? { cx: l[2], cy: l[3], r: l[4] } : null })
  }
  return { versao: g.versao, passivas, ligacoes }
}

// "tem": a build pega e você também; "falta": a build pega e você não; "fora": você pegou e a build não;
// "build": a build pega (sem comparar); "nada": ninguém pegou.
export type EstadoDaPassiva = 'tem' | 'falta' | 'fora' | 'build' | 'nada'

export function estadoDaPassiva(id: number, daBuild: ReadonlySet<number>, seus: ReadonlySet<number> | null): EstadoDaPassiva {
  const naBuild = daBuild.has(id)
  if (!seus) return naBuild ? 'build' : 'nada'
  const sua = seus.has(id)
  if (naBuild) return sua ? 'tem' : 'falta'
  return sua ? 'fora' : 'nada'
}

// Os inícios de classe e de ascendência vêm de graça: não contam como passiva pega nem como erro.
const conta = (p: Passiva | undefined) => !!p && p.tipo !== 4 && p.tipo !== 5

export type ResumoDaArvore = { tem: Passiva[]; falta: Passiva[]; fora: Passiva[] }

export function resumirArvore(arvore: Arvore, daBuild: ReadonlySet<number>, seus: ReadonlySet<number>): ResumoDaArvore {
  const resumo: ResumoDaArvore = { tem: [], falta: [], fora: [] }
  for (const id of new Set([...daBuild, ...seus])) {
    const p = arvore.passivas.get(id)
    if (!conta(p)) continue
    const estado = estadoDaPassiva(id, daBuild, seus)
    if (estado === 'tem' || estado === 'falta' || estado === 'fora') resumo[estado].push(p!)
  }
  return resumo
}

// O arco menor entre os dois pontos, em ângulos do canvas (sentido horário a partir do eixo x).
export function anguloDoArco(a: { x: number; y: number }, b: { x: number; y: number }, cx: number, cy: number) {
  const inicio = Math.atan2(a.y - cy, a.x - cx)
  let delta = Math.atan2(b.y - cy, b.x - cx) - inicio
  if (delta > Math.PI) delta -= Math.PI * 2
  if (delta < -Math.PI) delta += Math.PI * 2
  return { inicio, fim: inicio + delta, antiHorario: delta < 0 }
}

// O JSON do Lua devolve lista vazia como objeto.
export const listaDeIds = (nos: unknown): number[] => (Array.isArray(nos) ? nos.filter((x): x is number => typeof x === 'number') : [])
export const listaDeAtributos = (atributos: unknown): { id: number; nome: string }[] =>
  Array.isArray(atributos) ? atributos.filter((a) => typeof a?.id === 'number' && typeof a?.nome === 'string') : []

const destaque = (p: Passiva) => p.tipo === 1 || p.tipo === 2 || p.tipo === 3

export type ProximoPonto = { ordem: number; passiva: Passiva; alvo: Passiva }

// A ordem sugerida para gastar os próximos pontos: a partir do que você já tem, vai sempre até a notável
// (ou keystone, ou encaixe de joia) da build mais perto, pegando em ordem as pequenas do caminho. A ascendência
// fica de fora (vem dos desafios), e o que não liga com o que você tem não ganha número.
export function proximosPontos(arvore: Arvore, daBuild: ReadonlySet<number>, seus: ReadonlySet<number>): ProximoPonto[] {
  const vizinhos = new Map<number, Passiva[]>()
  for (const l of arvore.ligacoes) {
    if (l.a.ascendencia || l.b.ascendencia) continue
    vizinhos.set(l.a.id, [...(vizinhos.get(l.a.id) ?? []), l.b])
    vizinhos.set(l.b.id, [...(vizinhos.get(l.b.id) ?? []), l.a])
  }
  const tem = new Set([...seus].filter((id) => arvore.passivas.has(id)))
  const falta = new Set(
    [...daBuild].filter((id) => {
      const p = arvore.passivas.get(id)
      return !!p && !p.ascendencia && conta(p) && !tem.has(id)
    }),
  )

  const resultado: ProximoPonto[] = []
  while (falta.size > 0) {
    // Busca em largura saindo de tudo que você tem, andando só pelo que falta da build.
    const anterior = new Map<number, number | null>()
    const fila: number[] = []
    for (const id of tem) {
      anterior.set(id, null)
      fila.push(id)
    }
    let alvo: Passiva | null = null
    let primeiraPequena: Passiva | null = null
    for (let i = 0; i < fila.length && !alvo; i++) {
      for (const v of vizinhos.get(fila[i]) ?? []) {
        if (anterior.has(v.id) || !falta.has(v.id)) continue
        anterior.set(v.id, fila[i])
        fila.push(v.id)
        if (destaque(v)) {
          alvo = v
          break
        }
        primeiraPequena ??= v
      }
    }
    // Sem notável alcançável: as pequenas que sobraram, uma a uma.
    alvo ??= primeiraPequena
    if (!alvo) break
    const caminho: Passiva[] = []
    for (let id: number | null = alvo.id; id !== null && !tem.has(id); id = anterior.get(id) ?? null) {
      caminho.unshift(arvore.passivas.get(id)!)
    }
    for (const p of caminho) {
      resultado.push({ ordem: resultado.length + 1, passiva: p, alvo })
      tem.add(p.id)
      falta.delete(p.id)
    }
  }
  return resultado
}

// As passivas de atributo que você e a build pegaram, mas com atributo diferente.
export function atributosDiferentes(
  daBuild: { id: number; nome: string }[],
  seus: { id: number; nome: string }[],
): { id: number; daBuild: string; seu: string }[] {
  const meus = new Map(seus.map((a) => [a.id, a.nome]))
  return daBuild.flatMap((a) => {
    const seu = meus.get(a.id)
    return seu && seu !== a.nome ? [{ id: a.id, daBuild: a.nome, seu }] : []
  })
}

// Nome e texto em português das notáveis e keystones (public/data/passivas-pt.json), pela chave do nome em inglês.
export type TraducaoDasPassivas = Record<string, { nome: string; linhas: string[] }>
export const chaveDaPassiva = (nome: string) => nome.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
