// Signs the release EXEs so the app's updater can tell they came from the maintainer (not only from GitHub).
//
// Once, to create the key pair (keep the private key OFF the repository and OFF GitHub, with a backup):
//   node scripts/sign-release.mjs --keygen D:\chaves-gde
//   -> writes update-private.pem there and prints the public key to paste in main/src/app/update-signature.cjs
//
// For each release, before publish-release.ps1 (it uploads the .sig files next to the EXEs):
//   node scripts/sign-release.mjs --key D:\chaves-gde\update-private.pem --tag v0.8.5
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { signRelease, verifyRelease, SIG_SUFFIX } = require('../main/src/app/update-signature.cjs');
const ROOT = path.resolve(import.meta.dirname, '..');

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes('--keygen')) {
  const dir = path.resolve(arg('--keygen') || '');
  if (!arg('--keygen')) throw new Error('Informe a pasta: --keygen <pasta fora do repositório>');
  if (dir.toLowerCase().startsWith(ROOT.toLowerCase())) throw new Error('A chave privada não pode ficar dentro do repositório.');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'update-private.pem');
  if (fs.existsSync(file)) throw new Error(`Já existe uma chave em ${file}; não sobrescrevo.`);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  console.log(`Chave privada: ${file} (guarde um backup offline)\n`);
  console.log('Cole em UPDATE_PUBLIC_KEY (main/src/app/update-signature.cjs):\n');
  console.log(publicKey.export({ type: 'spki', format: 'pem' }));
  process.exit(0);
}

const keyFile = arg('--key');
const tag = arg('--tag');
if (!keyFile || !tag) throw new Error('Uso: node scripts/sign-release.mjs --key <update-private.pem> --tag v0.0.0');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
if (tag !== `v${version}`) throw new Error(`A tag ${tag} não bate com a versão do package.json (v${version}).`);

const privateKey = fs.readFileSync(path.resolve(keyFile), 'utf8');
const publicKey = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' });
// Same names publish-release.ps1 uploads (the app looks for "<asset name>.sig").
const files = [
  [`Guia do Exilado-${version}-portatil.exe`, `Guia-do-Exilado-${version}-portatil.exe`],
  [`Guia do Exilado-${version}-instalador.exe`, `Guia-do-Exilado-${version}-instalador.exe`],
];
for (const [local, name] of files) {
  const file = path.join(ROOT, 'release', local);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const signature = signRelease({ tag, name, sha256 }, privateKey);
  if (!verifyRelease({ tag, name, sha256, signature }, publicKey)) throw new Error('Assinatura não confere (bug).');
  fs.writeFileSync(file + SIG_SUFFIX, signature + '\n');
  console.log(`assinado: ${name}  sha256=${sha256}`);
}
