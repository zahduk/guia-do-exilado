// Transforma o link de build que o jogador colou no endereço onde está o código PoB.
// Sites com endereço "raw" devolvem só o código; nos outros (Mobalytics, rentry) o código vem dentro da página.

type RegraDeSite = { site: RegExp; caminho: RegExp; endereco: (id: string, url: URL) => string }

const regras: RegraDeSite[] = [
  { site: /^pobb\.in$/, caminho: /^\/(?:pob\/)?([\w-]+)\/?$/, endereco: (id) => `https://pobb.in/pob/${id}` },
  { site: /^poe\.ninja$/, caminho: /^\/poe2\/pob\/(?:raw\/)?([\w-]+)\/?$/, endereco: (id) => `https://poe.ninja/poe2/pob/raw/${id}` },
  { site: /^maxroll\.gg$/, caminho: /^\/poe2\/(?:api\/)?pob\/([\w-]+)\/?$/, endereco: (id) => `https://maxroll.gg/poe2/api/pob/${id}` },
  { site: /^poe2db\.tw$/, caminho: /^\/(?:\w+\/)?pob\/([\w-]+)(?:\/raw)?\/?$/, endereco: (id) => `https://poe2db.tw/pob/${id}/raw` },
  { site: /^pastebin\.com$/, caminho: /^\/(?:raw\/)?(\w+)\/?$/, endereco: (id) => `https://pastebin.com/raw/${id}` },
  // O rentry passou a exigir senha no endereço "raw", então lemos a página normal.
  { site: /^rentry\.(?:co|org)$/, caminho: /^\/([\w-]+)\/?$/, endereco: (id) => `https://rentry.co/${id}` },
  { site: /^mobalytics\.gg$/, caminho: /^\/poe-2\/builds\/[\w-]+\/?$/, endereco: (_id, url) => url.href },
]

export type LinkDeBuild =
  | { tipo: 'nao-e-link' }
  | { tipo: 'nao-suportado'; site: string }
  | { tipo: 'suportado'; site: string; endereco: string }

export function lerLink(entrada: string): LinkDeBuild {
  const texto = entrada.trim()
  if (/\s/.test(texto) || !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+\//i.test(texto)) return { tipo: 'nao-e-link' }

  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(texto) ? texto : `https://${texto}`)
  } catch {
    return { tipo: 'nao-e-link' }
  }

  const site = url.hostname.toLowerCase()
  const semWww = site.replace(/^www\./, '')
  for (const regra of regras) {
    const id = regra.site.test(semWww) ? url.pathname.match(regra.caminho) : null
    if (id) return { tipo: 'suportado', site, endereco: regra.endereco(id[1], url) }
  }
  return { tipo: 'nao-suportado', site }
}

// Procura códigos PoB numa página: base64url longo que começa como zlib ("eN" ou "eJ").
export function codigosNaPagina(pagina: string): string[] {
  return pagina.match(/\be[JN][\w-]{200,}=*/g) ?? []
}
