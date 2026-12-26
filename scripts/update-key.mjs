// The author's signing key for automatic updates.
//   node scripts/update-key.mjs new                      creates the key (private half outside the project) and writes main/src/app/update-key.cjs
//   node scripts/update-key.mjs sign <installer> <ver>   prints the signature that goes to the Release as <installer>.sig
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const publicFile = path.join(root, 'main/src/app/update-key.cjs');
// The folder of the private half is written in scripts/.update-key-path.txt, which git ignores.
const pathFile = path.join(import.meta.dirname, '.update-key-path.txt');
const privateFile = process.env.GDE_UPDATE_KEY || (fs.existsSync(pathFile) ? path.join(fs.readFileSync(pathFile, 'utf8').trim(), 'update-key.pem') : '');
const { signedText, isSigned } = createRequire(import.meta.url)(path.join(root, 'main/src/app/pending-update.cjs'));

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function create() {
  if (!privateFile) fail('Escreva em scripts/.update-key-path.txt a pasta onde a chave vai ficar.');
  // A new key would make every app already installed refuse the next version.
  if (fs.existsSync(privateFile)) fail('A chave já existe: nada foi mudado.');
  const src = fs.readFileSync(publicFile, 'utf8');
  if (!/PUBLIC_KEY = ``;/.test(src)) fail('update-key.cjs já tem uma chave: recupere o backup da chave particular em vez de criar outra.');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync(path.dirname(privateFile), { recursive: true });
  fs.writeFileSync(privateFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  fs.writeFileSync(publicFile, src.replace('PUBLIC_KEY = ``', () => 'PUBLIC_KEY = `' + publicKey.export({ type: 'spki', format: 'pem' }) + '`'));
  console.log('Chave criada em ' + privateFile + '. Guarde uma cópia em outro lugar.');
}

function sign(file, version) {
  if (!file || !/^\d+\.\d+\.\d+/.test(version || '')) fail('Uso: node scripts/update-key.mjs sign <instalador> <versão>');
  if (!fs.existsSync(privateFile)) fail('Falta a chave de assinatura: confira a pasta em scripts/.update-key-path.txt.');
  const { PUBLIC_KEY } = createRequire(import.meta.url)(publicFile);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const signature = crypto.sign(null, Buffer.from(signedText(version, sha256)), fs.readFileSync(privateFile, 'utf8')).toString('base64');
  if (!isSigned(version, sha256, signature, PUBLIC_KEY)) fail('A chave deste PC não é a mesma do app: a assinatura seria recusada.');
  process.stdout.write(signature);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'new') create();
else if (cmd === 'sign') sign(...args);
else fail('Uso: node scripts/update-key.mjs new | sign <instalador> <versão>');
