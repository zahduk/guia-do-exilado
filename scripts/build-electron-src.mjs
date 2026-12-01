// Compila electron-src/ (TypeScript da aba Build) para electron/build.cjs, que o main.cjs carrega.
// Tudo vai junto num arquivo só; só electron e koffi ficam de fora (vêm do próprio app).
import { build } from 'esbuild'
import { join } from 'node:path'

const raiz = join(import.meta.dirname, '..')
await build({
  entryPoints: [join(raiz, 'electron-src', 'build.ts')],
  outfile: join(raiz, 'electron', 'build.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'koffi'],
  logLevel: 'warning',
  banner: { js: '// Gerado por scripts/build-electron-src.mjs a partir de electron-src/. Não edite à mão.' },
})
console.log('electron/build.cjs pronto')
