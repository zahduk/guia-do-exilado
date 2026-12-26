// Usage: npm run test:pob-profile
// My character's build in the Upgrader and the comparison card when the chosen PoB2 loadout is not in the build any more;
// pasting, replacing and deleting builds without losing the player's files.
import { collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('perfil do PoB');

class ConfigService {}
class DataService {}
class ItemLangService {}
globalThis.document = { body: { classList: { add: () => undefined } }, documentElement: {} };

// Stands for PoB2: `loadouts` are the ones the build has now, `down` the error it gives after finding the loadout.
const engine = { loadouts: [], down: '' };
const failed = (code) => ({ ok: false, code, error: `engine: ${code}` });
const card = { show: () => undefined };
// The dialogs, the pasted text and the PoB2 folders, as each part answers them.
const main = { picked: '', imported: null, found: null, valid: null };
const deleted = [];
const bridge = {
  isElectron: true,
  pob: {
    onStatus: () => () => undefined,
    status: async () => ({ state: 'idle' }),
    pickXml: async () => main.picked,
    deleteXml: async (file) => void deleted.push(file),
    discover: async () => ({ ok: true, data: { selected: main.found } }),
    validate: async () => ({ ok: true, data: main.valid }),
    setPreset: (o) => bridge.pob.loadBuild(o),
    evaluate: async (o) => {
      const { ok, code, error } = await bridge.pob.loadBuild(o);
      return ok ? { ok, data: { with: o.loadout } } : { ok, code, error };
    },
    loadBuild: async (o) => {
      if (o.loadout && !engine.loadouts.includes(o.loadout)) return failed('LOADOUT_NOT_FOUND');
      if (engine.down) return failed(engine.down);
      return { ok: true, data: { opened: { loadout: o.loadout, context: o.context, skill: o.skill }, presets: { loadouts: engine.loadouts } } };
    },
  },
  character: { import: async () => main.imported() },
  compare: { onState: (cb) => ((card.show = cb), () => undefined) },
};
installTsHarness({
  virtual: {
    './config.service': { ConfigService },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../item-check/item-lang.service': { ItemLangService },
    './bridge': { bridge },
    '../background/bridge': { bridge },
    './compare-card.component': { CompareCardComponent: class {} },
  },
});
// Names these files import that the harness does not have.
Object.assign(globalThis.__harnessModules['@angular/core'], { Pipe: null, PipeTransform: null, OnDestroy: null });
const web = '../renderer/src/web/';
const { I18n } = await import(web + 'i18n/i18n.ts');
const { PobService } = await import(web + 'background/pob.service.ts');
const { CompareOverlayComponent } = await import(web + 'compare/compare-overlay.component.ts');

provide(ItemLangService, { isPt: () => false, translate: (text) => text });
provide(DataService, { namesMode: () => 'en', gameName: (en) => en });

// The app with My character saved as `choices` says.
function open(choices, lang = 'pt-BR') {
  const config = signal({
    ui: { lang },
    character: { profileId: 'character' },
    pob: {
      pobPath: 'pob2',
      profiles: [
        { id: 'other', name: 'Outra', xmlPath: 'other.xml', loadoutId: 'Mapas' },
        { id: 'character', xmlPath: 'character.xml', context: 'MAP', ...choices },
      ],
    },
  });
  provide(ConfigService, { config, update: config.update, patch: (k, v) => config.update((c) => ({ ...c, [k]: { ...c[k], ...v } })) });
  provide(I18n, new I18n());
  Object.assign(engine, { loadouts: ['Mapas', 'Chefes'], down: '' });
  const pob = new PobService();
  const saved = (id = 'character') => config().pob.profiles.find((p) => p.id === id);
  return { pob, saved, config };
}

{
  const { pob, saved } = open({ loadoutId: 'Mapas', context: 'BOSS', skillId: 'arc' });
  same(
    [await pob.loadActiveProfile(), pob.loadedBuild()?.opened, pob.error()],
    [true, { loadout: 'Mapas', context: 'BOSS', skill: 'arc' }, ''],
    'loadout que existe: a build abre com ele, sem mensagem',
  );
  same(saved().loadoutId, 'Mapas', 'e a escolha continua salva');
}

{
  // Regression: with the saved loadout gone, the Upgrader never opened the build again and only showed a generic error.
  const { pob, saved } = open({ loadoutId: 'Mapas', context: 'BOSS', skillId: 'arc' });
  engine.loadouts = ['Chefes'];
  same(
    [await pob.loadActiveProfile(), pob.loadedBuild()?.opened],
    [true, { loadout: '', context: 'BOSS', skill: 'arc' }],
    'loadout que sumiu: a build abre como foi salva, com as outras escolhas do jogador',
  );
  same(pob.presets()?.loadouts, ['Chefes'], 'e mostra os loadouts que ela tem agora');
  ok(/loadout/i.test(pob.error()) && !/engine/.test(pob.error()), `a mensagem fala do loadout, sem o texto cru do PoB2: "${pob.error()}"`);
  ok(!pob.busy(), 'os botões do Upgrader voltam a funcionar');
  same([saved().loadoutId, saved('other').loadoutId], ['', 'Mapas'], 'a escolha antiga é esquecida só no Meu personagem');
  same([await pob.loadActiveProfile(), pob.error()], [true, ''], 'na próxima vez abre sem repetir a mensagem');
}

{
  const { pob, saved } = open({ loadoutId: 'Mapas', itemSetId: '3', treeSetId: '2' });
  engine.loadouts = ['Chefes'];
  await pob.loadActiveProfile();
  same(
    [await pob.updatePreset({ loadoutId: 'Chefes' }), pob.loadedBuild()?.opened.loadout, pob.error()],
    [true, 'Chefes', ''],
    'escolher outro loadout, como a mensagem sugere, resolve',
  );
  same(
    [saved().loadoutId, saved().itemSetId, saved().treeSetId],
    ['Chefes', '', ''],
    'e o loadout novo não fica com os conjuntos de itens e de árvore de antes',
  );
}

// PoB2 saved the build without the loadout while the Upgrader was open.
{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  await pob.loadActiveProfile();
  engine.loadouts = ['Chefes'];
  same(
    [await pob.updatePreset({ context: 'BOSS' }), pob.loadedBuild()?.opened, saved().loadoutId, pob.presets()?.loadouts],
    [true, { loadout: '', context: 'BOSS', skill: '' }, '', ['Chefes']],
    'loadout que sumiu com o Upgrader aberto: trocar outra escolha abre a build com ela',
  );
  ok(/loadout/i.test(pob.error()), 'e a mensagem fala do loadout');
}
{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  await pob.loadActiveProfile();
  engine.loadouts = ['Chefes'];
  const res = await pob.evaluateText('Item Class: Rings');
  same([res.ok, res.data?.with, saved().loadoutId], [true, '', ''], 'e colar um item compara com a build como foi salva');
  ok(/loadout/i.test(pob.error()) && !pob.busy(), 'com a mensagem do loadout e os botões funcionando');
}
{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  await pob.loadActiveProfile();
  Object.assign(engine, { loadouts: [], down: 'BUILD_NOT_FOUND' });
  const res = await pob.evaluateText('Item Class: Rings');
  same([res.ok, saved().loadoutId, pob.busy()], [false, '', false], 'se a build também não abre sem o loadout, o item não é comparado e nada fica preso');
}

{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  engine.down = 'WORKER_UNHEALTHY';
  const opened = await pob.loadActiveProfile();
  same([opened, pob.loadedBuild(), saved().loadoutId], [false, null, 'Mapas'], 'PoB2 parado não apaga o loadout escolhido');
  ok(pob.error() && !/loadout/i.test(pob.error()), `e a mensagem não fala do loadout: "${pob.error()}"`);
}

{
  const { pob } = open({ loadoutId: 'Mapas' });
  Object.assign(engine, { loadouts: [], down: 'BUILD_NOT_FOUND' });
  same(
    [await pob.loadActiveProfile(), pob.errorCode(), pob.busy()],
    [false, 'BUILD_NOT_FOUND', false],
    'se a build também não abre sem o loadout, o erro mostrado é o de agora',
  );
}

// --- Pasting another character
{
  const { pob, saved, config } = open({ loadoutId: 'Mapas', context: 'BOSS', skillId: 'arc' });
  await pob.loadActiveProfile();
  main.imported = async () => ({ ok: false, code: 'bad-code' });
  same(
    [(await pob.setCharacter('texto errado')).code, saved().xmlPath, pob.loadedBuild()?.opened.loadout, pob.busy()],
    ['bad-code', 'character.xml', 'Mapas', false],
    'colar um código errado: diz o motivo e o personagem de antes continua aberto',
  );
  main.imported = () => Promise.reject(new Error('disco cheio'));
  await pob.setCharacter('código').catch(() => undefined);
  same([saved().xmlPath, pob.busy()], ['character.xml', false], 'falha ao gravar: o personagem continua, e os botões não ficam presos');
  main.imported = async () => ({ ok: true, xmlPath: 'novo.xml', meta: { level: 92, className: 'Witch', ascendancy: 'Lich' } });
  let onLoad = 'nada';
  const { loadBuild } = bridge.pob;
  bridge.pob.loadBuild = async (o) => ((onLoad = [o.buildPath, pob.loadedBuild()]), loadBuild(o));
  await pob.setCharacter(' código ');
  bridge.pob.loadBuild = loadBuild;
  same(onLoad, ['novo.xml', null], 'colar outro: os números do antigo somem antes de o novo abrir');
  same(
    [saved().name, saved().context, saved().skillId, saved().loadoutId, config().pob.profiles.map((p) => p.id)],
    ['Lich · Nv. 92', 'BOSS', 'arc', undefined, ['other', 'character']],
    'fica um personagem só, com Mapa ou Chefe como você deixou, e as builds salvas continuam',
  );
  config.update((c) => ({ ...c, pob: { ...c.pob, enabled: false } }));
  await pob.setCharacter('código');
  same(config().pob.enabled, false, 'colar de novo não religa a comparação que você desligou');
  await pob.clearCharacter();
  same([deleted.splice(0), config().pob.profiles.map((p) => p.id), pob.loadedBuild()], [['novo.xml'], ['other'], null], 'tirar o personagem apaga só a cópia dele');
}

// --- Saved builds
{
  const { pob, config } = open({});
  main.picked = 'C:\\Builds\\Minha build.xml';
  const mine = await pob.addProfileFromXml();
  const again = await pob.addProfileFromXml();
  main.picked = '';
  same([mine.name, again.id === mine.id, await pob.addProfileFromXml(), pob.profiles().length], ['Minha build', true, null, 2], 'abrir o mesmo arquivo duas vezes não repete a build, e cancelar não faz nada');
  pob.setFollowed(mine.id);
  await pob.deleteProfile(mine.id);
  same([deleted, config().pob.activeProfileId, pob.profiles().map((p) => p.id)], [[], '', ['other']], 'tirar da lista uma build aberta de um arquivo seu não apaga o arquivo');
  await pob.deleteProfile('character');
  await pob.deleteProfile('other');
  same([deleted.splice(0), config().pob.profiles.map((p) => p.id)], [['other.xml'], ['character']], 'a cópia que o app fez é apagada junto, e o Meu personagem não sai por aqui');
}

// --- Two choices in a row: the first answer comes last
{
  const { pob } = open({});
  const { loadBuild } = bridge.pob;
  let release;
  const slow = new Promise((resolve) => (release = resolve));
  bridge.pob.loadBuild = async (o) => (o.context === 'MAP' ? slow.then(() => loadBuild(o)) : loadBuild(o));
  const first = pob.loadActiveProfile();
  await pob.updatePreset({ context: 'BOSS' });
  release();
  bridge.pob.loadBuild = loadBuild;
  same([await first, pob.loadedBuild().opened.context, pob.busy()], [false, 'BOSS', false], 'trocar para Chefe enquanto Mapa abre: ficam os números de Chefe');
}
{
  const { pob } = open({});
  const { loadBuild } = bridge.pob;
  const answers = { 'character.xml': Promise.withResolvers(), 'novo.xml': Promise.withResolvers() };
  bridge.pob.loadBuild = async (o) => (await answers[o.buildPath].promise, { ok: true, data: { of: o.buildPath, presets: { loadouts: [] } } });
  main.imported = async () => ({ ok: true, xmlPath: 'novo.xml', meta: { level: 92, className: 'Witch' } });
  const old = pob.loadActiveProfile();
  const paste = pob.setCharacter('código');
  await new Promise((r) => setTimeout(r));
  answers['character.xml'].resolve();
  await old;
  const midway = [pob.loadedBuild(), pob.busy()];
  answers['novo.xml'].resolve();
  await paste;
  bridge.pob.loadBuild = loadBuild;
  same([midway, pob.loadedBuild().of, pob.busy()], [[null, true], 'novo.xml', false], 'colar outro personagem enquanto o antigo abre: espera o novo, sem mostrar o antigo');
}

// --- The PoB2 folder
{
  const { pob, config } = open({});
  main.found = { path: 'achado', version: '2' };
  main.valid = { valid: false, code: 'POB_PATH_INVALID', message: 'engine: no Launch.lua' };
  await pob.discover(true);
  same(config().pob.pobPath, 'pob2', 'procurar o PoB2 não troca a pasta que você escolheu e funciona');
  same([await pob.setPobPath('errada'), config().pob.pobPath], [false, 'pob2'], 'pasta sem o PoB2 não é salva');
  ok(pob.error() && !/engine/.test(pob.error()), `e a mensagem explica: "${pob.error()}"`);
  await pob.validatePath();
  await pob.discover(true);
  same([config().pob.pobPath, pob.validation()?.valid], ['achado', true], 'pasta que deixou de existir: usa a que o app achou');
}

// --- Ctrl+Shift+C card
for (const lang of ['pt-BR', 'en']) {
  open({}, lang);
  const overlay = new CompareOverlayComponent();
  const shown = (code) => {
    card.show({ status: 'error', seq: 1, raw: '', code, error: 'engine: unknown' });
    return { title: overlay.errorTitle(), body: overlay.errorBody() };
  };
  const lost = shown('LOADOUT_NOT_FOUND');
  ok(
    /loadout/i.test(lost.title) && /Upgrader/.test(lost.body),
    `cartão de comparação (${lang}): diz que o loadout sumiu e onde resolver: ${JSON.stringify(lost)}`,
  );
  const other = shown('SOMETHING_NEW');
  ok(
    !/loadout/i.test(other.title) && !/engine|compare\.err/.test(other.title + other.body),
    `cartão de comparação (${lang}): erro desconhecido fica com o texto geral: ${JSON.stringify(other)}`,
  );
}

done();
