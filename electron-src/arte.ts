import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { net, protocol } from 'electron'
import { ESQUEMA_DA_ARTE } from '../src/app/core/build/itens/arte'

// De onde vem cada tipo de arquivo: imagens do jogo pelo poe2db, a fonte do jogo pelo site da GGG.
const ORIGENS: Record<string, string> = {
  imagem: 'https://cdn.poe2db.tw/image/',
  fonte: 'https://web.poecdn.com/font/',
}

const TIPOS: Record<string, string> = { '.webp': 'image/webp', '.png': 'image/png', '.woff': 'font/woff' }

// O pedido `poeguia-arte://<tipo>/<caminho>` vira o tipo, o caminho e o arquivo no cache. null para tipo desconhecido
// ou caminho que sairia da pasta do tipo ("..", caminho absoluto, % quebrado).
export function lerPedidoDaArte(pastaDoCache: string, url: string): { tipo: string; caminho: string; arquivo: string } | null {
  let tipo: string
  let caminho: string
  try {
    const endereco = new URL(url)
    tipo = endereco.hostname
    caminho = decodeURIComponent(endereco.pathname).replace(/^\/+/, '')
  } catch {
    return null
  }
  if (!ORIGENS[tipo] || !caminho) return null
  const pasta = resolve(pastaDoCache, tipo)
  const arquivo = resolve(pasta, caminho)
  return arquivo.startsWith(pasta + sep) ? { tipo, caminho, arquivo } : null
}

// Atende `poeguia-arte://imagem/...` e `poeguia-arte://fonte/...`: baixa na primeira vez e guarda na pasta do app,
// para as imagens aparecerem também sem internet.
export function servirArte(pastaDoCache: string) {
  const baixando = new Map<string, Promise<Buffer | null>>()

  async function obter(tipo: string, caminho: string, arquivo: string): Promise<Buffer | null> {
    if (existsSync(arquivo)) return readFileSync(arquivo)
    const resposta = await net.fetch(ORIGENS[tipo] + caminho, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
    if (!resposta?.ok) return null
    const conteudo = Buffer.from(await resposta.arrayBuffer())
    try {
      mkdirSync(dirname(arquivo), { recursive: true })
      writeFileSync(arquivo + '.tmp', conteudo)
      renameSync(arquivo + '.tmp', arquivo)
    } catch {
      // Sem espaço ou sem permissão na pasta: mostra a imagem assim mesmo e tenta guardar na próxima vez.
    }
    return conteudo
  }

  protocol.handle(ESQUEMA_DA_ARTE, async (pedido) => {
    const lido = lerPedidoDaArte(pastaDoCache, pedido.url)
    if (!lido) return new Response(null, { status: 404 })
    const { tipo, caminho, arquivo } = lido
    const chave = `${tipo}/${caminho}`
    if (!baixando.has(chave)) baixando.set(chave, obter(tipo, caminho, arquivo).catch(() => null).finally(() => baixando.delete(chave)))
    const conteudo = await baixando.get(chave)!
    if (!conteudo) return new Response(null, { status: 404 })
    const extensao = caminho.slice(caminho.lastIndexOf('.'))
    return new Response(new Uint8Array(conteudo), {
      headers: { 'content-type': TIPOS[extensao] ?? 'application/octet-stream', 'cache-control': 'max-age=31536000' },
    })
  })
}
