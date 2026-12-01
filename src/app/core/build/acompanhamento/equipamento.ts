import type { ItemEquipado } from '../motor-pob/motor-pob'

// Um mod do item da build e se o seu item no mesmo lugar tem um mod igual (`seu` é a linha do seu item).
export type ModDaBuild = { texto: string; tem: boolean; seu: string | null }

// Um lugar do equipamento: o item que a build usa ali, o seu, e o que do item da build você já tem.
// Num único, o que conta é ter o mesmo único; `mods` fica vazio.
export type EspacoDoEquipamento = {
  slot: string
  daBuild: ItemEquipado | null
  seu: ItemEquipado | null
  unico: { nome: string; tem: boolean } | null
  mods: ModDaBuild[]
}

// Na ordem em que o boneco do inventário é lido: de cima para baixo, da esquerda para a direita.
const ORDEM_DOS_SLOTS = [
  'Weapon 1',
  'Helmet',
  'Weapon 2',
  'Body Armour',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Gloves',
  'Belt',
  'Boots',
  'Flask 1',
  'Flask 2',
  'Charm 1',
  'Charm 2',
  'Charm 3',
]
const UNICOS = ['UNIQUE', 'RELIC']

// O mod sem os valores: "+41 to maximum Life" e "+60 to maximum Life" são o mesmo mod.
export function padraoDoMod(texto: string): string {
  return texto
    .toLowerCase()
    .replace(/[+-]?\d+(\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
}

const chave = (nome: string) => nome.trim().toLowerCase()

function compararMods(daBuild: ItemEquipado, seu: ItemEquipado | null): ModDaBuild[] {
  // Runas e implícitos do seu item também valem: uma runa de resistência cobre o mod de resistência.
  const restantes = [...(seu?.explicitos ?? []), ...(seu?.implicitos ?? []), ...(seu?.modsDeRuna ?? [])].map(
    (m) => m.texto,
  )
  return (daBuild.explicitos ?? []).map(({ texto }) => {
    const indice = restantes.findIndex((linha) => padraoDoMod(linha) === padraoDoMod(texto))
    if (indice === -1) return { texto, tem: false, seu: null }
    const [linha] = restantes.splice(indice, 1)
    return { texto, tem: true, seu: linha }
  })
}

export function compararEquipamento(seus: ItemEquipado[], daBuild: ItemEquipado[]): EspacoDoEquipamento[] {
  const noSlot = (itens: ItemEquipado[], slot: string) => itens.find((i) => i.slot === slot) ?? null
  return ORDEM_DOS_SLOTS.flatMap((slot) => {
    const itemDaBuild = noSlot(daBuild, slot)
    const seu = noSlot(seus, slot)
    if (!itemDaBuild && !seu) return []
    const ehUnico = !!itemDaBuild && UNICOS.includes(itemDaBuild.raridade ?? '')
    return [
      {
        slot,
        daBuild: itemDaBuild,
        seu,
        unico: ehUnico ? { nome: itemDaBuild.nome, tem: !!seu && chave(seu.nome) === chave(itemDaBuild.nome) } : null,
        mods: itemDaBuild && !ehUnico ? compararMods(itemDaBuild, seu) : [],
      },
    ]
  })
}

// Quantas coisas do item da build você tem: cada mod, ou o único inteiro.
export function contagemDoEspaco(espaco: EspacoDoEquipamento): { tem: number; total: number } {
  if (espaco.unico) return { tem: espaco.unico.tem ? 1 : 0, total: 1 }
  return { tem: espaco.mods.filter((m) => m.tem).length, total: espaco.mods.length }
}
