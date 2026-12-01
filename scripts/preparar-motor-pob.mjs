// Baixa a versão fixa do Path of Building do PoE 2 para vendor/motor-pob/pob.
// Do pacote só ficam o código Lua (src), as bibliotecas Lua e as DLLs do LuaJIT que o motor usa.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const VERSAO_POB = '0.23.1'
const raiz = join(import.meta.dirname, '..')
const destino = join(raiz, 'vendor', 'motor-pob')
const pastaPob = join(destino, 'pob')
const arquivoVersao = join(destino, 'versao.json')

if (existsSync(arquivoVersao) && JSON.parse(readFileSync(arquivoVersao, 'utf8')).pob === VERSAO_POB) {
  console.log(`Motor PoB ${VERSAO_POB} já está em ${pastaPob}`)
  process.exit(0)
}

rmSync(destino, { recursive: true, force: true })
mkdirSync(pastaPob, { recursive: true })

const pacote = join(destino, 'pob.tar.gz')
const url = `https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/archive/refs/tags/v${VERSAO_POB}.tar.gz`
console.log(`Baixando ${url}`)
const resposta = await fetch(url)
if (!resposta.ok) throw new Error(`Falha ao baixar o PoB: HTTP ${resposta.status}`)
writeFileSync(pacote, Buffer.from(await resposta.arrayBuffer()))

const prefixo = `PathOfBuilding-PoE2-${VERSAO_POB}`
// Caminhos relativos: o tar do Git Bash lê "C:" como nome de servidor.
execFileSync(
  'tar',
  [
    '-xzf', 'pob.tar.gz', '-C', 'pob', '--strip-components=1',
    `${prefixo}/src`,
    `${prefixo}/runtime/lua`,
    `${prefixo}/runtime/lua51.dll`,
    `${prefixo}/runtime/lua-utf8.dll`,
    `${prefixo}/LICENSE.md`,
  ],
  { stdio: 'inherit', cwd: destino },
)
rmSync(pacote)

writeFileSync(arquivoVersao, JSON.stringify({ pob: VERSAO_POB }, null, 2))
console.log(`Motor PoB ${VERSAO_POB} pronto em ${pastaPob}`)
