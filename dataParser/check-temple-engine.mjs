// Usage: npm run check:temple
// What the project behind the Vaal Temple rules (NOTICE.md) changed since the copy in vaal-temple/engine was made.
// Run by hand before a release or after a temple change in the game: it needs git and the internet, so it is not one of the tests.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ENGINE = path.join(ROOT, 'renderer/src/web/vaal-temple/engine');
const [, repo, copied] = /(https:\/\/github\.com\/[\w-]+\/[\w-]+)\/tree\/([0-9a-f]{7,40})/.exec(fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8')) ?? [];
if (!copied) throw new Error('NOTICE.md sem o commit de onde as regras foram copiadas');
const files = fs.readdirSync(ENGINE).filter((f) => f.endsWith('.mjs'));
// The copy differs from the original by the comment at its top and by the links that hold with a Commander (`holds` in connections.mjs).
const withoutHeader = (text) => text.replace(/\r\n/g, '\n').replace(/^(\/\/.*\n)+\n/, '');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-temple-'));
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trimEnd();
try {
  git('clone', '-q', '--bare', '--filter=blob:none', repo, '.');
  const edited = files.filter((f) => withoutHeader(fs.readFileSync(path.join(ENGINE, f), 'utf8')).trimEnd() !== git('show', `${copied}:${f}`));
  if (edited.length) console.log(`Mudados aqui depois da cópia: ${edited.join(', ')}\n`);
  const commits = git('log', '--reverse', '--date=short', '--format=%h %ad %s', `${copied}..HEAD`, '--', ...files);
  if (commits) {
    console.log(`Mudou em ${repo} depois de ${copied}:\n${commits}\n\n${git('diff', '--stat', copied, 'HEAD', '--', ...files)}`);
    process.exitCode = 1;
  } else console.log(`As regras do templo são as mais novas de ${repo}.`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
