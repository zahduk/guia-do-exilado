// Usage: node scripts/test-package-files.mjs
// What goes into the installer: every package the main process needs, no font twice, and the licences that must travel with the copies.
import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { spawnSync } from 'node:child_process';
import { collector, ROOT } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('conteúdo do instalador');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const pkg = JSON.parse(read('package.json'));
const files = pkg.build.files;
const dist = path.join(ROOT, 'dist', 'guia-do-exilado');
const built = fs.existsSync(path.join(dist, 'browser', 'index.html'));

// Every package the main process loads is in dependencies: the development ones stay out of the installer.
{
  const used = new Set();
  const main = path.join(ROOT, 'main', 'src');
  for (const file of fs.readdirSync(main, { recursive: true }).filter((f) => /\.[cm]?js$/.test(f) && !/vendor/.test(f))) {
    for (const [, spec] of fs.readFileSync(path.join(main, file), 'utf8').matchAll(/(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const name = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
      if (!spec.startsWith('.') && !spec.startsWith('node:') && !builtinModules.includes(name) && !['electron', 'original-fs'].includes(name)) used.add(name);
    }
  }
  ok(used.has('koffi'), 'a leitura dos require() funciona');
  same([...used].sort(), Object.keys(pkg.dependencies).sort(), 'dependencies');
}

// A thread's file is loaded from disk, not from inside the app archive.
ok(pkg.build.asarUnpack.includes('main/src/shortcuts/key-shield-worker.cjs'), 'a thread da letra do atalho fica fora do app.asar');

// Opening the portable twice wiped the folder of the running app. electron-builder's docs say false, but its code only gives each launch its own folder with true.
{
  same(pkg.build.portable.unpackDirName, true, 'a portátil usa uma pasta própria em cada abertura');
  const target = path.join(ROOT, 'node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js');
  ok(!fs.existsSync(target) || fs.readFileSync(target, 'utf8').includes('if (typeof unpackDirName === "string" || !unpackDirName)'), 'electron-builder mudou a regra de unpackDirName: conferir de novo');
}

// The portable unpacks itself at every launch, with nothing on screen. The usual 7z goes to one folder and is then copied to another:
// about 13 s on a Windows test machine, against 5 s with useZip, which goes straight to the final one (and makes the file 44 MB bigger).
// With a newer NSIS (toolsets.nsis, or electron-builder 27) a useZip portable closes without opening the app: open it on Windows before changing either.
{
  same(pkg.build.portable.useZip, true, 'a portátil abre com a extração rápida');
  ok(pkg.build.nsis.useZip === undefined, 'o instalador continua com o pacote menor');
  ok(pkg.build.toolsets?.nsis === undefined, 'NSIS novo: abrir a portátil no Windows antes de trocar');
  const builder = path.join(ROOT, 'node_modules/app-builder-lib');
  const target = path.join(builder, 'out/targets/nsis/NsisTarget.js');
  ok(!fs.existsSync(builder) || (fs.existsSync(target) && fs.readFileSync(target, 'utf8').includes('if (this.isPortable && options.useZip)')), 'electron-builder mudou o useZip da portátil: abrir e medir de novo');
}

// The licences go in the package, and NOTICE.md names every library and font.
{
  for (const f of ['LICENSE', 'NOTICE.md', 'dist/guia-do-exilado/3rdpartylicenses.txt']) ok(files.includes(f), `${f} vai no pacote`);
  const notice = read('NOTICE.md');
  ok(notice.includes('Copyright (c) 2018 Contributors (https://github.com/rrweb-io/rrweb/graphs/contributors)'), 'o pacote da rrweb não traz o texto da licença');
  const names = !built ? [] : [...fs.readFileSync(path.join(dist, '3rdpartylicenses.txt'), 'utf8').matchAll(/^Package: (.+)$/gm)].map((m) => m[1]);
  ok(!built || names.length >= 5, `bibliotecas lidas: ${names.join()}`);
  const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const name of names) ok(plain(notice).includes(plain(name.replace(/^@fontsource\//, '').replace(/^@angular\/.*/, 'angular'))), `NOTICE.md cita ${name}`);
}

// Fonts: only .woff2 in the package, and every @font-face of the page has one.
{
  ok(files.indexOf('!dist/**/*.woff') > files.indexOf('dist/guia-do-exilado/browser/**'), 'a exclusão vem depois da inclusão');
  const css = !built ? '' : fs.readdirSync(path.join(dist, 'browser')).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(dist, 'browser', f), 'utf8')).join('\n');
  const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  ok(!built || faces.length > 0, 'as fontes da tela foram lidas');
  for (const face of faces) ok(/\.woff2/.test(face), `sem .woff2: ${face.slice(0, 120)}`);
}

// Keys of the Cloudflare tool never go to GitHub, and a key lost inside main/src still stops the release (it would go in the installer).
{
  // Without the ignore list of the computer itself, which can hold .env too.
  const ignored = (file) => spawnSync('git', ['-c', 'core.excludesFile=', 'check-ignore', '-q', '--no-index', file], { cwd: ROOT }).status;
  if (ignored('dist/x') === 0) {
    same(['.env', 'cloudflare/servicos/.dev.vars', 'cloudflare/servicos/.dev.vars.production', 'cloudflare/servicos/.wrangler/x', 'cloudflare/twitch-status/.dev.vars'].map(ignored), [0, 0, 0, 0, 0], 'segredos da Cloudflare ficam fora do git');
    same(['main/src/app/.env', 'main/src/x.pem'].map(ignored), [1, 1], 'o aviso da release continua vendo um segredo em main/src');
  }
}

done();
