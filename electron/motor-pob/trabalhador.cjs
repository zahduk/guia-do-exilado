// Processo filho que roda o Path of Building do PoE 2 sem interface (ADR 0002, ADR 0003).
// O LuaJIT é carregado dentro deste processo pela DLL que vem com o próprio PoB, via koffi:
// um luajit.exe próprio seria bloqueado pelo Smart App Control do Windows.
//
// Conversa com o processo pai por IPC:
//   pai → filho: { id, xml } ou { id, pedido: 'listar-gemas' }
//   filho → pai: { tipo: 'pronto' } | { tipo: 'falha-ao-iniciar', erro } | { id, ok: true, calculo } | { id, ok: false, erro }
const path = require('node:path')
const koffi = require('koffi')

const pastaPob = path.resolve(process.argv[2]).split(path.sep).join('/')
const pastaRuntime = pastaPob + '/runtime'
const ponte = path.join(__dirname, 'poeguia.lua').split(path.sep).join('/')

const lua = koffi.load(pastaRuntime + '/lua51.dll')
const luaL_newstate = lua.func('void* luaL_newstate()')
const luaL_openlibs = lua.func('void luaL_openlibs(void*)')
const luaL_loadstring = lua.func('int luaL_loadstring(void*, const char*)')
const lua_pcall = lua.func('int lua_pcall(void*, int, int, int)')
const lua_tolstring = lua.func('const char* lua_tolstring(void*, int, void*)')
const lua_pushlstring = lua.func('void lua_pushlstring(void*, const char*, size_t)')
const lua_getfield = lua.func('void lua_getfield(void*, int, const char*)')
const lua_settop = lua.func('void lua_settop(void*, int)')
const LUA_GLOBALSINDEX = -10002

const L = luaL_newstate()
luaL_openlibs(L)

// Executa a função no topo da pilha e devolve o texto que ela retornar.
function chamar(numArgs) {
  const status = lua_pcall(L, numArgs, 1, 0)
  const texto = lua_tolstring(L, -1, null)
  lua_settop(L, 0)
  if (status !== 0) throw new Error(texto ?? 'erro desconhecido no Lua')
  return texto
}

function iniciar() {
  process.chdir(pastaPob + '/src')
  const codigo = `
    package.path = "${pastaRuntime}/lua/?.lua;${pastaRuntime}/lua/?/init.lua;" .. package.path
    package.cpath = "${pastaRuntime}/?.dll;" .. package.cpath
    arg = {}
    dofile("HeadlessWrapper.lua")
    dofile("${ponte}")
    return "ok"
  `
  if (luaL_loadstring(L, codigo) !== 0) throw new Error(lua_tolstring(L, -1, null))
  chamar(0)
}

function calcular(xml) {
  lua_getfield(L, LUA_GLOBALSINDEX, 'poeguiaCalcular')
  const bytes = Buffer.from(xml, 'utf8')
  lua_pushlstring(L, bytes, bytes.length)
  return JSON.parse(chamar(1))
}

try {
  iniciar()
} catch (erro) {
  process.send({ tipo: 'falha-ao-iniciar', erro: String(erro.message ?? erro) })
  process.exit(1)
}

function listarGemas() {
  lua_getfield(L, LUA_GLOBALSINDEX, 'poeguiaListarGemas')
  return JSON.parse(chamar(0))
}

process.on('message', ({ id, xml, pedido }) => {
  try {
    if (pedido === 'listar-gemas') process.send({ id, ok: true, gemas: listarGemas() })
    else process.send({ id, ok: true, calculo: calcular(xml) })
  } catch (erro) {
    process.send({ id, ok: false, erro: String(erro.message ?? erro) })
  }
})
process.on('disconnect', () => process.exit(0))
process.send({ tipo: 'pronto' })
