'use strict';
// routeItem(text) -> { kind: 'gem' | 'uncutGem' | null, lang: 'en' | 'pt', ...fields }

const SEPARATOR = /^-{8,}$/;

function splitItem(text) {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim());
  const sections = [[]];
  for (const line of lines) {
    if (SEPARATOR.test(line)) sections.push([]);
    else sections[sections.length - 1].push(line);
  }
  const clean = sections.map((s) => s.filter(Boolean));
  const head = clean[0] || [];
  let cls = '';
  let rarity = '';
  let lang = '';
  const names = [];
  for (const line of head) {
    let m = /^Item Class:\s*(.+)$/.exec(line);
    if (m) {
      cls = m[1];
      lang = 'en';
      continue;
    }
    m = /^Classe do Item:\s*(.+)$/.exec(line);
    if (m) {
      cls = m[1];
      lang = 'pt';
      continue;
    }
    m = /^(?:Rarity|Raridade):\s*(.+)$/.exec(line);
    if (m) {
      rarity = m[1];
      continue;
    }
    names.push(line);
  }
  return { cls, rarity, lang, names, sections: clean.slice(1) };
}

function propNumber(sections, re) {
  for (const s of sections) {
    for (const line of s) {
      const m = re.exec(line);
      if (m) return Number(m[1]);
    }
  }
  return null;
}

function hasLine(sections, re) {
  return sections.some((s) => s.some((line) => re.test(line)));
}

function routeGem(it) {
  return {
    kind: 'gem',
    lang: it.lang,
    name: it.names[0] || '',
    support: /support|reforço|suporte/i.test(it.cls),
    level: propNumber(it.sections, /^(?:Level|Nível):\s*(\d+)/),
    quality: propNumber(it.sections, /^(?:Quality|Qualidade):\s*\+?(\d+)%/) ?? 0,
    corrupted: hasLine(it.sections, /^(?:Corrupted|Corrompid[oa])$/),
  };
}

const UNCUT_CLASS = [
  [/^Uncut Skill Gems$|^Gemas de Habilidade Brutas$/i, 'skill'],
  [/^Uncut Support Gems$|^Gemas de (?:Reforço|Suporte) Brutas$/i, 'support'],
  [/^Uncut Spirit Gems$|^Gemas Espirituais Brutas$/i, 'spirit'],
];

function uncutType(cls) {
  for (const [re, type] of UNCUT_CLASS) if (re.test(cls)) return type;
  return '';
}

function routeUncut(it, type) {
  const m = /\((?:Level|Nível)\s+(\d+)\)/i.exec(it.names[0] || '');
  return { kind: 'uncutGem', lang: it.lang, type, level: m ? Number(m[1]) : null };
}

function routeItem(text) {
  const it = splitItem(text);
  if (!it.cls) return { kind: null };
  if (/^(?:Gem|Gema)$/i.test(it.rarity)) return routeGem(it);
  const uncut = uncutType(it.cls);
  if (uncut) return routeUncut(it, uncut);
  return { kind: null, lang: it.lang };
}

Object.assign(exports, { routeItem });
