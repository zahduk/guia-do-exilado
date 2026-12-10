// Usage: npm run test:log-watcher-i18n
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { LogWatcher, parseLine } = require('../main/src/host-files/log-watcher.cjs');

let checked = 0;
let errors = 0;
const test = async (name, fn) => {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

const STAMP = '2026/12/10 10:00:00';
const line = (text, stamp = STAMP) => `${stamp} 1 2 [INFO Client 3] : ${text}`;

const pad = (n, w = 2) => String(n).padStart(w, '0');
const timeOf = (ev) => {
  const t = ev.time;
  if (t instanceof Date) {
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
  }
  return String(t).trim();
};

const LANGUAGES = [
  {
    code: 'en',
    label: 'English',
    character: 'Zahduk',
    className: 'Witch',
    level: '{character} ({className}) is now level {level}',
    death: ['{character} has been slain.', '{character} has committed suicide.'],
  },
  {
    code: 'pt-BR',
    label: 'Portuguese (BR)',
    character: 'Zahduk',
    className: 'Bruxa',
    level: '{character} ({className}) chegou ao nível {level}',
    death: ['{character} morreu.', '{character} cometeu suicídio.'],
  },
  {
    code: 'es',
    label: 'Spanish',
    character: 'Zahduk',
    className: 'Bruja',
    level: '{character} ({className}) es ahora nivel {level}',
    death: ['{character} ha muerto.', '{character} se ha suicidado.'],
  },
  {
    code: 'de',
    label: 'German',
    character: 'Zahduk',
    className: 'Hexe',
    level: '{character} ({className}) ist jetzt Stufe {level}',
    death: ['{character} wurde getötet.', '{character} hat Selbstmord begangen.'],
  },
  {
    code: 'fr',
    label: 'French',
    character: 'Zahduk',
    className: 'Sorcière',
    level: '{character} ({className}) vient de passer au niveau {level}.',
    death: ['{character} a été tué.', "{character} s'est suicidé."],
  },
  {
    code: 'ru',
    label: 'Russian',
    character: 'Ведьмак',
    className: 'Ведьма',
    level: '{character} ({className}) достигает {level} уровня',
    death: ['{character} убит.', '{character} погиб.', '{character} совершает самоубийство.'],
  },
  {
    code: 'ja',
    label: 'Japanese',
    character: '勇者',
    className: 'ウィッチ',
    level: '{character} ({className})は現在レベル{level}です',
    death: ['{character}は殺された。', '{character} は自殺した。'],
  },
  {
    code: 'ko',
    label: 'Korean',
    character: '가나다',
    className: '마법사',
    level: '{character} ({className})의 레벨이 {level}이(가) 되었습니다',
    death: ['{character}이(가) 사망했습니다.', '{character} 이(가) 자살했습니다.'],
  },
  {
    code: 'zh-TW',
    label: 'Chinese (Traditional)',
    character: '勇者',
    className: '女巫',
    level: '{character} ({className}) 現在等級 {level}',
    death: ['{character} 已被擊殺。', '{character} 自殺了。'],
  },
  {
    code: 'zh-Hans',
    label: 'Chinese (Simplified)',
    character: '勇者',
    className: '女巫',
    level: '{character} ({className}) 已达到 {level} 级',
    death: ['{character}已被击杀。', '{character} 自杀了。'],
  },
  {
    code: 'th',
    label: 'Thai',
    character: 'วิธูบ',
    className: 'เมฆา',
    level: '{character} ({className}) ถึงเลเวล {level} แล้ว',
    death: ['{character} ถูกสังหาร', '{character} ฆ่าตัวตาย'],
  },
];

const fill = (template, { character, className }, level) =>
  template.replace('{character}', character).replace('{className}', className).replace('{level}', String(level));

for (const lang of LANGUAGES) {
  test(`level-up line in ${lang.code} (${lang.label})`, () => {
    const level = 12;
    const ev = parseLine(line(fill(lang.level, lang, level)));
    assert.ok(ev, `${lang.code}: level line was not recognised`);
    assert.equal(ev.type, 'level', lang.code);
    assert.equal(ev.character, lang.character, lang.code);
    assert.equal(ev.className, lang.className, lang.code);
    assert.equal(ev.level, level, lang.code);
    assert.equal(timeOf(ev), STAMP, lang.code);
  });

  test(`level-up line in ${lang.code}: a level above ten and a two-word class name`, () => {
    const level = 40;
    const ev = parseLine(line(fill(lang.level, lang, level)));
    assert.equal(ev?.type, 'level', lang.code);
    assert.equal(ev.level, level, lang.code);
    assert.equal(ev.character, lang.character, lang.code);
    assert.equal(ev.className, lang.className, lang.code);
    assert.equal(timeOf(ev), STAMP, lang.code);
  });

  for (const [index, template] of lang.death.entries()) {
    test(`death line in ${lang.code} (form ${index + 1} of ${lang.death.length})`, () => {
      const ev = parseLine(line(fill(template, lang, 1)));
      assert.ok(ev, `${lang.code}: death line was not recognised`);
      assert.equal(ev.type, 'death', lang.code);
      assert.equal(ev.character, lang.character, lang.code);
      assert.equal(timeOf(ev), STAMP, lang.code);
    });
  }
}

test('a non-ASCII character name is read back verbatim', () => {
  for (const [character, className] of [
    ['勇者', 'ウィッチ'],
    ['가나다', '마법사'],
    ['Ведьмак', 'Ведьма'],
    ['Sorcière', '女巫'],
  ]) {
    const ev = parseLine(line(`${character} (${className}) is now level 7`));
    assert.equal(ev?.type, 'level');
    assert.equal(ev.character, character);
    assert.equal(ev.className, className);
    assert.equal(ev.level, 7);
  }
});

test('a chat message quoting a level-up line is not a level-up', () => {
  const quotes = [
    '#Fulano: Zahduk (Witch) is now level 50',
    '@From Fulano: Zahduk (Bruxa) chegou ao nível 99',
    '#Player: Zahduk (Bruja) es ahora nivel 12',
    '#Fulano: Zahduk (Hexe) ist jetzt Stufe 12',
    '#Fulano: 勇者（ウィッチ）はレベル 50 に達した',
    '#Fulano: 가나다(마법사)님이 레벨 50에 도달했습니다',
  ];
  for (const quote of quotes) {
    assert.equal(parseLine(line(quote)), null, quote);
  }
});

test('a chat message quoting a death line is not a death', () => {
  const quotes = [
    '#Fulano: o chefe morreu.',
    '@From Fulano: you has been slain.',
    '#Fulano: Zahduk ha muerto.',
    '#Fulano: ist gestorben.',
    '#Fulano: est mort.',
    '#Fulano: погиб.',
    '#Fulano: 勇者: 彼は殺された。',
    '#Fulano: 가나다: 사망했습니다.',
    '#Fulano: 死了。',
    '#Fulano: ถูกสังหาร',
  ];
  for (const quote of quotes) {
    assert.equal(parseLine(line(quote)), null, quote);
  }
});

test('a CJK full stop never hides a death line', () => {
  for (const [text, expected] of [
    ['勇者 は殺された。', '勇者'],
    ['勇者 已被击杀。', '勇者'],
    ['勇者は自殺した。', '勇者'],
  ]) {
    const ev = parseLine(line(text));
    assert.equal(ev?.type, 'death', text);
    assert.equal(ev.character, expected, text);
  }
});

test('a line without the client tag is not a game line', () => {
  assert.equal(parseLine('Zahduk (Witch) is now level 12'), null);
  assert.equal(parseLine(''), null);
  assert.equal(parseLine('   '), null);
});

console.log(errors ? `\n${errors} de ${checked} testes falharam.` : `log do jogo (i18n): ${checked} testes OK`);
process.exit(errors ? 1 : 0);
