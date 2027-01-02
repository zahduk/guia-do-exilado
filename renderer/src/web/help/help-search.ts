import type { HotkeyId } from '../ui/hotkey-state';
import { NAV_GROUPS, linkKey } from '../shell/nav-groups';
import { FIX_FLOWS, flowTextKeys } from './help-fix';
import { LISTED_HOTKEYS } from './help-hotkeys';
import { blockTexts, plain } from './help-text';
import { GAME_TOPICS, slidesOf } from './help-topics';
import type { HelpSection } from './help-types';
import { FLOW_WORDS, JOINING_WORDS, KEY_WORDS, KEYS_PAGE_WORDS, SCREEN_WORDS, TOPIC_WORDS } from './help-words';

export interface HelpHit {
  icon: string;
  title: string;
  snippet: string;
  // Exactly one of these says what the hit opens.
  topic?: string;
  flow?: string;
  key?: HotkeyId;
  route?: string;
}

export interface HelpSearchContext {
  t: (key: string) => string;
  hotkeys: Readonly<Partial<Record<HotkeyId, string>>>;
  // The player's key as text, for snippets.
  keyText: (id: string) => string;
  sections: readonly HelpSection[];
}

// Shorter queries match almost everything.
export const MIN_QUERY = 2;
// Loose words match many texts: past the best ones they only push each other down.
const MAX_LOOSE = 8;
const REPORT_ROUTE = '/ajuda?v=fix';
const KEYS_ROUTE = '/ajuda?v=keys';
// Not this page, nor Castles: its menu entry is only there while the league has the war, and its subject is always found.
const SCREENS = NAV_GROUPS.flatMap((g) => g.links).filter((l) => l.path !== '/ajuda' && l.path !== '/castelos');
const foldText = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const wordsOf = (folded: string): string[] => folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

interface Entry {
  hit: HelpHit;
  // What the player reads there; the one that matches becomes the snippet. Empty: the hit's own snippet is always shown.
  texts: readonly string[];
  // Words for it that are in no text.
  extra?: string;
}

function entries({ t, hotkeys, keyText, sections }: HelpSearchContext): Entry[] {
  const entry = (hit: HelpHit, texts: readonly string[], extra?: string): Entry => ({ hit, extra, texts: texts.map((x) => plain(x, keyText)).filter((x) => x && x !== hit.title) });
  return [
    ...LISTED_HOTKEYS.map((id) => entry({ icon: 'keyboard', title: t('help.hk.' + id), snippet: hotkeys[id] || t('help.unset'), key: id }, [], KEY_WORDS[id])),
    entry({ icon: 'keyboard', title: t('help.keys'), snippet: t('help.keys.d'), route: KEYS_ROUTE }, [], KEYS_PAGE_WORDS),
    ...SCREENS.map((l) => entry({ icon: l.icon, title: t(l.label), snippet: t('help.hit.open'), route: linkKey(l) }, [], SCREEN_WORDS[linkKey(l)])),
    ...sections.map((s) => entry({ icon: s.icon, title: s.title, snippet: s.short, topic: s.id }, [s.title, s.short, s.intro, ...s.blocks.flatMap(blockTexts)], TOPIC_WORDS[s.id])),
    ...GAME_TOPICS.map((g) => {
      const slides = slidesOf(g.id).flatMap((s) => [`start2.${s.id}.title`, `start2.${s.id}.text`, ...s.points.flatMap((p) => [`start2.${s.id}.${p.id}.t`, `start2.${s.id}.${p.id}.d`])]);
      return entry({ icon: 'book', title: t('start2.topic.' + g.id), snippet: t('help.game.' + g.id), topic: g.id }, ['start2.topic.' + g.id, ...slides].map(t), TOPIC_WORDS[g.id]);
    }),
    ...FIX_FLOWS.map((f) => entry({ icon: f.icon, title: t(f.title), snippet: t(flowTextKeys(f)[1]), flow: f.id }, flowTextKeys(f).map(t), FLOW_WORDS[f.id])),
    entry({ icon: 'chat', title: t('help.report'), snippet: t('help.report.1'), route: REPORT_ROUTE }, ['help.report', 'help.report.1', 'help.report.2'].map(t)),
  ];
}

export function searchHelp(query: string, ctx: HelpSearchContext): HelpHit[] {
  const q = foldText(query.trim());
  if (q.length < MIN_QUERY) return [];
  const all = entries(ctx);

  const has = (text: string | undefined): boolean => !!text && foldText(text).includes(q);
  const exact = all.flatMap(({ hit, texts, extra }): { hit: HelpHit; shown: HelpHit }[] => {
    const text = texts.find(has);
    if (text) return [{ hit, shown: { ...hit, snippet: text } }];
    return has(hit.title) || has(extra) || (hit.key && foldText(hit.snippet) === q) ? [{ hit, shown: hit }] : [];
  });

  // A question in the player's own words: each one starts a word of the title, or of the same text.
  const words = wordsOf(q).filter((w) => !JOINING_WORDS.has(w));
  if (!words.length || (words.length === 1 && words[0] === q)) return exact.map((e) => e.shown);
  const missing = (text: string, wanted: readonly string[]): string[] => {
    const there = wordsOf(foldText(text));
    return wanted.filter((w) => !there.some((x) => x.startsWith(w)));
  };
  const loose = all.flatMap(({ hit, texts, extra }): { shown: HelpHit; inTitle: boolean }[] => {
    if (exact.some((e) => e.hit === hit)) return [];
    const rest = missing(`${hit.title} ${extra ?? ''}`, words);
    if (!rest.length) return [{ shown: hit, inTitle: true }];
    const text = texts.find((x) => !missing(x, rest).length);
    return text ? [{ shown: { ...hit, snippet: text }, inTitle: false }] : [];
  });
  return [...exact.map((e) => e.shown), ...loose.filter((e) => e.inTitle).concat(loose.filter((e) => !e.inTitle)).slice(0, MAX_LOOSE).map((e) => e.shown)];
}
