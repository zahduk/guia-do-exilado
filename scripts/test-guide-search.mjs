// Usage: npm run test:guide-search
// The search of the Guides page looks inside the published texts, opened or not.
import { installTsHarness, collector, provide } from './fixtures/test-harness.mjs';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { guide } from './fixtures/content-samples.mjs';

globalThis.localStorage = { getItem: () => null, setItem: () => undefined };

const TEXTS = {
  h1: guide({ chapters: [{ title: 'Começo', blocks: [{ t: 'p', text: 'Onde cai o Headhunter.' }] }], other: null }),
  h2: guide({ chapters: [{ title: 'Começo', blocks: [{ t: 'p', text: 'Texto novo com Mageblood.' }] }], other: null }),
};
const net = { on: true, asked: [], images: [] };
const card = (id, hash) => ({ ...guide({ other: null }), id, hash, title: id, desc: '', cover: 'cover', at: 1, chapters: ['Começo'] });
const list = { enabled: true, readAt: 1, builds: [], creators: [], gone: [], offline: false, guides: [card('so-online', 'h1'), card('mudou', 'h2')] };
const bridge = {
  content: {
    list: async () => ({ ok: true, data: { ...list, guides: [...list.guides] } }),
    guide: async (hash) => (net.asked.push(hash), net.on ? { ok: true, data: TEXTS[hash] } : { ok: false }),
    image: async (hash) => (net.images.push(hash), { ok: true, data: 'data:' }),
  },
};
class BuildsService {}
class DataService {}
class GuideIconsService {}
class I18n {}
const screen = (name) => ({ [name]: class {} });
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    '../background/data.service': { DataService },
    '../builds/builds.service': { BuildsService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../submissions/content-shell.component': screen('ContentShellComponent'),
    './guide-card.component': screen('GuideCardComponent'),
    './guide-chapter.component': screen('GuideChapterComponent'),
    './guide-filters.component': screen('GuideFiltersComponent'),
    './guide-searches.component': screen('GuideSearchesComponent'),
    './guide-toc.component': screen('GuideTocComponent'),
    './guide-icons.service': { GuideIconsService },
    './guides-index': { guidesFor: () => [{ ...card('mudou', undefined), category: 'x', level: 'x', chapters: [{ id: 'c1', title: 'Começo', blocks: [{ t: 'p', text: 'Texto velho com Pathkeepers.' }] }] }] },
  },
});
const { signal, flush } = useAngularSignals();
Object.assign(globalThis.__harnessModules['@angular/core'], { Injector: class {}, afterNextRender: () => undefined });
provide(globalThis.__harnessModules['@angular/core'].Injector, {});
provide(DataService, { searchable: (text) => text });
provide(GuideIconsService, { load: () => undefined });
provide(I18n, { lang: () => 'pt-BR', t: (k) => k });
provide(BuildsService, {});
const web = '../renderer/src/web/';
const { ContentFeedService } = await import(web + 'submissions/content-feed.service.ts');
const { GuidesState } = await import(web + 'guides/guides.state.ts');
const { GuidesComponent } = await import(web + 'guides/guides.component.ts');

const t = collector('busca nos guias');
const feed = new ContentFeedService();
provide(ContentFeedService, feed);
const state = new GuidesState();
state.creator = () => undefined;
provide(GuidesState, state);
const page = new GuidesComponent();
const settle = async () => {
  for (let i = 0; i < 3; i++) {
    flush();
    await new Promise((r) => setImmediate(r));
  }
};
const find = async (query) => {
  state.query.set(query);
  await settle();
  return page.filtered().map((g) => g.id);
};

await feed.load();
await settle();
t.same(net.asked, [], 'sem busca, nenhum texto é pedido');
net.on = false;
t.same([await find('headhunter'), net.asked.length], [[], 2], 'sem internet: nada encontrado');
t.same([await find('headhunt'), net.asked.length], [[], 2], 'e cada letra digitada não pede tudo de novo');
net.on = true;
await feed.load();
net.images = [];
t.same(await find('headhunter'), ['so-online'], 'acha a palavra do texto publicado sem abrir o guia');
t.same([await find('mageblood'), await find('pathkeepers')], [['mudou'], []], 'vale o texto novo, e não o que veio com o app');
t.same([net.asked.length, net.images], [4, []], 'cada texto é pedido uma vez só, e sem as imagens');
t.done();
