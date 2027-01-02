// Usage: npm run test:screen-texts
// Every screen, read as Angular and TypeScript read it: each text key it can ask for (also the ones chosen by a condition,
// kept in a list or built from parts, which check:i18n does not see) has a text in both languages, gets the values the text
// shows, and each icon name draws something.
import fs from 'node:fs';
import path from 'node:path';
import * as ng from '@angular/compiler';
import ts from 'typescript';
import { ROOT, collector } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('textos das telas');
const WEB = path.join(ROOT, 'renderer/src/web');
const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
const { EN } = await import('../renderer/src/web/i18n/en.ts');
const { GAME_TERMS, resolveGameMarkers } = await import('../renderer/src/web/background/game-terms.ts');
const LANGS = Object.entries({ português: PT_BR, inglês: EN });
const icons = new Set(iconNames());
const problems = [];
const used = { keys: 0, parts: 0, loose: 0, icons: 0 };

// ---------- What is wrong with one use ----------
const at = (file, what) => problems.push(`${file}: ${what}`);
// `params`: names given with the text, or null when they are only known when the app runs.
function checkKey(file, key, params) {
  // A few files have another function called "t": what it gets does not look like a key.
  if (!/^[\w-]+(\.[\w-]+)+$/.test(key)) return;
  used.keys++;
  for (const [lang, dict] of LANGS) {
    if (!(key in dict)) at(file, `${key} sem texto em ${lang}`);
    else if (params) for (const [, name] of dict[key].matchAll(/\{(\w+)\}/g)) if (!params.includes(name)) at(file, `${key} em ${lang} mostra {${name}} na tela`);
  }
}
const allKeys = LANGS.map(([lang, dict]) => [lang, Object.keys(dict)]);
function checkStart(file, start) {
  used.parts++;
  for (const [lang, keys] of allKeys) if (!keys.some((k) => k.startsWith(start) && k !== start)) at(file, `nenhum texto em ${lang} começa com ${start}`);
}
// A key kept in a list, returned by a function or given to another component. The three names are a site and trade categories.
const NOT_TEXTS = ['pob.codes', 'map.waystone', 'map.tablet'];
const groups = new Set(allKeys.flatMap(([, keys]) => keys.map((k) => k.split('.')[0])));
const joined = (text) => allKeys.some(([, keys]) => keys.some((k) => k.startsWith(text) && k[text.length] !== '.'));
function checkLoose(file, source) {
  for (const [, text] of source.matchAll(/'([\w-]+(?:\.[\w-]+)+)'/g)) {
    if (!groups.has(text.split('.')[0]) || NOT_TEXTS.includes(text)) continue;
    used.loose++;
    if (!(text in GAME_TERMS) && !joined(text)) at(file, `${text} não existe nos textos (se não for um texto, vai em NOT_TEXTS)`);
  }
}
function checkIcon(file, name) {
  used.icons++;
  if (!icons.has(name)) at(file, `ícone ${name} não existe`);
}

// ---------- Templates ----------
const isText = (e) => e instanceof ng.LiteralPrimitive && typeof e.value === 'string';
// The fixed texts an expression can give, and the fixed beginnings of the ones joined from parts.
function templateTexts(e, text, start) {
  if (e instanceof ng.ParenthesizedExpression) return templateTexts(e.expression, text, start);
  if (isText(e)) return text(e.value);
  if (e instanceof ng.Conditional) return [e.trueExp, e.falseExp].forEach((x) => templateTexts(x, text, start));
  if (!(e instanceof ng.Binary)) return;
  if (['??', '||'].includes(e.operation)) return [e.left, e.right].forEach((x) => templateTexts(x, text, start));
  let first = e;
  while (first instanceof ng.Binary && first.operation === '+') first = first.left;
  if (first !== e && isText(first)) start(first.value);
}
const mapNames = (e) => (!e ? [] : e instanceof ng.LiteralMap ? e.keys.map((k) => k.key) : null);

function readTemplate(source, file) {
  const { nodes, errors } = ng.parseTemplate(source, file, {});
  for (const e of errors ?? []) at(file, e.msg);
  const expressions = new (class extends ng.RecursiveAstVisitor {
    visitPipe(pipe, ctx) {
      if (pipe.name === 't') templateTexts(pipe.exp, (key) => checkKey(file, key, mapNames(pipe.args[0])), (s) => checkStart(file, s));
      super.visitPipe(pipe, ctx);
    }
  })();
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (node instanceof ng.AST) return void node.visit(expressions);
    if (node.name === 'app-icon') {
      const fixed = node.attributes.find((a) => a.name === 'name');
      if (fixed) checkIcon(file, fixed.value);
      const bound = node.inputs.find((a) => a.name === 'name');
      if (bound) templateTexts(bound.value.ast, (name) => checkIcon(file, name), () => {});
    }
    for (const [k, v] of Object.entries(node)) if (!/span|i18n/i.test(k)) (Array.isArray(v) ? v : [v]).forEach(walk);
  };
  nodes.forEach(walk);
}

// ---------- Code ----------
function codeTexts(e, text, start) {
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return codeTexts(e.expression, text, start);
  if (ts.isStringLiteralLike(e)) return text(e.text);
  if (ts.isConditionalExpression(e)) return [e.whenTrue, e.whenFalse].forEach((x) => codeTexts(x, text, start));
  if (ts.isTemplateExpression(e)) return e.head.text && start(e.head.text);
  if (!ts.isBinaryExpression(e)) return;
  const { kind } = e.operatorToken;
  if (kind === ts.SyntaxKind.QuestionQuestionToken || kind === ts.SyntaxKind.BarBarToken) return [e.left, e.right].forEach((x) => codeTexts(x, text, start));
  let first = e;
  while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.PlusToken) first = first.left;
  if (first !== e && ts.isStringLiteralLike(first)) start(first.text);
}
const objectNames = (e) => (!e ? [] : ts.isObjectLiteralExpression(e) && e.properties.every((p) => p.name) ? e.properties.map((p) => p.name.text) : null);

function readCode(source, file) {
  if (!/\bt\(|\btemplate:|\bicon:/.test(source)) return;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.arguments.length) {
      const f = n.expression;
      if ((ts.isPropertyAccessExpression(f) && f.name.text === 't') || (ts.isIdentifier(f) && f.text === 't')) codeTexts(n.arguments[0], (key) => checkKey(file, key, objectNames(n.arguments[1])), (s) => checkStart(file, s));
    }
    // Lists of buttons and groups name their icon too; the castles have their own drawings.
    if (ts.isPropertyAssignment(n) && n.name.text === 'icon' && ts.isStringLiteralLike(n.initializer) && /^[a-z]\w*$/.test(n.initializer.text) && !file.startsWith('castles/')) checkIcon(file, n.initializer.text);
    if (ts.isPropertyAssignment(n) && n.name.text === 'template' && ts.isStringLiteralLike(n.initializer)) readTemplate(n.initializer.text, file);
    ts.forEachChild(n, visit);
  };
  visit(tree);
}

function iconNames() {
  const file = path.join(WEB, 'ui/icon.component.ts');
  const tree = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  const list = tree.statements.flatMap((s) => (ts.isVariableStatement(s) ? [...s.declarationList.declarations] : [])).find((d) => d.name.text === 'PATHS');
  return list.initializer.properties.map((p) => p.name.text);
}

// ---------- All of them ----------
const files = fs.readdirSync(WEB, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.(ts|html)$/.test(f) && !/^i18n\/(pt-BR|en)\.ts$|generated/.test(f));
for (const file of files) {
  const source = fs.readFileSync(path.join(WEB, file), 'utf8');
  (file.endsWith('.html') ? readTemplate : readCode)(source, file);
  checkLoose(file, source);
}
same([...new Set(problems)], [], 'todo texto pedido pelas telas existe nos dois idiomas, com seus valores, e todo ícone existe');
// "uma joia raro": after a feminine word these terms need ":f".
const MASCULINE = Object.values(GAME_TERMS).filter((x) => x.ptF).map((x) => x.pt.toLowerCase());
const mixed = new RegExp(`\\buma \\p{L}+ (?:${MASCULINE.join('|')})(?!\\p{L})`, 'iu');
same(Object.keys(PT_BR).filter((k) => mixed.test(resolveGameMarkers(PT_BR[k], 'pt', 'pt-BR', (n) => n))), [], 'termo do jogo no feminino depois de "uma ..."');
ok(used.keys > 2500 && used.parts > 150 && used.loose > 2500 && used.icons > 200, `as telas foram lidas (${JSON.stringify(used)})`);
done();
