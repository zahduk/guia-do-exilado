import type { ItemEquipado } from '../motor-pob/motor-pob'
import arte from './arte-dos-itens.json'

// Endereço que o app usa para as imagens do jogo. O processo principal baixa do poe2db na primeira vez
// e guarda no computador (`protocoloDaArte`).
export const ESQUEMA_DA_ARTE = 'poeguia-arte'
const endereco = (caminho: string) => `${ESQUEMA_DA_ARTE}://imagem/${caminho}.webp`

const UNICOS = ['UNIQUE', 'RELIC']
const tabela = arte as { bases: Record<string, string>; unicos: Record<string, string>; gemas: Record<string, string> }

// Caminho da arte de um único ("Art/2DItems/Armours/Helmets/Uniques/Goldrim"), para reconhecer o mesmo único
// em outro idioma pela imagem.
export const caminhoDaArteDoUnico = (nome: string): string | null => tabela.unicos[nome] ?? null

// Gemas de suporte com nível no nome ("Swift Affliction I") usam a mesma imagem.
const semNivel = (nome: string) => nome.replace(/\s+(I|II|III|IV|V)$/, '')

export function arteDoItem(item: Pick<ItemEquipado, 'nome' | 'raridade' | 'base'>): string | null {
  const caminho =
    (UNICOS.includes(item.raridade ?? '') ? tabela.unicos[item.nome] : undefined) ??
    tabela.bases[item.base ?? item.nome] ??
    tabela.bases[item.nome]
  return caminho ? endereco(caminho) : null
}

export function arteDaGema(nome: string | null): string | null {
  if (!nome) return null
  const caminho = tabela.gemas[nome] ?? tabela.gemas[semNivel(nome)]
  return caminho ? endereco(caminho) : null
}

// Runas, núcleos de alma e talismãs encaixados no item.
export function arteDaRuna(nome: string): string | null {
  const caminho = tabela.bases[nome]
  return caminho ? endereco(caminho) : null
}

// Peças da moldura do tooltip do jogo (cabeçalho, separador) e a fonte do jogo, no mesmo endereço.
export const arteDaInterface = (caminho: string) => `${ESQUEMA_DA_ARTE}://imagem/${caminho}`
export const FONTE_DO_JOGO = `${ESQUEMA_DA_ARTE}://fonte/fontin-smallcaps-webfont.woff`
