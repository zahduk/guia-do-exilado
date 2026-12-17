// Usage: node scripts/test-dynamic-vendor-regex.mjs
// Verifies level-bracket selection, label formatting and the generated vendor
// regex presets (length, quoting and movement-speed scaling) for every bracket.
import assert from 'node:assert/strict';
import path from 'node:path';
import { registerHooks } from 'node:module';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});

const {
  LEVEL_BRACKETS,
  bracketForLevel,
  bracketLabel,
  dynamicVendorPresets,
} = await import('../renderer/src/web/stash-search/dynamic-vendor-regex.ts');
const { SEARCH_LIMIT } = await import('../renderer/src/web/stash-search/regex.ts');

let tests = 0;
const ok = (fn, msg) => {
  fn();
  tests += 1;
  return msg;
};

const LANGS = ['en', 'pt'];

// ---------------------------------------------------------------------------
// 1. Bracket selection for boundary and representative levels.
// ---------------------------------------------------------------------------
const EXPECTED = {
  lv1_15: [1, 10, 15],
  lv16_32: [16, 25, 32],
  lv33_50: [33, 45, 50],
  lv51_65: [51, 60, 64],
  lv65_plus: [65, 70, 100],
};

for (const [bracketId, levels] of Object.entries(EXPECTED)) {
  for (const level of levels) {
    ok(() => {
      assert.equal(bracketForLevel(level).id, bracketId, `nível ${level} -> ${bracketId}`);
    }, `bracketForLevel(${level}) === ${bracketId}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Graceful fallback for missing / invalid levels.
// ---------------------------------------------------------------------------
for (const level of [null, undefined, 0, -5, NaN]) {
  ok(() => {
    assert.equal(bracketForLevel(level).id, 'lv1_15', `fallback para ${String(level)}`);
  }, `bracketForLevel(${String(level)}) cai para lv1_15`);
}

// ---------------------------------------------------------------------------
// 3. bracketLabel formatting in both languages.
// ---------------------------------------------------------------------------
ok(() => {
  assert.equal(bracketLabel(LEVEL_BRACKETS[0], 'pt-BR'), 'Nv 1–15');
  assert.equal(bracketLabel(LEVEL_BRACKETS[0], 'en'), 'Lv 1–15');
  assert.equal(bracketLabel(LEVEL_BRACKETS[1], 'pt-BR'), 'Nv 16–32');
  assert.equal(bracketLabel(LEVEL_BRACKETS[1], 'en'), 'Lv 16–32');
  assert.equal(bracketLabel(LEVEL_BRACKETS[2], 'pt-BR'), 'Nv 33–50');
  assert.equal(bracketLabel(LEVEL_BRACKETS[2], 'en'), 'Lv 33–50');
  assert.equal(bracketLabel(LEVEL_BRACKETS[3], 'pt-BR'), 'Nv 51–64');
  assert.equal(bracketLabel(LEVEL_BRACKETS[3], 'en'), 'Lv 51–64');
  assert.equal(bracketLabel(LEVEL_BRACKETS[4], 'pt-BR'), 'Nv 65+');
  assert.equal(bracketLabel(LEVEL_BRACKETS[4], 'en'), 'Lv 65+');
}, 'bracketLabel em pt-BR e en');

// ---------------------------------------------------------------------------
// 4. Presets for every bracket and both languages.
// ---------------------------------------------------------------------------
const PROBE_LEVELS = [null, 1, 20, 40, 55, 75];
const EXPECTED_MOVE_SPEED = { lv1_15: 10, lv16_32: 15, lv33_50: 20, lv51_65: 25, lv65_plus: 30 };

const quoted = (text) => [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]);

for (const level of PROBE_LEVELS) {
  for (const lang of LANGS) {
    const presets = dynamicVendorPresets(level, lang);
    const label = `dynamicVendorPresets(${String(level)}, '${lang}')`;

    ok(() => {
      assert.ok(Array.isArray(presets), `${label}: array`);
      assert.ok(presets.length >= 4, `${label}: ao menos 4 presets (obteve ${presets.length})`);
    }, `${label} devolve >= 4 presets`);

    ok(() => {
      for (const p of presets) {
        assert.equal(typeof p.id, 'string');
        assert.ok(p.id.length > 0, `${label}: id não pode ser vazio`);
        assert.ok(p.text.length > 0, `${label}: text não pode ser vazio`);
        assert.ok(p.pt && typeof p.pt.name === 'string' && p.pt.name.length > 0, `${label}: pt.name obrigatório`);
        assert.ok(p.en && typeof p.en.name === 'string' && p.en.name.length > 0, `${label}: en.name obrigatório`);
        assert.equal(typeof p.over, 'boolean');
      }
    }, `${label}: campos obrigatórios preenchidos`);

    ok(() => {
      const seen = new Set();
      for (const p of presets) {
        assert.ok(!seen.has(p.id), `${label}: id duplicado "${p.id}"`);
        seen.add(p.id);
        assert.ok(p.text.length <= SEARCH_LIMIT, `${label}: "${p.id}" excede ${SEARCH_LIMIT} (${p.text.length})`);
        assert.equal(p.over, false, `${label}: "${p.id}" deve ter over === false`);
        assert.equal(p.text.length <= SEARCH_LIMIT, !p.over, `${label}: over coerente com o tamanho`);
      }
    }, `${label}: nada estoura SEARCH_LIMIT e ids são únicos`);

    ok(() => {
      for (const p of presets) {
        for (const term of quoted(p.text)) {
          assert.doesNotThrow(() => new RegExp(term, 'i'), `${label}: termo ${term} não é RegExp válido`);
        }
      }
    }, `${label}: todo termo entre aspas compila como RegExp`);

    ok(() => {
      const boots = presets.filter((p) => (p.sel?.moveSpeed ?? 0) > 0);
      assert.ok(boots.length > 0, `${label}: precisa de um preset de velocidade de movimento`);
      for (const p of boots) {
        assert.ok(p.sel.classes?.includes('boots'), `${label}: preset de velocidade deve usar a classe "boots"`);
        assert.ok(p.text.includes(lang === 'pt' ? 'm: bo' : 's: boo'), `${label}: o texto deve referenciar a classe de botas`);
      }
    }, `${label}: presets de velocidade usam a classe correta`);
  }
}

// ---------------------------------------------------------------------------
// 5. Movement speed threshold scales up with the level bracket.
// ---------------------------------------------------------------------------
for (const [bracketId, expectedSpeed] of Object.entries(EXPECTED_MOVE_SPEED)) {
  ok(() => {
    const presets = dynamicVendorPresets(LEVEL_BRACKETS.find((b) => b.id === bracketId).min, 'en');
    const boots = presets.filter((p) => (p.sel?.moveSpeed ?? 0) > 0);
    assert.ok(boots.length > 0, `${bracketId}: sem preset de velocidade`);
    for (const p of boots) {
      assert.equal(p.sel.moveSpeed, expectedSpeed, `${bracketId}: limiar de velocidade`);
      const msTerm = quoted(p.text).find((t) => /mov/i.test(t));
      assert.ok(msTerm, `${bracketId}: termo de movement speed ausente`);
      assert.ok(new RegExp(msTerm, 'i').test(`${expectedSpeed}% increased Movement Speed`), `${bracketId}: deve casar ${expectedSpeed}% MS`);
      assert.ok(!new RegExp(msTerm, 'i').test(`${expectedSpeed - 5}% increased Movement Speed`), `${bracketId}: não deve casar ${expectedSpeed - 5}% MS`);
    }
  }, `${bracketId}: botas com ${expectedSpeed}%+ de velocidade`);
}

ok(() => {
  const speeds = Object.keys(EXPECTED).map((id) => {
    const bracket = LEVEL_BRACKETS.find((b) => b.id === id);
    const boots = dynamicVendorPresets(bracket.min, 'en').filter((p) => (p.sel?.moveSpeed ?? 0) > 0);
    assert.ok(boots.length > 0, `${id}: sem preset de velocidade`);
    return boots[0].sel.moveSpeed;
  });
  for (let i = 1; i < speeds.length; i += 1) {
    assert.ok(speeds[i] > speeds[i - 1], `limiar deve crescer: ${speeds.join(' < ')}`);
  }
}, 'limiar de velocidade cresce entre os níveis');

console.log(`dynamic vendor regex: ${tests} testes OK`);
