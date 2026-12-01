// As notas que o autor escreve no Path of Building (aba Notes), com os códigos de cor do PoB:
// ^0 a ^9 (cores fixas) e ^xRRGGBB (qualquer cor). Viram linhas de trechos coloridos; ^7 (branco) e o
// texto sem código usam a cor normal do app.

export type TrechoDaNota = { texto: string; cor: string | null }
export type LinhaDaNota = TrechoDaNota[]

const CORES: Record<string, string | null> = {
  '0': '#8a8580',
  '1': '#ec6a5a',
  '2': '#7fd18b',
  '3': '#8fa6d8',
  '4': '#e9c27a',
  '5': '#c98fd8',
  '6': '#7fd0d8',
  '7': null,
  '8': '#a8a29a',
  '9': '#8a8580',
}

// Cores muito escuras somem no fundo do app: clareia até ficar legível.
function legivel(hex: string): string | null {
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  const luz = 0.2126 * r + 0.7152 * g + 0.0722 * b
  if (luz > 235) return null
  if (luz >= 110) return `#${hex.toLowerCase()}`
  const f = 110 / Math.max(luz, 1)
  const c = (v: number) => Math.min(255, Math.round(v * f + 30)).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

export function lerNotas(texto: unknown): LinhaDaNota[] {
  if (typeof texto !== 'string') return []
  const linhas = texto.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')
  const resultado: LinhaDaNota[] = []
  let cor: string | null = null
  for (const linha of linhas) {
    const trechos: LinhaDaNota = []
    const partes = linha.split(/(\^x[0-9a-fA-F]{6}|\^[0-9])/)
    for (const parte of partes) {
      if (parte.startsWith('^x') && parte.length === 8) cor = legivel(parte.slice(2))
      else if (/^\^[0-9]$/.test(parte)) cor = CORES[parte[1]]
      else if (parte) {
        const ultimo = trechos.at(-1)
        if (ultimo && ultimo.cor === cor) ultimo.texto += parte
        else trechos.push({ texto: parte, cor })
      }
    }
    resultado.push(trechos)
  }
  // Sem linhas vazias sobrando no começo e no fim.
  const vazia = (l: LinhaDaNota) => l.every((t) => !t.texto.trim())
  while (resultado.length && vazia(resultado[0])) resultado.shift()
  while (resultado.length && vazia(resultado.at(-1)!)) resultado.pop()
  return resultado
}
