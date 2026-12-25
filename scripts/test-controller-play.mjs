// Usage: npm run test:controller-play
// Playing only with a controller: Windows sees no keyboard or mouse, so the player's own log lines keep the clocks running.
import { createRequire } from 'node:module';
import { collector } from './fixtures/test-harness.mjs';

const { same, done } = collector('jogar só com controle');
const require = createRequire(import.meta.url);
const { createPlayClock, GRACE_SEC } = require('../main/src/shortcuts/controller-play.cjs');
const { parseLine } = require('../main/src/host-files/log-watcher.cjs');

const MIN = 60;
const HOUR = 3600;

// ---------- the clock ----------
{
  const c = createPlayClock();
  same([c.idle(0, 0), c.idle(9, 9), c.idle(HOUR, HOUR)], [0, 9, HOUR], 'sem nada no log: vale o tempo parado do Windows');
}
{
  const c = createPlayClock();
  c.action(HOUR, 1000);
  same([c.idle(HOUR, 1000), c.idle(HOUR + MIN, 1000 + MIN), c.idle(HOUR + GRACE_SEC - 1, 1000 + GRACE_SEC - 1)], [0, 0, 0], 'controle: depois de trocar de área conta como jogando');
  same(c.idle(HOUR + GRACE_SEC, 1000 + GRACE_SEC), GRACE_SEC, 'controle: passou o prazo sem nada novo, está parado desde a última ação');
  same(c.idle(3 * HOUR, 1000 + 30 * MIN), 30 * MIN, 'controle: a sessão fecha 30 minutos depois da última ação, não na hora');
  c.action(3 * HOUR, 1000 + 40 * MIN);
  same(c.idle(3 * HOUR, 1000 + 40 * MIN), 0, 'controle: voltou a jogar, volta a contar');
}
{
  const c = createPlayClock();
  c.action(3, 100);
  same([c.idle(8, 105), c.idle(12, 109)], [8, 12], 'teclado e mouse: trocar de área não muda nada, para em 10 segundos como antes');
  c.action(20, 200);
  same(c.idle(25, 205), 25, 'teclado e mouse: carregamento demorado não vira controle');
}
{
  const c = createPlayClock();
  c.action(HOUR, 0);
  same([c.idle(1, 60), c.idle(50, 110)], [0, 0], 'controle: um toque no teclado (atalho do app) não para o relógio');
  same(c.idle(2, GRACE_SEC + 5), 2, 'passou o prazo e a pessoa usou o teclado: vale o Windows');
}
{
  const c = createPlayClock();
  c.action(HOUR, 0);
  c.away();
  same([c.idle(HOUR, 20 * MIN), c.idle(HOUR + 5 * MIN, 25 * MIN)], [20 * MIN, 25 * MIN], 'AFK do jogo: para na hora, contando da última ação');
  same(c.idle(HOUR, 2), 10, 'AFK logo depois de uma ação: também para');
  c.action(HOUR, 30 * MIN);
  same(c.idle(HOUR, 30 * MIN), 0, 'depois do AFK, a próxima ação volta a contar');
}

{
  const c = createPlayClock();
  c.action(HOUR, 0);
  c.away();
  c.action(4, 60);
  same([c.idle(5, 61), c.idle(60, 116)], [0, 0], 'voltou da seleção de personagem com o mouse e seguiu no controle: continua contando');
  const keys = createPlayClock();
  keys.away();
  keys.action(4, 60);
  same(keys.idle(15, 71), 15, 'só teclado: voltar do AFK não muda nada');
}

// ---------- the log lines ----------
{
  const line = (text) => `2026/12/25 14:00:00 1000 abc [INFO Client 2772] ${text}`;
  const type = (text) => parseLine(line(text))?.type ?? null;
  same([type('Successfully allocated passive skill id: Atlas12'), type('Successfully unallocated passive skill id: str45')], ['passive', 'passive'], 'log: passiva colocada ou tirada');
  same([type(': AFK mode is now ON. Autoreply "brb"'), type(': Modo LDT ativado. Resposta automática: "já volto"')], ['away', 'away'], 'log: AFK ligado, em inglês e em português');
  same([type(': AFK mode is now OFF.'), type(': DND mode is now ON. Autoreply "x"')], ['back', null], 'log: AFK desligado é a volta do jogador; não perturbe não diz nada');
  same(
    ['#Fulano: ] : AFK mode is now ON', '#Fulano: Successfully allocated passive skill id: 1', '$Fulano: AFK mode is now ON', 'Fulano: AFK mode is now ON', ': Fulano has joined the area.'].map(type),
    [null, null, null, null, null],
    'log: chat e movimento de outras pessoas não contam',
  );
  const whisper = parseLine(line('@From Fulano: AFK mode is now ON'));
  same(whisper?.type ?? null, 'whisper', 'log: sussurro continua sendo sussurro');
}

done();
