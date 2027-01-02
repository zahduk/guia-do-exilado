// Usage: npm run check:js
// The main process and the Cloudflare workers are plain JavaScript: a wrong name only shows when that line runs on the
// player's computer. This finds names that do not exist, files that moved, functions the other file does not export and
// leftovers nobody uses.
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const files = ts.sys.readDirectory(root, ['.cjs', '.js'], ['main/src/server/vendor', '**/node_modules'], ['main/src', 'cloudflare']);
const program = ts.createProgram(files, {
  allowJs: true,
  checkJs: true,
  noEmit: true,
  strict: false,
  noUnusedLocals: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ESNext,
  // Without the browser's names: `screen` or `event` here is a forgotten import.
  lib: ['lib.esnext.d.ts'],
  module: ts.ModuleKind.NodeNext,
  moduleDetection: ts.ModuleDetectionKind.Force,
  types: ['node'],
});
const checker = program.getTypeChecker();
const problems = [];
const add = (sf, pos, msg) => {
  const { line, character } = sf.getLineAndCharacterOfPosition(pos);
  problems.push(`${path.relative(root, sf.fileName).replaceAll('\\', '/')}:${line + 1}:${character + 1} ${msg}`);
};

// Only what is wrong whatever the types are: the rest of what TypeScript says about untyped code is noise.
const WANTED = new Set([
  2304, 2552, 2584, 2592, 2593, 18004, // a name that does not exist
  2662, 2663, // a field without its `this.` or its class
  2307, // a file that does not exist
  2448, 2449, // used before it is declared
  2300, 2451, 2393, 1117, // the same name, function or key twice
  2588, 2630, // a const or a function that changes
  2839, 2845, 2872, 2873, // a condition that is always true or always false
  6133, 6192, 6196, 6198, // declared and never used
]);
// Given by Cloudflare to its workers.
const CLOUDFLARE = new Set(['caches']);
const sources = files.map((f) => program.getSourceFile(f));
for (const sf of sources) {
  for (const d of program.getSyntacticDiagnostics(sf)) add(sf, d.start, ts.flattenDiagnosticMessageText(d.messageText, ' '));
  for (const d of program.getSemanticDiagnostics(sf))
    if (WANTED.has(d.code) && !CLOUDFLARE.has(sf.text.slice(d.start, d.start + d.length))) add(sf, d.start, ts.flattenDiagnosticMessageText(d.messageText, ' '));
}

// What each .cjs file gives to the others. TypeScript does not read `Object.assign(exports, { ... })`, so this does.
const isExports = (n) => n.getText() === 'exports' || n.getText() === 'module.exports';
const isRequire = (n) => ts.isCallExpression(n) && n.expression.getText() === 'require' && n.arguments.length === 1 && ts.isStringLiteral(n.arguments[0]);
const each = (node, fn) => (fn(node), ts.forEachChild(node, (c) => each(c, fn)));
function exportsOf(sf) {
  const names = new Set();
  let known = true;
  const addAll = (obj) => {
    if (!ts.isObjectLiteralExpression(obj)) return void (known = false);
    for (const p of obj.properties) {
      if (p.name && !ts.isComputedPropertyName(p.name)) names.add(p.name.text);
      else known = false;
    }
  };
  each(sf, (n) => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      if (isExports(n.left)) addAll(n.right);
      else if (ts.isPropertyAccessExpression(n.left) && isExports(n.left.expression)) names.add(n.left.name.text);
    } else if (ts.isCallExpression(n) && n.expression.getText() === 'Object.assign' && isExports(n.arguments[0])) n.arguments.slice(1).forEach(addAll);
  });
  return known && names.size ? names : null;
}
const exported = new Map(sources.filter((sf) => sf.fileName.endsWith('.cjs')).map((sf) => [sf.fileName, exportsOf(sf)]));

// The file behind an expression: `require('./x.cjs')`, a const that holds it, or a call of `() => require('./x.cjs')`.
function moduleOf(n) {
  if (isRequire(n)) return path.posix.join(path.posix.dirname(n.getSourceFile().fileName), n.arguments[0].text);
  const lazy = ts.isCallExpression(n) && !n.arguments.length;
  const id = lazy ? n.expression : n;
  if (!ts.isIdentifier(id)) return null;
  const init = checker.getSymbolAtLocation(id)?.declarations?.find((d) => ts.isVariableDeclaration(d) && ts.isIdentifier(d.name))?.initializer;
  if (!init) return null;
  if (!lazy) return isRequire(init) ? moduleOf(init) : null;
  return ts.isArrowFunction(init) && isRequire(init.body) ? moduleOf(init.body) : null;
}
let uses = 0;
for (const sf of sources) {
  const check = (file, name) => {
    const names = exported.get(file);
    if (!names) return;
    uses++;
    if (!names.has(name.text)) add(sf, name.getStart(), `${path.basename(file)} não exporta "${name.text}"`);
  };
  each(sf, (n) => {
    if (ts.isPropertyAccessExpression(n)) check(moduleOf(n.expression), n.name);
    else if (ts.isVariableDeclaration(n) && ts.isObjectBindingPattern(n.name) && n.initializer) {
      const file = moduleOf(n.initializer);
      if (file) for (const e of n.name.elements) if (!e.dotDotDotToken) check(file, e.propertyName ?? e.name);
    }
  });
}

for (const p of problems) console.log('ERRO: ' + p);
console.log(`${files.length} arquivos e ${uses} usos de funções de outros arquivos conferidos`);
console.log(problems.length ? `\n${problems.length} problema(s).` : '\nNomes certos no processo principal e nos servidores.');
process.exit(problems.length ? 1 : 0);
