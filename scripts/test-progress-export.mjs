// Usage: npm run test:progress-export
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installTsHarness, provide, signal } from './fixtures/test-harness.mjs';
import { campaignJson, campaignJsonName, campaignMarkdown } from '../renderer/src/web/leveling/progress-export.ts';

const t = (key, p) => (p ? `${key}(${Object.values(p).join('/')})` : key);
const act = (n, over = {}) => ({ act: n, label: `Ato ${n}`, done: 10, total: 10, secs: 600, rec: 0, time: '10:00', recTime: '—', diff: '—', ...over });
const base = {
  exportedAt: '2026-12-10T15:30:00.000Z',
  character: 'Zed',
  className: 'Bruxa',
  level: 42,
  area: 'Ogham Village',
  finished: false,
  totalSecs: 1500,
  totalTime: '25:00',
  deaths: 3,
  stepsDone: 15,
  stepsTotal: 20,
  acts: [act(1, { rec: 540, recTime: '09:00', diff: '+01:00' }), act(2, { done: 5, secs: 900, time: '15:00' })],
  bonuses: [
    { act: 1, title: '+10% resistência ao fogo', where: 'Clearfell', done: true },
    { act: 2, title: 'Espírito +30', where: '', done: false },
  ],
};

const md = campaignMarkdown(base, t);
assert.ok(md.startsWith('# timer.md.title\n'), 'título traduzido');
assert.ok(md.includes('| timer.md.character | Zed (Bruxa) |'), 'personagem com a classe');
assert.ok(md.includes('| timer.md.level | 42 |'), 'nível');
assert.ok(md.includes('| timer.md.deaths | 3 |'), 'mortes');
assert.ok(md.includes('| camp.col.progress | 15/20 (75%) |'), 'progresso geral');
assert.ok(md.includes('| timer.md.status | timer.md.ongoing |'), 'run em andamento');
assert.ok(md.includes('| Ato 1 | 10/10 (100%) | 10:00 | 09:00 | +01:00 |'), 'linha do ato com recorde');
assert.ok(md.includes('| Ato 2 | 5/10 (50%) | 15:00 | — | — |'), 'ato sem recorde');
assert.ok(md.includes('## timer.md.bonuses(1/2)'), 'contagem de bônus');
assert.ok(md.includes('- [x] +10% resistência ao fogo (Clearfell)'), 'bônus pego com o lugar');
assert.ok(md.includes('- [ ] Espírito +30\n'), 'bônus sem lugar');

const noLevel = campaignMarkdown({ ...base, level: null, className: '', character: '', bonuses: [], finished: true }, t);
assert.ok(!noLevel.includes('timer.md.level'), 'sem nível conhecido, a linha some');
assert.ok(noLevel.includes('| timer.md.character | — |'), 'personagem desconhecido');
assert.ok(noLevel.includes('timer.finished'), 'run concluída');
assert.ok(noLevel.includes('_timer.md.noBonuses_'), 'lista de bônus vazia');
assert.ok(campaignMarkdown({ ...base, character: 'A|B' }, t).includes('A\\|B (Bruxa)'), 'barra vertical escapada na tabela');

const json = JSON.parse(campaignJson(base));
assert.equal(json.version, 1);
assert.deepEqual(json.run, { finished: false, totalSeconds: 1500, deaths: 3, stepsDone: 15, stepsTotal: 20 });
assert.deepEqual(json.acts[0], { act: 1, done: 10, total: 10, seconds: 600, recordSeconds: 540 });
assert.equal(json.acts[1].recordSeconds, null, 'sem recorde vira null');
assert.equal(json.bonuses.length, 2);

// The Export menu of the Campaign screen: the area comes from the log, which also names maps and hideouts.
{
  const cls = (name) => ({ [name]: class {} });
  const mocks = {
    '../background/config.service': cls('ConfigService'),
    '../background/log-watcher.service': cls('LogWatcherService'),
    './campaign.state': cls('CampaignState'),
    './guide-engine.service': cls('GuideEngine'),
    './rewards.service': cls('RewardsService'),
    './timer.service': { ...cls('TimerService'), formatSeconds: String },
    '../i18n/i18n': { ...cls('I18n'), ...cls('TPipe') },
  };
  let copied = '';
  let file = '';
  const bridge = { clipboard: { write: async (text) => ((copied = text), true) }, files: { saveExport: async (_name, text) => (file = text) } };
  installTsHarness({
    virtual: {
      ...mocks,
      './config.service': mocks['../background/config.service'],
      '../background/bridge': { bridge },
      '../ui/click-outside.directive': cls('ClickOutsideDirective'),
      '../ui/icon.component': cls('IconComponent'),
      './campaign-perf-chart.component': cls('CampaignPerfChartComponent'),
    },
  });
  const use = (path, value) => provide(Object.values(mocks[path])[0], value);
  const { DataService } = await import('../renderer/src/web/background/data.service.ts');
  use('../background/config.service', { config: () => ({ ui: { gameNames: 'en' } }) });
  const data = new DataService();
  data.areas.set(JSON.parse(fs.readFileSync('renderer/public/data/areas.json', 'utf8')).areas);
  provide(DataService, data);
  const areaId = signal(null);
  use('../background/log-watcher.service', { areaId, character: () => 'Zed', className: () => 'Bruxa', level: () => 70 });
  use('./campaign.state', { areaName: (id) => data.areaName(id), stepsDone: () => 0, perfActs: () => [], toast: signal('') });
  use('./guide-engine.service', { current: () => null, finished: () => true, steps: () => [] });
  use('./rewards.service', {});
  use('./timer.service', { run: () => null, totalSeconds: () => 0, totalLabel: () => '00:00' });
  use('../i18n/i18n', { t });
  globalThis.window ??= globalThis;
  const { CampaignPerfComponent } = await import('../renderer/src/web/leveling/campaign-perf.component.ts');
  const screen = new CampaignPerfComponent();
  const exported = async (id) => {
    areaId.set(id);
    await screen.copySummary();
    await screen.exportJson();
    clearTimeout(screen.flashTimer);
    return [/timer\.md\.area \| (.+) \|/.exec(copied)[1], JSON.parse(file).character.area];
  };
  assert.deepEqual(await exported('g3_town'), ['Ziggurat Encampment', 'Ziggurat Encampment']);
  for (const id of ['hideoutfelled', 'mapaugury', null]) assert.deepEqual(await exported(id), ['—', ''], `${id}: sem o id do log`);
}

process.env.TZ = 'America/Sao_Paulo';
assert.equal(campaignJsonName('Zed', '2026-12-25T01:30:00.000Z'), 'campanha-Zed-2026-12-24.json', 'de noite no Brasil, o dia é o do jogador');
assert.equal(campaignJsonName('Zed', base.exportedAt), 'campanha-Zed-2026-12-10.json');
assert.equal(campaignJsonName('Ação_01', base.exportedAt), 'campanha-Ação_01-2026-12-10.json');
assert.equal(campaignJsonName('../x:y', base.exportedAt), 'campanha-xy-2026-12-10.json', 'sem caracteres de caminho');
assert.equal(campaignJsonName('', base.exportedAt), 'campanha-run-2026-12-10.json');

console.log('progress-export: tudo certo');
