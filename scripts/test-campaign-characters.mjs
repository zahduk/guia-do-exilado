// Usage: npm run test:campaign-characters
// One campaign (guide step and timer) per character, driven by log events with the real services and guide.
import assert from 'node:assert/strict';
import { createApp, clock, bridgeCalls, defaultConfig } from './leveling-harness.mjs';

globalThis.location ??= { hash: '' };
const ng = await import('@angular/core');
const { Injector } = ng;
const { CampaignState } = await import('../renderer/src/web/leveling/campaign.state.ts');
const { RewardsService } = await import('../renderer/src/web/leveling/rewards.service.ts');

let checked = 0;
let errors = 0;
const test = (name, fn) => {
  checked++;
  try {
    fn();
  } catch (err) {
    errors++;
    console.error(`FALHOU: ${name}\n  ${err.message}`);
  }
};

const ENV = { focusDetection: true, poeFocused: true, appFocused: false, idleSec: 0, gameMissing: false };
const lastSaved = () => bridgeCalls.stateSets.at(-1);

// One app session. `history` is what the log read emits on opening: [character, level, area, login].
function open({ saved, config, seed = null, history = [] } = {}) {
  clock.now += 3_600_000;
  localStorage.removeItem('gde.lastLevel');
  if (seed) localStorage.setItem('gde.lastLevel', JSON.stringify({ character: seed, className: 'Monk', level: 30 }));
  const app = createApp({ saved, config });
  app.log.env.set({ ...ENV });
  const e = app.engine();
  const t = app.timer();
  const c = app.characters();
  e.init();
  app.withFakeIntervals(() => t.init());
  app.log.start();
  c.init();
  const [name, level, area, login] = history;
  if (name) app.level(name, level, true);
  if (area) app.area(area, true);
  if (login) app.login(true);
  const tick = app.intervals.find((i) => i.ms === 1000).cb;
  // A jump of the clock would count up to 2 s in the first tick.
  const play = (seconds) => {
    t.lastTick = clock.now;
    for (let s = 0; s < seconds; s++) {
      clock.now += 1000;
      tick();
    }
  };
  const go = (...ids) => {
    for (const id of ids) {
      clock.now += 30_000;
      app.area(id);
    }
  };
  const names = () => c.list().map((x) => x.name).sort();
  return { app, e, t, c, play, go, names, step: () => e.current()?.id, act: () => e.currentAct(), who: () => c.owner(), secs: () => Math.round(t.totalSeconds()) };
}

// Ana in Act 3 (level 30), timer running.
function withAna() {
  const s = open();
  s.app.login();
  s.go('g3_1');
  s.t.start();
  s.app.level('Ana', 30);
  s.app.level('Ana', 31);
  s.play(300);
  return s;
}

test('o progresso de antes da mudança fica com o personagem que estava jogando', () => {
  const saved = { guide: { stepId: 'a2-05' }, timer: { run: null, currentAct: 2, manualPause: false }, history: [] };
  const s = open({ saved, seed: 'Ana', history: ['Ana', 30, 'hideoutfelled'] });
  assert.deepEqual([s.who(), s.step(), s.names()], ['Ana', 'a2-05', ['Ana']]);
  assert.equal(lastSaved().characters.Ana.guide.stepId, 'a2-05');
});

test('sem personagem conhecido, o progresso fica com o primeiro que subir de nível', () => {
  const s = open({ saved: { guide: { stepId: 'a2-05' }, timer: { run: null, currentAct: 2, manualPause: false }, history: [] } });
  assert.equal(s.who(), '');
  s.app.level('Ana', 30);
  assert.deepEqual([s.who(), s.step(), s.names()], ['Ana', 'a2-05', ['Ana']]);
});

test('personagem novo começa do início, e o outro volta de onde parou', () => {
  const s = withAna();
  const at = s.step();
  assert.equal(s.act(), 3);
  s.app.login();
  s.go('g1_1');
  s.play(120);
  s.go('g1_town', 'g1_2');
  s.app.level('Bia', 2);
  assert.deepEqual([s.who(), s.act(), s.secs(), s.t.currentAct(), s.t.run().character], ['Bia', 1, 120, 1, 'Bia']);
  const bia = s.step();
  s.app.level('Bia', 3);
  s.play(60);
  s.app.login();
  s.go('g3_town');
  s.play(10);
  s.app.level('Ana', 32);
  assert.equal(at, 'a3-01');
  assert.deepEqual([s.who(), s.step(), s.secs(), s.t.currentAct(), s.t.run().character], ['Ana', 'a3-02', 310, 3, 'Ana'], 'a Ana volta com a etapa e o tempo dela, na primeira subida de nível');
  s.app.login();
  s.go('g1_town');
  s.app.level('Bia', 4);
  assert.deepEqual([s.who(), s.step(), s.secs()], ['Bia', bia, 180]);
  assert.deepEqual(s.names(), ['Ana', 'Bia']);
});

test('personagem que andou sem o app aberto vai para onde está agora, nunca para trás', () => {
  const s = withAna();
  s.app.login();
  s.go('g1_1', 'g1_town', 'g1_2');
  s.app.level('Bia', 2);
  s.app.level('Bia', 3);
  s.app.login();
  s.go('g3_1');
  s.app.level('Ana', 32);
  s.app.login();
  s.go('g2_1');
  s.app.level('Bia', 16);
  assert.deepEqual([s.who(), s.act()], ['Bia', 2]);
  s.app.login();
  s.go('g1_2');
  s.app.level('Ana', 33);
  assert.deepEqual([s.who(), s.act()], ['Ana', 3], 'uma visita ao Ato 1 não desfaz o Ato 3');
});

test('quem pulou uma etapa continua na da frente, também depois de relogar e de subir de nível', () => {
  const s = open({ saved: { guide: { stepId: 'a1-18' }, timer: { run: null, currentAct: 1, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 9, 'g1_11'] });
  s.go('g1_13_1');
  s.app.level('Ana', 10);
  assert.equal(s.step(), 'a1-20');
  s.go('g1_11');
  s.app.level('Ana', 11);
  assert.equal(s.step(), 'a1-20');
  s.app.login();
  s.go('g1_town');
  s.app.level('Ana', 12);
  assert.equal(s.step(), 'a1-20');
});

test('olhada numa área à frente e volta: subir de nível depois não pula as etapas do meio', () => {
  const s = open({ saved: { guide: { stepId: 'a1-18' }, timer: { run: null, currentAct: 1, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 9, 'g1_11'] });
  s.go('g1_13_1', 'g1_11');
  assert.equal(s.step(), 'a1-18');
  s.app.level('Ana', 10);
  assert.equal(s.step(), 'a1-18');
});

test('personagem que o app ainda não conhecia entra na altura em que está', () => {
  const s = withAna();
  s.app.login();
  s.go('g2_1');
  s.app.level('Caio', 17);
  assert.equal(s.who(), 'Ana', 'nome desconhecido só vale na segunda subida seguida');
  s.app.level('Caio', 18);
  assert.deepEqual([s.who(), s.act(), s.t.currentAct()], ['Caio', 2, 2]);
  assert.equal(s.secs(), 0);
  assert.equal(lastSaved().characters.Ana.timer.run.acts[2], 300);
});

test('campanha concluída: o personagem novo não conclui, e a do primeiro continua concluída', () => {
  const s = open({ saved: { guide: { stepId: 'a6-05', finished: true }, timer: { run: null, currentAct: 6, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 80, 'hideoutfelled'] });
  assert.equal(s.e.finished(), true);
  s.app.login();
  s.go('g3_1');
  s.app.level('Caio', 30);
  s.app.level('Caio', 31);
  assert.deepEqual([s.who(), s.e.finished(), s.act()], ['Caio', false, 3]);
  s.app.login();
  s.go('hideoutfelled');
  s.app.level('Ana', 81);
  assert.deepEqual([s.who(), s.e.finished()], ['Ana', true]);
});

test('personagem de endgame desconhecido entra como campanha concluída', () => {
  const s = withAna();
  s.app.login();
  s.go('mapaugury');
  s.app.level('Duda', 82);
  s.app.level('Duda', 83);
  assert.deepEqual([s.who(), s.e.finished(), s.t.run()], ['Duda', true, null]);
});

test('membro do grupo subindo de nível não troca a campanha', () => {
  const s = withAna();
  const at = s.step();
  s.app.level('Amigo', 50);
  s.app.level('Amigo', 51);
  s.app.level('Novato', 2);
  assert.deepEqual([s.who(), s.step(), s.names()], ['Ana', at, ['Ana']]);
  s.app.level('Ana', 32);
  assert.equal(s.who(), 'Ana');
});

test('novato do grupo, com você já no Ato 3, não vira personagem seu', () => {
  const s = open();
  s.go('g3_1');
  s.app.level('Ana', 30);
  s.app.level('Novato', 2);
  assert.deepEqual([s.who(), s.names(), s.act()], ['Ana', ['Ana'], 3]);
});

test('reabrir o app guarda tudo, e o histórico do log não troca para um nome desconhecido', () => {
  const a = withAna();
  const at = a.step();
  a.app.login();
  a.go('g1_1', 'g1_town', 'g1_2');
  a.app.level('Bia', 2);
  a.app.level('Bia', 3);
  const saved = lastSaved();
  const b = open({ saved, seed: 'Bia', history: ['Ana', 31, 'g3_1'] });
  assert.deepEqual([b.who(), b.step()], ['Ana', at], 'jogou com a Ana enquanto o app estava fechado');
  const c = open({ saved, seed: 'Bia', history: ['Amigo', 60, 'g1_2'] });
  assert.equal(c.who(), 'Bia');
});

test('o tempo entre a tela de seleção e a primeira subida de nível é de quem está jogando', () => {
  const s = withAna();
  s.app.login();
  s.go('g1_1', 'g1_town', 'g1_2');
  s.app.level('Bia', 2);
  s.app.level('Bia', 3);
  const bia = s.secs();
  s.app.login();
  s.go('g3_town');
  s.play(100);
  s.app.death('Bia');
  s.app.level('Ana', 32);
  assert.deepEqual([s.secs(), s.t.run().deaths], [400, 1]);
  assert.equal(Math.round(lastSaved().characters.Bia.timer.run.acts.reduce((x, y) => x + y, 0)), bia);
});

test('mais de 10 minutos até o nível 2 não zera o cronômetro do personagem novo', () => {
  const s = withAna();
  s.app.login();
  s.go('g1_1');
  s.play(900);
  s.app.level('Bia', 2);
  assert.deepEqual([s.secs(), s.t.history().length], [900, 0]);
  s.app.level('Bia', 3);
  assert.equal(s.secs(), 900);
});

test('escolher na tela troca na hora, e o log confirma ou corrige', () => {
  const s = withAna();
  const at = s.step();
  s.app.login();
  s.go('g1_1', 'g1_town', 'g1_2');
  s.app.level('Bia', 2);
  s.app.level('Bia', 3);
  const bia = s.step();
  s.app.login();
  s.c.choose('Ana');
  assert.deepEqual([s.who(), s.step(), s.app.log.character(), s.app.log.level()], ['Ana', at, 'Ana', 31]);
  s.go('g3_town');
  s.app.level('Ana', 32);
  const now = s.step();
  assert.deepEqual([s.who(), now], ['Ana', 'a3-02'], 'e a campanha segue andando');
  s.c.choose('Bia');
  assert.deepEqual([s.who(), s.step()], ['Bia', bia]);
  s.go('g3_1');
  s.c.choose('Ana');
  assert.deepEqual([s.who(), s.step()], ['Ana', now]);
  s.c.choose('Bia');
  assert.equal(s.step(), bia, 'olhar a Bia enquanto a Ana joga não mexe na campanha da Bia');
  s.c.choose('Ninguém');
  assert.equal(s.who(), 'Bia');
});

test('etapa mudada à mão depois de escolher fica guardada', () => {
  const s = withAna();
  s.app.login();
  s.go('g1_1', 'g1_town', 'g1_2');
  s.app.level('Bia', 2);
  s.app.level('Bia', 3);
  s.c.choose('Ana');
  clock.now += 5000;
  s.e.goTo('a3-02');
  s.c.choose('Bia');
  s.c.choose('Ana');
  assert.equal(s.step(), 'a3-02');
});

test('avanço automático desligado: cada um guarda a etapa marcada, sem andar sozinho', () => {
  const s = open({ config: defaultConfig({ guide: { autoAdvance: false } }) });
  s.go('g1_2');
  s.app.level('Ana', 5);
  s.e.goTo('a2-03');
  s.app.login();
  s.go('g1_2');
  s.app.level('Bia', 2);
  assert.deepEqual([s.who(), s.act()], ['Bia', 1]);
  s.app.level('Bia', 3);
  s.app.login();
  s.go('g3_1');
  s.app.level('Ana', 30);
  assert.deepEqual([s.who(), s.step()], ['Ana', 'a2-03']);
});

test('guarda até 20 personagens, os mais recentes', () => {
  const s = open();
  for (let i = 1; i <= 25; i++) {
    s.app.login();
    s.go('g1_1', 'g1_town', 'g1_2');
    s.app.level('P' + i, 2);
    s.app.level('P' + i, 3);
  }
  assert.equal(s.c.list().length, 20);
  assert.equal(s.c.list()[0].name, 'P25');
  assert.ok(!s.names().includes('P1'));
});

// Ana in Act 3 and Bia in Act 1, both saved; Bia is the one playing.
function anaAndBia() {
  const s = withAna();
  s.app.login();
  s.go('g1_1', 'g1_town', 'g1_2');
  s.app.level('Bia', 2);
  s.app.level('Bia', 3);
  return s;
}

test('dois amigos começando juntos: quem subiu primeiro fica com a campanha', () => {
  const s = open();
  s.app.login();
  s.go('g1_1');
  s.play(300);
  s.app.level('Ana', 2);
  s.app.level('Amigo', 2);
  s.app.level('Amigo', 3);
  s.play(200);
  s.app.level('Ana', 3);
  assert.deepEqual([s.who(), s.secs(), s.names()], ['Ana', 500, ['Ana']]);
  s.app.login();
  s.go('g1_town');
  s.app.level('Ana', 4);
  assert.deepEqual([s.who(), s.secs()], ['Ana', 500]);
});

test('amigo que sobe duas vezes antes de você: tudo volta quando você sobe', () => {
  const s = withAna();
  s.app.login();
  s.go('g3_town');
  s.play(100);
  s.app.level('Amigo', 40);
  s.app.level('Amigo', 41);
  assert.equal(s.who(), 'Amigo');
  s.go('hideoutfelled', 'g3_town');
  s.play(100);
  s.app.level('Ana', 32);
  assert.deepEqual([s.who(), s.step(), s.secs(), s.names()], ['Ana', 'a3-02', 500, ['Ana']], 'e o amigo não vira personagem seu');
  s.app.level('Amigo', 42);
  assert.equal(s.who(), 'Ana');
});

test('app aberto sem nível no log: um amigo subindo não toma a campanha', () => {
  withAna();
  const s = open({ saved: lastSaved(), seed: 'Ana', history: [null, null, 'g3_1'] });
  s.app.level('Amigo', 50);
  assert.equal(s.who(), 'Ana');
  s.app.level('Ana', 32);
  assert.deepEqual([s.who(), s.act()], ['Ana', 3]);
});

test('histórico que termina com um amigo não muda quem o app segue', () => {
  withAna();
  const s = open({ saved: lastSaved(), seed: 'Ana', history: ['Amigo', 60, 'g3_1'] });
  assert.deepEqual([s.who(), s.app.log.character()], ['Ana', 'Ana']);
  s.play(1000);
  s.app.level('Ana', 32);
  s.go('g3_town', 'g3_2_1');
  const at = s.step();
  const total = s.secs();
  s.app.login();
  s.go('g1_1');
  s.app.level('Bia', 2);
  s.app.login();
  s.go('g3_town');
  s.app.level('Ana', 33);
  assert.deepEqual([s.step(), s.secs()], [at, total]);
});

test('app aberto depois da troca: o conhecido que sobe de nível assume', () => {
  anaAndBia();
  const s = open({ saved: lastSaved(), seed: 'Bia', history: ['Ana', 31, 'g1_4'] });
  s.play(500);
  s.app.level('Bia', 4);
  assert.deepEqual([s.who(), s.act()], ['Bia', 1]);
  assert.equal(lastSaved().characters.Ana.guide.stepId, 'a3-01');
});

test('uma olhada rápida em outro personagem não mexe na campanha', () => {
  const s = withAna();
  s.go('g3_town', 'g3_2_1', 'g3_3');
  s.app.level('Ana', 32);
  const at = s.step();
  s.app.login();
  s.go('g1_4');
  s.play(300);
  s.app.login();
  s.go('g3_town');
  s.app.level('Ana', 33);
  assert.deepEqual([s.who(), s.step(), s.secs()], ['Ana', at, 300]);
});

test('uma olhada rápida não desfaz a campanha concluída', () => {
  const s = open({ saved: { guide: { stepId: 'a6-05', finished: true }, timer: { run: null, currentAct: 6, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 80, 'hideoutfelled'] });
  s.app.login();
  s.go('g1_1');
  s.app.login();
  s.go('hideoutfelled', 'mapaugury');
  s.app.level('Ana', 81);
  assert.deepEqual([s.step(), s.e.finished()], ['a6-05', true]);
});

test('personagem recriado com o mesmo nome começa do início, e a corrida antiga vai para o histórico', () => {
  const s = anaAndBia();
  s.app.login();
  s.go('g2_1');
  s.t.start();
  s.play(4000);
  s.app.level('Bia', 16);
  s.app.login();
  s.go('g3_town');
  s.app.level('Ana', 32);
  s.app.login();
  s.go('g1_1');
  s.play(300);
  s.app.level('Bia', 2);
  assert.deepEqual([s.who(), s.act(), s.secs()], ['Bia', 1, 300]);
  assert.ok(s.t.history().some((r) => r.character === 'Bia'));
});

test('estado antigo sem nível salvo não perde a campanha', () => {
  const run = { id: 'x', startedAt: new Date().toISOString(), acts: [100, 100, 100, 0, 0, 0], finished: false, character: 'Ana' };
  const s = open({ saved: { guide: { stepId: 'a3-05' }, timer: { run, currentAct: 3, manualPause: false }, history: [] } });
  s.app.login();
  s.go('g1_1');
  s.app.level('Bia', 2);
  const { Ana } = lastSaved().characters;
  assert.deepEqual([Ana.guide.stepId, Ana.timer.run.id], ['a3-05', 'x']);
});

test('jogar sem subir de nível conta para o mesmo personagem', () => {
  const s = anaAndBia();
  s.app.login();
  s.go('g3_town');
  s.app.level('Ana', 32);
  s.app.login();
  s.go('g3_2_1', 'g3_3');
  s.play(1200);
  const at = s.step();
  s.app.login();
  s.go('g1_4');
  s.app.level('Bia', 4);
  assert.deepEqual([s.who(), s.act()], ['Bia', 1]);
  s.app.login();
  s.go('g3_3');
  s.app.level('Ana', 33);
  assert.deepEqual([s.step(), s.secs()], [at, 1500]);
});

test('escolhido à mão e sem subir de nível: a campanha dele fica guardada', () => {
  const s = anaAndBia();
  s.app.login();
  s.c.choose('Ana');
  s.go('g3_town');
  s.play(1200);
  s.go('g3_2_1', 'g3_3');
  const at = s.step();
  s.app.login();
  s.go('g1_4');
  s.app.level('Bia', 4);
  s.c.choose('Ana');
  assert.deepEqual([s.step(), s.secs()], [at, 1500]);
});

test('olhar outro depois de mexer na etapa à mão não mistura as duas', () => {
  const s = anaAndBia();
  const bia = s.step();
  s.app.login();
  s.go('g3_town');
  s.app.level('Ana', 32);
  clock.now += 5000;
  s.e.next();
  s.c.choose('Bia');
  s.go('g3_1');
  s.c.choose('Ana');
  assert.equal(s.act(), 3);
  s.c.choose('Bia');
  assert.equal(s.step(), bia);
});

test('cronômetro ligado à mão antes de subir de nível continua', () => {
  const s = open();
  s.app.login();
  s.go('g2_1');
  s.app.level('Bia', 16);
  s.app.level('Bia', 17);
  s.app.login();
  s.go('g3_town');
  s.app.level('Ana', 30);
  s.app.level('Ana', 31);
  s.app.login();
  s.go('g2_1');
  s.t.start();
  s.play(600);
  s.app.level('Bia', 18);
  assert.deepEqual([s.who(), s.secs(), s.t.run().character], ['Bia', 600, 'Bia']);
});

// Logs in, goes to the area with the timer on, levels twice and plays 300 s.
function playAs(s, name, area, level) {
  s.app.login();
  s.go(area);
  if (!s.t.run()) s.t.start();
  s.app.level(name, level);
  s.app.level(name, level + 1);
  s.play(300);
}
const time = (saved) => Math.round((saved.timer.run?.acts ?? []).reduce((x, y) => x + y, 0));
const savedOf = (name) => lastSaved().characters[name];

test('amigo que já foi guardado não toma a sessão em que você subiu de nível', () => {
  playAs(open(), 'Ana', 'g3_1', 30);
  const s = open({ saved: lastSaved(), seed: 'Ana' });
  s.app.login();
  s.go('g3_town');
  s.app.level('Amigo', 40);
  s.app.level('Amigo', 41);
  s.app.level('Amigo', 42);
  s.app.login();
  s.go('g3_town');
  s.c.choose('Ana');
  s.app.level('Ana', 32);
  s.play(500);
  s.app.level('Amigo', 43);
  s.app.level('Ana', 33);
  s.app.login();
  assert.equal(s.who(), 'Ana');
  s.go('g3_town');
  s.app.level('Amigo', 44);
  s.app.level('Ana', 34);
  assert.equal(s.who(), 'Ana', 'a escolha à mão confirmada vale para as próximas sessões');
});

test('escolher quem está jogando leva junto o que já foi jogado', () => {
  const s = open();
  playAs(s, 'Bia', 'g1_12', 9);
  playAs(s, 'Ana', 'g1_4', 5);
  s.app.login();
  const ana = savedOf('Ana');
  s.go('g1_12');
  s.play(2400);
  s.c.choose('Bia');
  assert.deepEqual([s.who(), s.secs(), s.act()], ['Bia', 2700, 1]);
  assert.deepEqual([savedOf('Ana').guide.stepId, time(savedOf('Ana'))], [ana.guide.stepId, 300], 'a Ana fica como estava');
  s.c.choose('Ana');
  assert.deepEqual([s.secs(), time(savedOf('Bia'))], [2700, 300], 'mudou de ideia: volta tudo');
});

test('mudar o nome nas configurações encerra a sessão do anterior', () => {
  const s = open();
  playAs(s, 'Bia', 'g1_4', 5);
  playAs(s, 'Ana', 'g3_1', 30);
  s.go('g3_town', 'g3_2_1');
  s.play(3600);
  const at = s.step();
  s.app.setConfig((c) => (c.log.character = 'Bia'));
  s.app.level('Bia', 6, true);
  s.app.area('g3_2_1', true);
  assert.deepEqual([s.who(), s.secs()], ['Bia', 300]);
  assert.deepEqual([savedOf('Ana').guide.stepId, time(savedOf('Ana'))], [at, 3900]);
  s.app.login();
  s.go('g1_4');
  s.app.level('Bia', 7);
  assert.equal(s.act(), 1);
});

test('log lido de novo não desfaz a escolha feita à mão', () => {
  const s = open();
  playAs(s, 'Ana', 'g3_1', 30);
  playAs(s, 'Bia', 'g1_4', 5);
  const d = new Date(clock.now - 60_000);
  const p = (n) => String(n).padStart(2, '0');
  const old = `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  s.app.login();
  s.c.choose('Ana');
  s.go('g3_town');
  s.app.emit({ type: 'level', character: 'Bia', className: 'Monk', level: 6, time: old, initial: true });
  assert.equal(s.who(), 'Ana');
});

test('sessão de outro personagem, sem subir de nível, não entra na sua', () => {
  const s = open();
  playAs(s, 'Caio', 'g2_4_1', 20);
  playAs(s, 'Ana', 'g1_4', 5);
  s.app.login();
  const at = s.step();
  s.go('g2_4_1');
  s.play(900);
  s.app.login();
  assert.deepEqual([s.step(), s.secs()], [at, 300], 'um ato à frente');
  s.go('hideoutfelled', 'mapaugury', 'g_endgame_town');
  s.play(3600);
  s.app.login();
  assert.deepEqual([s.step(), s.secs()], [at, 300], 'mapas');
});

test('avanço automático desligado: a sessão sem subir de nível também conta', () => {
  const s = open({ config: defaultConfig({ guide: { autoAdvance: false } }) });
  s.app.login();
  s.go('g1_2');
  s.t.start();
  s.app.level('Ana', 5);
  s.e.goTo('a1-05');
  s.go('g2_1', 'g3_1');
  s.app.level('Ana', 30);
  s.app.login();
  s.go('g3_town', 'g3_2_1');
  s.play(1800);
  s.app.login();
  assert.deepEqual([s.step(), s.secs()], ['a1-05', 1800]);
});

test('cronômetro ligado na sessão continua depois de um amigo tomar o lugar', () => {
  const s = open();
  s.app.login();
  s.go('g3_1');
  s.app.level('Ana', 30);
  s.app.login();
  s.go('g3_1');
  s.t.start();
  s.play(600);
  s.app.level('Amigo', 40);
  s.app.level('Amigo', 41);
  s.play(60);
  s.app.level('Ana', 31);
  assert.deepEqual([s.who(), s.secs()], ['Ana', 660]);
});

test('novato do grupo não assume com você em mapas', () => {
  const s = open({ saved: { guide: { stepId: 'a6-05', finished: true }, timer: { run: null, currentAct: 6, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 90, 'hideoutfelled'] });
  s.app.login();
  s.go('hideoutfelled', 'mapaugury');
  s.app.level('Novato', 2);
  s.app.level('Novato', 3);
  assert.deepEqual([s.who(), s.e.finished()], ['Ana', true]);
});

test('o tempo de quem joga conta mesmo com o cronômetro do anterior parado', () => {
  const s = open();
  playAs(s, 'Ana', 'g3_1', 30);
  s.t.togglePause();
  s.app.login();
  s.go('g1_1');
  s.play(400);
  s.app.level('Bia', 2);
  assert.deepEqual([s.secs(), s.t.manualPause()], [400, false]);
  s.app.login();
  s.go('g3_town');
  s.play(100);
  s.app.level('Ana', 32);
  assert.deepEqual([s.secs(), s.t.manualPause()], [300, true], 'o que estava em pausa segue em pausa');
});

test('olhar outro personagem não para a sua campanha nem mexe na dele', () => {
  const s = open();
  playAs(s, 'Bia', 'g1_4', 9);
  playAs(s, 'Ana', 'g3_1', 30);
  s.c.choose('Bia');
  const bia = s.step();
  s.go('g3_town');
  s.play(600);
  assert.deepEqual([s.step(), s.secs()], [bia, 300], 'a tela da Bia fica parada');
  s.c.choose('Ana');
  assert.deepEqual([s.step(), s.secs()], ['a3-02', 900]);
  s.app.level('Amigo', 50);
  s.app.level('Amigo', 51);
  assert.equal(s.who(), 'Ana');
  s.c.choose('Bia');
  s.play(100);
  s.app.level('Ana', 32);
  assert.deepEqual([s.who(), s.secs()], ['Ana', 1000], 'uma subida basta para voltar');
  s.c.choose('Bia');
  s.play(50);
  s.app.login();
  assert.equal(time(savedOf('Ana')), 1050);
});

test('mudanças à mão em quem você só está olhando ficam guardadas', () => {
  const a = open();
  playAs(a, 'Bia', 'g1_4', 9);
  playAs(a, 'Ana', 'g3_1', 30);
  a.c.choose('Bia');
  clock.now += 5000;
  a.e.goTo('a1-20');
  a.t.reset();
  a.c.choose('Ana');
  a.c.choose('Bia');
  assert.deepEqual([a.step(), a.t.run()], ['a1-20', null]);
  const b = open({ saved: lastSaved(), seed: 'Bia' });
  assert.deepEqual([b.who(), b.step()], ['Bia', 'a1-20']);
});

test('app aberto no meio da sessão de outro personagem não muda a campanha guardada', () => {
  const a = open();
  playAs(a, 'Caio', 'g3_1', 30);
  playAs(a, 'Ana', 'g1_4', 5);
  a.app.login();
  const at = a.step();
  const s = open({ saved: lastSaved(), seed: 'Ana', history: [null, null, 'g3_1'] });
  s.go('g3_town');
  s.play(1200);
  s.app.login();
  assert.deepEqual([s.step(), s.secs()], [at, 300]);
  s.go('g1_4');
  s.app.level('Ana', 7);
  assert.deepEqual([s.act(), s.secs()], [1, 300]);
});

test('personagem novo para o app, que já subiu várias vezes, não some ao olhar outro', () => {
  const s = open({ saved: { guide: { stepId: 'a6-05', finished: true }, timer: { run: null, currentAct: 6, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 90, 'hideoutfelled'] });
  s.app.login();
  s.go('g3_1');
  s.t.start();
  for (let level = 30; level < 38; level++) s.app.level('Caio', level);
  s.play(600);
  s.c.choose('Ana');
  assert.deepEqual([s.e.finished(), s.t.run()], [true, null]);
  s.play(100);
  s.app.login();
  assert.deepEqual([s.names(), time(savedOf('Caio'))], [['Ana', 'Caio'], 700]);
});

test('amigo que assume enquanto você olha outro: o seu tempo volta uma vez só', () => {
  const s = open();
  playAs(s, 'Bia', 'g1_4', 9);
  playAs(s, 'Ana', 'g3_1', 30);
  s.c.choose('Bia');
  s.play(60);
  s.app.level('Amigo', 40);
  s.app.level('Amigo', 41);
  s.play(60);
  s.app.level('Ana', 32);
  assert.deepEqual([s.who(), s.secs()], ['Ana', 420]);
});

test('log lido de novo depois de você subir: um amigo continua sem assumir', () => {
  const s = open();
  playAs(s, 'Ana', 'g3_1', 30);
  s.app.level('Ana', 31, true);
  s.app.area('g3_1', true);
  s.app.level('Amigo', 40);
  s.app.level('Amigo', 41);
  assert.equal(s.who(), 'Ana');
});

test('fechar o app enquanto olha outro guarda o tempo de quem jogava', () => {
  const s = open();
  playAs(s, 'Bia', 'g1_4', 9);
  playAs(s, 'Ana', 'g3_1', 30);
  s.c.choose('Bia');
  s.play(900);
  s.go('g3_town');
  assert.equal(time(s.app.state.get().characters.Ana), 1200);
});

// Ana in maps, with the campaign finished.
function anaInMaps() {
  const s = open({ saved: { guide: { stepId: 'a6-05', finished: true }, timer: { run: null, currentAct: 6, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 93, 'hideoutfelled'] });
  s.app.login();
  s.go('mapsteppe');
  return s;
}

test('alguém que você carrega nos mapas aparece só naquela sessão', () => {
  const s = anaInMaps();
  for (let level = 70; level < 82; level++) s.app.level('Cliente', level);
  assert.equal(s.who(), 'Cliente');
  s.app.login();
  assert.deepEqual([s.who(), s.app.log.character(), s.app.log.level(), s.names(), s.e.finished()], ['Ana', 'Ana', 93, ['Ana'], true]);
});

test('fechar o app com o visitante na tela: ao abrir volta o seu', () => {
  const s = anaInMaps();
  for (let level = 70; level < 75; level++) s.app.level('Cliente', level);
  const again = open({ saved: lastSaved(), seed: 'Cliente' });
  assert.deepEqual([again.who(), again.app.log.character(), again.names()], ['Ana', 'Ana', ['Ana']]);
});

test('personagem de mapas que volta a subir em outra sessão é seu e fica', () => {
  const s = anaInMaps();
  for (let level = 70; level < 75; level++) s.app.level('Bia', level);
  s.app.login();
  s.go('mapsteppe');
  s.app.level('Bia', 75);
  s.app.login();
  assert.deepEqual([s.who(), s.names()], ['Bia', ['Ana', 'Bia']]);
});

test('muitos visitantes não tiram um personagem seu da lista', () => {
  const s = anaInMaps();
  playAs(s, 'Bia', 'g1_4', 9);
  s.app.login();
  for (let n = 0; n < 25; n++) {
    s.go('mapsteppe', 'mapblossom');
    s.app.level(`Cliente${n}`, 70);
    s.app.level(`Cliente${n}`, 71);
    s.app.login();
  }
  assert.deepEqual(s.names(), ['Ana', 'Bia']);
});

// Ana in Act 6, with a friend in maps level on screen.
function guestOverAna() {
  const s = open();
  playAs(s, 'Ana', 'g6_1', 62);
  s.app.login();
  s.go('g6_1');
  s.app.level('Amigo', 70);
  s.app.level('Amigo', 71);
  assert.equal(s.who(), 'Amigo');
  return s;
}

test('escolher o seu com o visitante na tela: o que você joga depois fica guardado', () => {
  const s = guestOverAna();
  s.c.choose('Ana');
  s.play(600);
  s.app.level('Ana', 64);
  const secs = s.secs();
  assert.equal(lastSaved().unsure, false);
  const again = open({ saved: lastSaved(), seed: 'Ana' });
  assert.deepEqual([again.who(), again.secs() >= 600, secs >= 600], ['Ana', true, true]);
  s.app.login();
  playAs(s, 'Bia', 'g1_4', 9);
  assert.deepEqual(s.names(), ['Ana', 'Bia']);
});

test('fechar o app sem voltar à seleção: o seu personagem de mapas é aprendido', () => {
  const s = anaInMaps();
  for (let level = 70; level < 74; level++) s.app.level('Bia', level);
  const again = open({ saved: lastSaved(), seed: 'Bia' });
  again.go('mapsteppe');
  again.app.level('Bia', 74);
  again.app.login();
  assert.deepEqual([again.who(), again.names()], ['Bia', ['Ana', 'Bia']]);
});

test('visitante que sobe depois de você se escolher continua visitante', () => {
  const s = anaInMaps();
  for (let level = 70; level < 75; level++) s.app.level('Cliente', level);
  clock.now += 1000;
  s.c.choose('Ana');
  s.app.level('Cliente', 75);
  s.app.level('Cliente', 76);
  s.app.login();
  assert.deepEqual([s.who(), s.names()], ['Ana', ['Ana']]);
});

test('nome escrito em Configurações nunca é visitante', () => {
  const config = defaultConfig();
  config.log.character = '';
  const s = open({ config, saved: { guide: { stepId: 'a6-05', finished: true }, timer: { run: null, currentAct: 6, manualPause: false }, history: [] }, seed: 'Ana', history: ['Ana', 93, 'hideoutfelled'] });
  config.log.character = 'Bia';
  s.app.login();
  s.go('mapsteppe');
  s.app.level('Bia', 90);
  s.app.login();
  assert.equal(s.who(), 'Bia');
});

test('em grupo, antes do seu primeiro nível: a morte de quem o app nunca viu não conta', () => {
  anaInMaps();
  const saved = structuredClone(lastSaved());
  const { Ana } = saved.characters;
  // Seen once, already in maps: it may be the player's second character, whose deaths must count.
  Object.assign(saved.characters, { Bia: { ...Ana, seen: Ana.seen - 1 }, Nova: { ...Ana, guest: true, seen: 1 } });
  const again = open({ saved, seed: 'Ana', history: [null, null, 'hideoutfelled'] });
  let deaths = 0;
  again.app.log.death$.subscribe(() => deaths++);
  const dies = (name) => {
    const before = deaths;
    again.app.log.handle({ type: 'death', character: name, initial: false });
    return deaths - before;
  };
  again.app.area('mapsteppe', false, 79);
  assert.equal(again.app.log.seeded, true, 'personagem ainda é o salvo');
  assert.deepEqual([dies('Desconhecido'), dies('Nova'), dies('Ana'), dies('Bia')], [0, 1, 1, 1]);
  again.app.area('g1_2', false, 2);
  assert.equal(dies('Desconhecido'), 1, 'na campanha pode ser um personagem novo');
});

test('último ato jogado com o app fechado: o primeiro nível num mapa conclui a campanha de quem está jogando', () => {
  const a = anaAndBia();
  a.app.login();
  a.go('g3_town');
  a.app.level('Ana', 32);
  const s = open({ saved: lastSaved(), seed: 'Ana', history: ['Ana', 65, 'g_endgame_town'] });
  s.go('mapaugury');
  s.app.level('Ana', 66);
  assert.deepEqual([s.who(), s.e.finished(), s.t.status()], ['Ana', true, 'finished']);
  assert.equal(s.t.history()[0].character, 'Ana');
  s.app.login();
  s.go('g1_town');
  s.app.level('Bia', 4);
  assert.deepEqual([s.who(), s.e.finished(), s.act(), s.t.status()], ['Bia', false, 1, 'running'], 'a da Bia segue');
});

test('provação com uma chave de nível alto e mapa de um amigo não concluem a campanha', () => {
  for (const [area, level] of [['sanctum_2', 66], ['g3_10', 66], ['mapaugury', 62]]) {
    const s = withAna();
    s.go('g4_town', 'g5_1');
    s.app.log.handle({ type: 'area', areaId: area, areaLevel: 75, seed: null, time: null, initial: false });
    s.app.level('Ana', level);
    assert.deepEqual([s.e.finished(), s.t.status()], [false, 'running'], area);
  }
});

test('campanha terminada com o app fechado, já nos mapas abaixo do nível 65: a cidade do endgame no log basta', () => {
  const a = withAna();
  a.go('g4_town', 'g5_1');
  a.app.login();
  const saved = lastSaved();
  for (const [town, finished] of [['g_endgame_town', true], ['hideoutfelled', false]]) {
    const s = open({ saved: structuredClone(saved), seed: 'Ana', history: ['Ana', 60, town] });
    s.go('mapaugury');
    s.app.level('Ana', 61);
    assert.deepEqual([s.e.finished(), s.t.status() === 'finished'], [finished, finished], town);
    s.app.login();
    assert.equal(s.app.log.endgameTown, false, 'cada sessão começa sem saber');
  }
});

test('campanha que terminou com o app fechado não vira a melhor campanha com só o começo dela', () => {
  const a = withAna();
  a.app.login();
  const s = open({ saved: lastSaved(), seed: 'Ana', history: ['Ana', 65, 'g_endgame_town'] });
  s.go('mapaugury');
  s.app.level('Ana', 66);
  assert.equal(s.t.history()[0]?.finished, true);
  const camp = Injector.create({ parent: s.app.injector, providers: [{ provide: RewardsService, useValue: {} }, { provide: CampaignState, useFactory: () => new CampaignState(), deps: [] }] }).get(CampaignState);
  assert.equal(camp.best(), null);
});

test('recorde do Desempenho: a campanha completa mais rápida, sem as começadas no meio nem as que terminaram com o app fechado', () => {
  const s = open();
  s.app.login();
  s.go('g1_1');
  s.t.start();
  s.play(700);
  const run = (id, ...acts) => ({ id, startedAt: '2026-12-20T10:00:00.000Z', character: 'Ana', acts, finished: true, lastAct: 6 });
  const slow = run('lenta', 900, 900, 900, 900, 900, 900);
  const fast = run('rápida', 600, 800, 700, 700, 700, 700);
  const history = [slow, fast, run('começada no Ato 2', 0, 100, 100, 100, 100, 100), run('sem o último ato', 100, 100, 100, 100, 100, 0), { ...run('não terminada', 1, 1, 1, 1, 1, 1), finished: false }];
  const camp = Injector.create({ parent: s.app.injector, providers: [{ provide: CampaignState, useFactory: () => new CampaignState(), deps: [] }] }).get(CampaignState);
  for (const list of [history, [...history].reverse()]) {
    s.t.history.set(list);
    assert.equal(camp.best().id, 'rápida');
  }
  const act = (n) => {
    const { diff, diffNeg, diffPos } = camp.perfActs()[n - 1];
    return [diff, diffNeg, diffPos];
  };
  assert.deepEqual(act(1), ['+01:40', false, true], 'ato mais lento que o recorde');
  s.go('g2_1');
  s.play(100);
  assert.deepEqual(act(2), ['—', false, false], 'ato ainda em andamento');
  s.go('g3_1');
  assert.deepEqual(act(2), ['−11:40', true, false], 'ato mais rápido que o recorde');
});

// The buttons of the Campaign screen, with the real guide and timer.
async function screen(s) {
  const web = '../renderer/src/web/';
  const [{ CampaignComponent }, { CampaignDetailComponent }, { LevelService }, { ZoneLayoutsIndexService }, { Router }] = await Promise.all([
    import(web + 'leveling/campaign.component.ts'),
    import(web + 'leveling/campaign-detail.component.ts'),
    import(web + 'leveling/level.service.ts'),
    import(web + 'leveling/zone-layouts-index.service.ts'),
    import('@angular/router'),
  ]);
  const nothing = () => undefined;
  const injector = Injector.create({
    parent: s.app.injector,
    providers: [
      { provide: CampaignState, useFactory: () => new CampaignState(), deps: [] },
      { provide: LevelService, useFactory: () => new LevelService(), deps: [] },
      { provide: ZoneLayoutsIndexService, useValue: { load: nothing } },
      { provide: Router, useValue: {} },
      { provide: ng.ɵChangeDetectionScheduler, useValue: { notify: nothing } },
      { provide: ng.ɵEffectScheduler, useValue: { add: nothing, schedule: nothing, flush: nothing, remove: nothing } },
    ],
  });
  const make = (C) => ng.runInInjectionContext(injector, () => new C());
  return { page: make(CampaignComponent), detail: make(CampaignDetailComponent), camp: injector.get(CampaignState) };
}
const played = withAna();
const buttons = await screen(played);

test('Recomeçar o guia: só depois de confirmar, volta à primeira etapa e zera o cronômetro', () => {
  const asked = [];
  const press = (answer) => {
    globalThis.confirm = (text) => (asked.push(text), answer);
    buttons.detail.resetGuide();
    return [played.step(), played.t.run()?.character ?? null];
  };
  const [step] = press(false);
  assert.deepEqual([step, played.secs()], ['a3-01', 300], 'cancelar não muda nada');
  assert.deepEqual(press(true), ['a1-01', null]);
  assert.deepEqual([asked, buttons.camp.viewAct()], [['campaign.resetConfirm', 'campaign.resetConfirm'], 1]);
});

test('clicar numa recompensa leva o guia para a etapa dela', () => {
  buttons.camp.view.set('rewards');
  buttons.page.goToStep('a2-18');
  assert.deepEqual([played.step(), buttons.camp.view(), buttons.camp.viewAct()], ['a2-18', 'progress', 2]);
});

test('trocar de personagem com o app aberto: as mortes dele contam antes do primeiro nível', () => {
  const s = anaAndBia();
  const deaths = () => s.t.run().deaths ?? 0;
  s.app.death('Bia');
  assert.equal(deaths(), 1);
  s.app.login();
  s.go('g3_town', 'g3_1');
  s.app.death('Amigo');
  s.app.death('Ana');
  s.app.death('Ana');
  s.app.level('Ana', 32);
  s.app.death('Ana');
  s.app.death('Bia');
  assert.deepEqual([s.who(), deaths()], ['Ana', 3], 'nem o amigo nem a Bia, que não está jogando');
  s.app.login();
  s.go('g1_1');
  s.app.death('Caio');
  s.app.level('Caio', 2);
  assert.deepEqual([s.who(), deaths()], ['Caio', 1], 'o personagem novo morre antes do nível 2');
});

test('morte do amigo que subiu de nível numa sessão antiga não conta, nem a do outro personagem quando você escolheu quem joga', () => {
  const s = open();
  s.app.login();
  s.go('mapsteppe');
  s.app.level('Ana', 90);
  s.app.level('Ana', 91);
  s.app.login();
  s.go('mapsteppe');
  s.app.level('Amigo', 80);
  s.app.level('Amigo', 81);
  s.app.login();
  s.go('mapsteppe');
  let deaths = 0;
  s.app.log.death$.subscribe(() => deaths++);
  s.app.death('Amigo');
  assert.deepEqual([s.who(), deaths], ['Ana', 0]);
  s.app.death('Ana');
  assert.equal(deaths, 1);
  const two = anaAndBia();
  two.app.login();
  two.go('g3_1');
  two.c.choose('Ana');
  two.app.log.death$.subscribe(() => deaths++);
  two.app.death('Bia');
  assert.deepEqual([two.who(), deaths], ['Ana', 1]);
});

test('amigo que joga sempre com você: as mortes dele nunca contam, mesmo que ele suba de nível em várias sessões', () => {
  const dies = (s, ...names) => {
    let deaths = 0;
    const sub = s.app.log.death$.subscribe(() => deaths++);
    names.forEach((n) => s.app.death(n));
    sub.unsubscribe();
    return deaths;
  };
  const session = (s, area, ...levels) => {
    s.app.login();
    s.go(area);
    for (const [name, level] of levels) s.app.level(name, level);
  };
  const maps = open();
  session(maps, 'mapsteppe', ['Ana', 90], ['Ana', 91]);
  session(maps, 'mapsteppe', ['Zeca', 80], ['Zeca', 81]);
  session(maps, 'mapsteppe', ['Zeca', 82]);
  session(maps, 'mapsteppe', ['Ana', 92]);
  session(maps, 'mapsteppe');
  assert.deepEqual([maps.who(), dies(maps, 'Zeca', 'Zeca', 'Ana')], ['Ana', 1], 'nos mapas');
  // In the campaign the app cannot tell a friend from a new character of the player, until both level in the same session.
  const duo = open();
  session(duo, 'g3_1', ['Ana', 30], ['Ana', 31]);
  session(duo, 'g3_1', ['Zeca', 31], ['Zeca', 32]);
  session(duo, 'g3_1', ['Ana', 32], ['Ana', 33], ['Zeca', 33]);
  session(duo, 'g3_1');
  assert.deepEqual([duo.who(), dies(duo, 'Zeca', 'Ana')], ['Ana', 1], 'na campanha');
});

test('olhando a campanha de outro personagem: a morte vai para quem está jogando', () => {
  const s = anaAndBia();
  let deaths = 0;
  s.app.log.death$.subscribe(() => deaths++);
  s.c.choose('Ana');
  s.app.death('Bia');
  s.app.death('Amigo');
  assert.deepEqual([s.who(), deaths, s.t.run().deaths ?? 0], ['Ana', 1, 0], 'não entra na campanha da Ana, e a do amigo não conta');
  s.c.choose('Bia');
  assert.deepEqual([s.who(), s.t.run().deaths], ['Bia', 1]);
  s.c.choose('Ana');
  s.app.death('Bia');
  s.app.level('Bia', 4);
  assert.deepEqual([s.who(), s.t.run().deaths], ['Bia', 2], 'também quando ela volta sozinha, ao subir de nível');
});

test('amigo que tomou a tela num mapa: escolhido o seu personagem, as mortes do amigo não contam', () => {
  const s = anaInMaps();
  s.app.login();
  s.go('mapsteppe');
  for (const level of [80, 81, 82, 83]) s.app.level('Amigo', level);
  assert.equal(s.who(), 'Amigo');
  let deaths = 0;
  s.app.log.death$.subscribe(() => deaths++);
  s.c.choose('Ana');
  s.app.death('Amigo');
  assert.deepEqual([s.who(), deaths], ['Ana', 0]);
  s.app.death('Ana');
  assert.equal(deaths, 1);
});

test('cartão do Discord: nome, nível e classe só saem com o Personagem monitorado', () => {
  const s = open();
  s.app.login();
  s.go('g3_1');
  for (const level of [30, 31, 32, 33]) s.app.level('Zeca', level);
  assert.equal(s.app.log.sure(), false, 'pode ser um amigo');
  const tracked = open({ config: { ...defaultConfig(), log: { file: null, character: ' ana ' } } });
  assert.equal(tracked.app.log.sure(), false, 'monitorado que ainda não apareceu');
  tracked.app.level('Ana', 40);
  tracked.app.login();
  assert.equal(tracked.app.log.sure(), true, 'vale também depois da seleção de personagem');
});

console.log(errors ? `${errors} de ${checked} falharam` : `campanha por personagem: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
