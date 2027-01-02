// Test-only: the regex screens (Create, saved searches and the F6 menu) in plain Node, with one saved config, a clipboard
// and the clock of fake-desktop.
import fs from 'node:fs';
import path from 'node:path';
import { useAngularSignals } from './angular-signals.mjs';
import { fakeDesktop, rect } from './fake-desktop.mjs';
import { ROOT, installTsHarness, provide } from './test-harness.mjs';

export const desk = fakeDesktop({ monitors: [rect(0, 0, 1920, 1080)] });
export const clipboard = { text: '', works: true };
export const net = { online: true };
/** The F6 menu's page: what the app sends to it. */
export const page = { show: null, key: null };
export const bridge = {
  clipboard: { write: async (text) => (clipboard.works ? ((clipboard.text = text), true) : Promise.reject(new Error('clipboard busy'))) },
  regex: { onShow: (fn) => ((page.show = fn), () => (page.show = null)), onKey: (fn) => ((page.key = fn), () => (page.key = null)), size: () => {} },
};
export const trade = { answer: async () => ({ ok: true, league: 'Standard', skipped: [], copy: null }) };
/** How many times a dialog asked to close. */
export const dialog = { closed: 0 };

const names = (...list) => Object.fromEntries(list.map((n) => [n, class {}]));
const { ConfigService, DataService, I18n, TPipe, ModTradeService } = names('ConfigService', 'DataService', 'I18n', 'TPipe', 'ModTradeService');
globalThis.document = { body: { classList: { add() {} } }, documentElement: {}, activeElement: null };
globalThis.window = { innerWidth: 1600 };
globalThis.HTMLElement = class {};
globalThis.getComputedStyle = () => ({ fontSize: '16px' });
globalThis.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
globalThis.fetch = async (url) => (net.online ? { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public', url), 'utf8')) } : Promise.reject(new Error('offline')));

const create = ['/mod-regex.component.ts', '/regex-vendor-create.component.ts'];
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    './bridge': { bridge },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../i18n/i18n': { I18n, TPipe },
    './mod-trade.service': { ModTradeService },
    '@angular/common': names('NgTemplateOutlet'),
    '../ui/icon.component': names('IconComponent'),
    '../ui/select.component': names('SelectComponent', 'SelectOption'),
    '../ui/click-outside.directive': names('ClickOutsideDirective'),
    './regex-item-pic.component': names('RegexItemPicComponent'),
    './regex-vendor-equip.component': names('RegexVendorEquipComponent'),
    './regex-vendor-mods.component': names('RegexVendorModsComponent'),
    './regex-search-panel.component': names('RegexSearchPanelComponent', 'PanelChip', 'PanelDone', 'PanelNeedChange', 'PanelNumber', 'PanelNumberChange', 'PanelPic', 'PanelRarity'),
  },
  only: { './mod-regex': create, './mod-regex.store': create, './vendor-regex': create },
});
const { signal, flush } = useAngularSignals();
const core = globalThis.__harnessModules['@angular/core'];
Object.assign(core, names('HostListener', 'Injector', 'OnInit', 'OnDestroy', 'AfterViewInit'), {
  afterNextRender: () => {},
  output: () => ({ emit: () => dialog.closed++ }),
  viewChild: Object.assign(() => () => undefined, { required: () => () => ({}) }),
});

const web = '../../renderer/src/web/stash-search/';
// The Create screens import some types by name only.
const withTypes = async (spec, ...types) => (globalThis.__harnessModules[spec] = { ...(await import(`${web}${spec.slice(2)}.ts`)), ...names(...types) });
await withTypes('./mod-regex', 'RegexBase', 'StatLine');
await withTypes('./mod-regex.store', 'ModKind', 'ModSelection');
await withTypes('./vendor-regex', 'VendorGroup');

export const config = signal({ ui: { gameNames: 'en' }, hotkeys: {}, regex: { saved: [], quick: {} } });
export const saved = () => config().regex.saved;
export const setRegex = (p) => config.set({ ...config(), regex: { ...config().regex, ...p } });
provide(ConfigService, { config, loaded: () => true, update: async (fn) => config.set(JSON.parse(JSON.stringify(fn(config())))) });
provide(DataService, { mapMods: () => [] });
provide(I18n, { t: (k, p) => (p ? `${k} ${Object.values(p)}` : k), lang: () => 'pt-BR', locale: () => 'pt-BR' });
export const price = signal(null);
provide(ModTradeService, {
  load: async () => {},
  noTrade: () => new Set(),
  errorText: (e) => `erro ${e}`,
  open: () => trade.answer(),
  regexPrice: price,
  setPrice: (p) => p.max === 0 && price.set(null),
  openPrice: (p) => price.set(p ?? null),
  currencyName: (id) => id,
});
provide(core.DestroyRef, { onDestroy() {} });
provide(core.Injector, {});
provide(core.ElementRef, { nativeElement: { querySelector: () => null } });
const { ModRegexStore } = await import(web + 'mod-regex.store.ts');
const { VendorChoicesStore } = await import(web + 'vendor-choices.store.ts');
const { RegexState } = await import(web + 'regex.state.ts');
provide(ModRegexStore, new ModRegexStore());
provide(VendorChoicesStore, new VendorChoicesStore());
export const state = new RegexState();
provide(RegexState, state);

/** Lets the page settle: effects, promises and `ms` of the clock. */
export async function turn(ms = 20) {
  flush();
  await desk.wait(ms);
  flush();
}
