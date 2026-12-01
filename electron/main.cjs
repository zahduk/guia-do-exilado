'use strict';
/**
 * Guia do Exilado — processo principal do Electron.
 *
 * Postura anti-cheat (ver docs/SEGURANCA.md e docs/POLITICAS_GGG.md):
 *  - Só lê o Client.txt que o jogo grava em disco.
 *  - Consulta qual janela está em primeiro plano (classe/título). Como ÚLTIMO recurso para reconhecer o jogo, consulta o nome
 *    do executável da janela com PROCESS_QUERY_LIMITED_INFORMATION apenas (sem leitura nem escrita de memória; ver win32.cjs).
 *  - Nunca lê memória, nunca injeta código, nunca captura a tela.
 *  - A área de transferência só é lida por causa de uma ação do jogador no jogo (copiar um item), com o PoE2 em foco.
 *  - Teclas enviadas ao jogo, sempre por UMA ação do jogador e só com o PoE2 em foco (lista completa em docs/SEGURANCA.md):
 *    omnikey e checagem de preço (um Ctrl+Alt+C), chat macros/hideout (uma mensagem), menu rápido de regex (Ctrl+F e Ctrl+V
 *    para colar a busca no campo, opcional) e o ESC repassado (um toque curto = um ESC).
 */
const { app, BrowserWindow, ipcMain, clipboard, powerMonitor, shell, dialog, screen, globalShortcut, Tray, Menu, nativeImage, protocol, net } = require('electron');
const { pathToFileURL } = require('url');
const path = require('node:path');
const fs = require('node:fs');
const { LogWatcher } = require('./log-watcher.cjs');
const { setLang, tr } = require('./lang.cjs');
const { splashHtml } = require('./splash.cjs');
const { findClientLogs } = require('./poe-paths.cjs');
const { setExtraTitle, foregroundHandle, restoreForeground, copyItemForPrice, modifiersOf, foregroundInfo, gameWindowExists, sendAdvancedCopy, clipboardSequence, sendChatPaste, isKeyDown, sendKeyTap, sendCtrlTap } = require('./win32.cjs');
const { JsonStore } = require('./store.cjs');
const { Updater } = require('./updater.cjs');
const { ChannelWatcher } = require('./channel.cjs');
const { ObsServer } = require('./obs-server.cjs');
const { TradeClient } = require('./trade.cjs');
// Aba Build (motor do Path of Building, builds importadas, comparação com o personagem). Gerado de electron-src/
// por `npm run preparar-build`; sem ele, o app abre normalmente e a aba avisa que o motor não está pronto.
let buildModule = null;
try {
  buildModule = require('./build.cjs');
} catch (err) {
  console.warn('[build] electron/build.cjs não encontrado:', err.message);
}
let buildApi = null;

const DEV_URL = process.env.ELECTRON_DEV_URL || '';
/**
 * Overlays (HUD, item info, macros) escalam com a altura da tela, como o Exile-UI:
 * 1080p = 100%, 1440p ≈ 133%, 4K ≈ 200%; o jogador ainda ajusta em Configurações → HUD.
 */
const BASE_SCALE = 0.8;
function overlayZoom() {
  const { bounds } = screen.getPrimaryDisplay();
  const user = Number(config?.hud?.scale) || 1;
  // O tamanho 100% é o que antes era 80%: BASE_SCALE faz o padrão ficar menor (pedido do autor).
  return Math.max(0.4, Math.min(3, (bounds.height / 1080) * BASE_SCALE * user));
}
const BASE_HUD = { width: 440, height: 300 };
function hudSize() {
  const z = overlayZoom();
  return { width: Math.round(BASE_HUD.width * z), height: Math.round(BASE_HUD.height * z) };
}
/** Popup de item/waystone: 30% menor que os outros overlays (pedido dos jogadores). */
const ITEM_SCALE = 0.7;
function itemZoom() {
  return overlayZoom() * ITEM_SCALE;
}
function itemWidth() {
  return Math.round(600 * itemZoom());
}
/** Menu rápido de regex: um pouco menor que os outros overlays (dimensões compactas). */
function regexZoom() {
  return overlayZoom() * 0.95;
}
/** Menus rápidos (regex e macros) têm o mesmo tamanho e o mesmo visual. */
function regexWidth() {
  return Math.round(400 * regexZoom());
}
function macroWidth() {
  return regexWidth();
}
/** Janela de preço: um pouco menor que os outros overlays (tem bastante conteúdo). */
function priceZoom() {
  return overlayZoom();
}
function priceWidth() {
  return Math.round(575 * priceZoom());
}
/** Tamanho do texto da janela principal (Configurações → Idioma e texto). */
function appZoom() {
  return Math.max(0.8, Math.min(1.6, Number(config?.ui?.appScale) || 1.1));
}
function applyZoom(win) {
  if (win && !win.isDestroyed()) win.webContents.setZoomFactor(win === itemWin ? itemZoom() : win === priceWin || win === priceTipWin ? priceZoom() : win === regexWin || win === macroWin ? regexZoom() : overlayZoom());
}

// Desenvolvimento/testes: pasta de dados separada (não mexe nas configurações reais).
if (process.env.GDE_USER_DATA) app.setPath('userData', process.env.GDE_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let mainWin = null;
let hudWin = null;
let itemWin = null;
let macroWin = null;
let regexWin = null;
let priceWin = null;
/** Prévia do item de um anúncio (aparece ao lado da janela de preço, sem receber o mouse). */
let priceTipWin = null;
const priceTip = { rowTop: 0, height: 200, hideTimer: null, shown: false };
let trade = null;
let updater = null;
// Janela principal por cima do jogo (segurando ESC ou "Ver rota"); volta a minimizar ao clicar no jogo.
let overGame = false;
let escTimer = null;
let updateTimer = null;
let channel = null;
let obs = null;
const macroState = { visible: false, shownAt: 0, height: 300 };
const regexState = { visible: false, shownAt: 0, height: 400 };
// Enquanto um chat macro usa a área de transferência, o item info ignora as mudanças.
let suppressClipUntil = 0;
const MACRO_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
let configStore;
let stateStore;
let config = {};
let watcher;
let autoDetectTimer = null;
let envTimer = null;
let focusTimer = null;
let lastEnvKey = '';
// Estado do jogo visto pelo log: na tela de login/seleção de personagem ou dentro de uma área.
const game = { atLogin: false, hasArea: false, campaign: false };
let dragTimer = null;
// Item info
let clipTimer = null;
let lastClip = '';
let lastSeq = null;
let forceShowUntil = 0;
// Atalhos só ficam registrados com o PoE2 em primeiro plano (o CapsLock volta ao normal fora do jogo).
let hotkeysActive = false;

/* Log de diagnóstico (userData/debug.log), para investigar problemas relatados. */
let debugFile = null;
function dlog(...args) {
  try {
    if (!debugFile) debugFile = path.join(app.getPath('userData'), 'debug.log');
    if (fs.existsSync(debugFile) && fs.statSync(debugFile).size > 512 * 1024) fs.renameSync(debugFile, debugFile + '.old');
    fs.appendFileSync(debugFile, new Date().toISOString() + ' ' + args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') + '\n');
  } catch {
    /* ignora */
  }
}
/** Atalhos que o Windows recusou (outro programa já usa a combinação): mostrados em Configurações. */
let hotkeyConflicts = new Set();
function tryRegister(accel, fn) {
  try {
    // register() devolve false (sem erro) quando outro programa já usa a combinação.
    if (globalShortcut.register(accel, fn)) return true;
    dlog('atalho NÃO registrado (outro programa usa a tecla?)', { key: accel });
  } catch (err) {
    dlog('atalho falhou', { key: accel, err: err.message });
  }
  hotkeyConflicts.add(accel);
  return false;
}
const priceState = { visible: false, locked: false, engaged: false, holdMods: [], anchor: { x: 0, y: 0 }, shownAt: 0, height: 400, pending: null, lastKey: 0, prevFg: null, gameHwnd: null, guardUntil: 0 };
let priceWatch = null;
let pricePoll = null;
const itemState = { visible: false, anchor: { x: 0, y: 0 }, shownAt: 0, height: 300 };
let lastFg = { available: false, poeFocused: false };

/** Áreas da campanha (Atos 1–4 e Interlúdios). Atlas, hideout e cidades do endgame ficam de fora. */
function isCampaignArea(id) {
  return /^(g[1-4]|p[1-3])_/.test(id || '');
}

function exportsDir() {
  return path.join(app.getPath('documents'), 'Guia do Exilado');
}

/*
 * Overlays (HUD, item info, macros) carregam por outra origem (gde://overlay) porque o zoom do
 * Chromium vale por origem: com tudo em file://, o zoom dos overlays aumentava a janela principal.
 */
/*
 * Aceleração por hardware desligável (Configurações → Comportamento): com o jogo usando a placa de vídeo no limite,
 * uma janela grande do app disputando a mesma GPU travava (o app e o jogo). Precisa ser decidido antes do app abrir.
 */
try {
  const cfgFile = path.join(app.getPath('userData'), 'config.json');
  if (fs.existsSync(cfgFile) && JSON.parse(fs.readFileSync(cfgFile, 'utf8'))?.window?.disableGpu === true) app.disableHardwareAcceleration();
} catch {
  /* sem config ainda: segue com a placa de vídeo */
}
/* Serviço de rede dentro do processo principal: um processo a menos (~55 MB). O app só faz poucas consultas leves (preço, versão, live). */
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
protocol.registerSchemesAsPrivileged([
  { scheme: 'gde', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ...(buildModule ? [buildModule.ESQUEMA_PRIVILEGIADO] : []),
]);
const RENDERER_DIR = path.join(__dirname, '..', 'dist', 'guia-do-exilado', 'browser');

function registerOverlayProtocol() {
  protocol.handle('gde', (req) => {
    let rel;
    try {
      rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    } catch {
      return new Response('', { status: 400 });
    }
    const file = path.normalize(path.join(RENDERER_DIR, rel));
    // Com o separador no fim: uma pasta irmã de nome parecido ("browser-x") não passa no teste.
    if (file !== RENDERER_DIR && !file.startsWith(RENDERER_DIR + path.sep)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function overlayUrl(hash, host = 'overlay') {
  if (DEV_URL) return `${DEV_URL.replace('localhost', host === 'item' ? '[::1]' : '127.0.0.1')}/#/${hash}`;
  return `gde://${host}/index.html#/${hash}`;
}

function rendererUrl(hash) {
  if (DEV_URL) return `${DEV_URL}/#/${hash}`;
  const file = path.join(__dirname, '..', 'dist', 'guia-do-exilado', 'browser', 'index.html');
  return `file://${file.replace(/\\/g, '/')}#/${hash}`;
}

/** O que as janelas de overlay recebem também vai para o OBS (cada overlay é redesenhado lá, ao vivo, com os mesmos dados). */
const OBS_CHANNELS = new Set(['hud:state', 'widgets:state', 'macros:show', 'regex:show', 'regex:key', 'item:show']);
function send(win, channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  if (OBS_CHANNELS.has(channel) && obs?.running && win && win !== mainWin && win !== priceWin) obs.publish(channel, payload);
}

/**
 * Overlays raros (menus de macro e de regex, prévia do preço, widgets) só são criados quando precisam aparecer:
 * cada janela é um processo do Chromium (~80 MB). Espera a página montar (o componente já registrou os ouvintes)
 * antes de mandar o primeiro evento. Devolve false se a janela sumiu ou a página não ficou pronta em 6 s.
 */
function whenOverlayReady(win, selector) {
  return new Promise((resolve) => {
    if (win && win.__ready) return resolve(true);
    const t0 = Date.now();
    const check = () => {
      if (!win || win.isDestroyed() || Date.now() - t0 > 6000) return resolve(false);
      if (win.webContents.isLoading()) return void setTimeout(check, 40);
      win.webContents
        .executeJavaScript(`!!document.querySelector(${JSON.stringify(selector)})`)
        .then((ok) => (ok ? ((win.__ready = true), resolve(true)) : void setTimeout(check, 40)), () => setTimeout(check, 60));
    };
    check();
  });
}

/* ------------------------------------------------------------------ */
/* Log                                                                 */
/* ------------------------------------------------------------------ */

function resolveLogFile() {
  const manual = config?.log?.file;
  if (manual && fs.existsSync(manual)) return manual;
  const found = findClientLogs();
  return found.length ? found[0].file : null;
}

function startWatcher() {
  watcher.setCharacter(config?.log?.character || '');
  const file = resolveLogFile();
  watcher.start(file);
  buildApi?.clientTxtMudou();
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  if (!config?.log?.file) {
    // Modo automático: se o jogo criar um log mais recente (ex.: LatestClient.txt), troca.
    autoDetectTimer = setInterval(() => {
      const found = findClientLogs();
      if (found.length && found[0].file !== watcher.file) {
        watcher.start(found[0].file);
        buildApi?.clientTxtMudou();
      }
    }, 15000);
  }
}

/* ------------------------------------------------------------------ */
/* Ambiente: foco do jogo e inatividade (AFK)                          */
/* ------------------------------------------------------------------ */

/** Liga/desliga os atalhos globais conforme o jogo (ou a janela de preço) está em primeiro plano. */
function syncHotkeys(fg = stableForeground()) {
  const priceFocused = !!priceWin && !priceWin.isDestroyed() && priceWin.isFocused();
  const want = !fg.available || fg.poeFocused || priceFocused;
  if (want !== hotkeysActive) {
    // Só a classe da janela (nunca o título, que pode ter dados pessoais): serve para achar quem tira o foco do jogo.
    dlog('foco', { jogo: want, via: fg.via || '', classe: fg.className || '(nenhuma)', nossa: BrowserWindow.getFocusedWindow() !== null });
    // Reconhecido por uma estratégia tolerante: registra o título (do jogo, sem dado pessoal) para ajustar a detecção.
    if (fg.via && fg.via !== 'classe+título') dlog('jogo reconhecido por estratégia alternativa', { via: fg.via, titulo: fg.title, classe: fg.className });
    hotkeysActive = want;
    registerHotkeys();
  }
  trackGameForOverlays(fg.available && fg.poeFocused);
}

/**
 * Overlays de uso no jogo (item, preço, macros, regex): ficam prontos (sem atraso ao apertar o atalho) só enquanto se joga.
 * Criam quando o jogo ganha o foco e são fechados depois de 3 min sem o jogo (liberam ~320 MB para quem não está jogando).
 */
let overlayCoolTimer = null;
let overlaysWarm = false;
function trackGameForOverlays(inGame) {
  if (inGame) {
    if (overlayCoolTimer) clearTimeout(overlayCoolTimer);
    overlayCoolTimer = null;
    if (overlaysWarm) return;
    overlaysWarm = true;
    const hk = config?.hotkeys || {};
    if (hk.macroMenu && macroItems().length && !macroWin) createMacroWindow();
    if (hk.regexMenu && !regexWin) createRegexWindow();
    if (config?.itemInfo?.enabled !== false && !itemWin) createItemWindow();
    if (config?.price?.enabled !== false && !priceWin) createPriceWindow();
  } else if (overlaysWarm && !overlayCoolTimer) {
    overlayCoolTimer = setTimeout(() => {
      overlayCoolTimer = null;
      overlaysWarm = false;
      if (macroWin && !macroState.visible) macroWin.destroy();
      if (regexWin && !regexState.visible) regexWin.destroy();
      if (itemWin && !itemState.visible) itemWin.destroy();
      if (priceWin && !priceState.visible && !priceState.pending) {
        priceWin.destroy();
        if (priceTipWin) priceTipWin.destroy();
      }
    }, 3 * 60 * 1000);
  }
}

/* Última janela do PoE2 que estava em primeiro plano: o foco volta para ela quando o Guia some. */
let lastEnvSent = '';
let lastPoeHwnd = null;
let lastPoeAt = 0;
let returnHwnd = null;

/** Chamado quando o Guia aparece: guarda o jogo (se estava em foco há pouco) para devolver o foco ao esconder. */
function rememberGame() {
  returnHwnd = lastPoeHwnd && Date.now() - lastPoeAt < 3000 ? lastPoeHwnd : returnHwnd;
}

/** Devolve o foco ao jogo ao esconder/minimizar o Guia (sem isso o jogo ficava "sem foco" até um clique). */
function giveBackToGame() {
  const h = returnHwnd;
  returnHwnd = null;
  if (!h) return;
  setTimeout(() => {
    const fg = foregroundInfo();
    if (fg.available && !fg.poeFocused && (BrowserWindow.getFocusedWindow() === null)) restoreForeground(h);
  }, 80);
}

/**
 * Foco do jogo com tolerância: entre uma janela e outra o Windows devolve "nenhuma" (ou uma janela de passagem,
 * como o overlay da Steam) por um instante. Isso derrubava os atalhos, escondia o HUD e pausava o cronômetro
 * ("jogo perde o foco a todo momento"). Só conta como perda se durar mais de 700 ms.
 */
let fgLostSince = 0;
function stableForeground() {
  const fg = foregroundInfo();
  if (!fg.available || fg.poeFocused) {
    fgLostSince = 0;
    return fg;
  }
  if (!lastFg?.poeFocused) return fg;
  if (!fgLostSince) fgLostSince = Date.now();
  return Date.now() - fgLostSince < 700 ? { ...fg, poeFocused: true } : fg;
}

let gameElevated = false;
// "Jogo não encontrado": nem em foco, nem com janela aberta (classe do PoE) há mais de 8 s. Consulta a cada 3 s.
let gameMissing = false;
let gameSeenAt = Date.now();
let gameCheckAt = 0;
function updateGameMissing(fg) {
  const now = Date.now();
  if (!fg.available) {
    gameMissing = false;
    return;
  }
  if (fg.poeFocused) gameSeenAt = now;
  else if (now - gameCheckAt >= 3000) {
    gameCheckAt = now;
    if (gameWindowExists() !== false) gameSeenAt = now; // achou a janela (ou não deu para consultar): sem aviso
  }
  const missing = now - gameSeenAt > 8000 && !process.env.GDE_SNAPSHOT_DIR;
  if (missing !== gameMissing) {
    gameMissing = missing;
    dlog('jogo não encontrado', { ausente: missing });
  }
}
function pollEnv() {
  setExtraTitle(config?.window?.gameTitle);
  const fg = stableForeground();
  lastFg = fg;
  if (fg.poeFocused && fg.available) {
    lastPoeHwnd = foregroundHandle();
    lastPoeAt = Date.now();
  }
  if (macroState.visible && !process.env.GDE_SNAPSHOT_DIR && (!fg.poeFocused || Date.now() - macroState.shownAt > 15000)) closeMacroMenu();
  if (regexState.visible && !process.env.GDE_SNAPSHOT_DIR && (!fg.poeFocused || Date.now() - regexState.shownAt > 30000)) closeRegexMenu();
  // Jogo como administrador e o Guia não: o Windows não entrega as teclas globais (só vale quando a janela é mesmo o jogo).
  if (!fg.poeFocused && gameElevated && Date.now() - lastPoeAt > 10000 && !process.env.GDE_FAKE_ELEVATED) {
    gameElevated = false; // o jogo foi fechado: o aviso (!) some
    dlog('jogo como administrador', { elevado: false });
  }
  if (fg.poeFocused && fg.via && fg.gameElevated !== gameElevated) {
    gameElevated = !!fg.gameElevated;
    dlog('jogo como administrador', { elevado: gameElevated });
  }
  if (process.env.GDE_FAKE_ELEVATED) gameElevated = true; // só para ver o aviso (!) na tela sem o jogo
  updateGameMissing(fg);
  syncHotkeys(fg);
  evalWidgets(fg);
  // O jogo pode se repor por cima (também "topmost") ao receber o foco: sobe os overlays de novo, sem roubar o foco.
  if (fg.poeFocused) {
    try {
      if (hudWin && !hudWin.isDestroyed() && hudWin.isVisible()) hudWin.moveTop();
      for (const k of WIDGET_KINDS) if (widgetShown[k] && widgetWins[k] && !widgetWins[k].isDestroyed()) widgetWins[k].moveTop();
    } catch {
      /* ignora */
    }
  }
  const ours = BrowserWindow.getFocusedWindow() !== null;
  const idleSec = powerMonitor.getSystemIdleTime();
  const env = { focusDetection: fg.available, poeFocused: fg.poeFocused, appFocused: ours, idleSec, hotkeyConflicts: [...hotkeyConflicts], gameElevated, gameMissing };
  // Só avisa a janela principal quando algo mudou (o AFK só importa por segundo inteiro).
  const envKey = `${env.focusDetection}|${env.poeFocused}|${env.appFocused}|${Math.floor(idleSec)}|${env.hotkeyConflicts.join(',')}|${gameElevated}|${gameMissing}`;
  if (envKey !== lastEnvSent) {
    lastEnvSent = envKey;
    send(mainWin, 'env:update', env);
  }

  // HUD só aparece dentro do jogo: PoE2 em primeiro plano e personagem numa área
  // (some na tela de login/seleção de personagem e quando outra janela, inclusive o app, está na frente).
  if (hudWin && !hudWin.isDestroyed()) {
    const wanted = config?.hud?.enabled !== false;
    const onlyWithGame = config?.hud?.onlyWithGame !== false;
    // Personagem no atlas/endgame (campanha concluída): o act tracker não aparece.
    const hideOutside = config?.hud?.hideOutsideCampaign !== false;
    const inGame = game.hasArea && !game.atLogin && (!hideOutside || game.campaign);
    const focusOk = !onlyWithGame || !fg.available || fg.poeFocused || dragTimer !== null || (overGame && !!mainWin && mainWin.isVisible());
    const visible = wanted && inGame && focusOk;
    const key = String(visible);
    if (key !== lastEnvKey) {
      lastEnvKey = key;
      if (visible) hudWin.showInactive();
      else hudWin.hide();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Janelas                                                             */
/* ------------------------------------------------------------------ */

/** Mostra a janela principal por cima do jogo (tela cheia sem bordas), como o menu do Exile-UI. */
function showMainOverGame() {
  if (!mainWin) return;
  rememberGame();
  overGame = true;
  overGameAt = Date.now();
  mainWin.setAlwaysOnTop(true, 'screen-saver');
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
  mainWin.moveTop();
}

/** Mostra a janela principal normalmente (bandeja, segunda instância, "Ver rota"). */
function showMain() {
  if (!mainWin) return;
  rememberGame();
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}

/** Esconde a janela principal (o app continua rodando, com ícone na bandeja). */
function hideMain() {
  if (!mainWin || mainWin.isDestroyed()) return;
  overGame = false;
  mainWin.setAlwaysOnTop(false);
  mainWin.hide();
  giveBackToGame();
}

/**
 * ESC com o PoE2 em foco, como o Exile-UI (Hotkeys_ESC):
 * - Segurou por 250 ms: abre o Guia por cima do jogo; o jogo não recebe o ESC (não pausa).
 * - Toque rápido: primeiro fecha o que for nosso (menu de macros, item info); se não houver nada,
 *   devolve UM ESC ao jogo.
 */
let escWatch = null;
let escHeld = false;
let overGameAt = 0;
function onEscHotkey() {
  if (escWatch) return; // repetição automática da tecla enquanto está pressionada
  const started = Date.now();
  const holdMs = config?.window?.escHoldMs || 250;
  let opened = false;
  escHeld = true;
  escWatch = setInterval(() => {
    const down = isKeyDown(0x1b);
    if (down && !opened && Date.now() - started >= holdMs) {
      opened = true;
      hideItem();
      hidePrice();
      if (macroState.visible) closeMacroMenu();
      if (regexState.visible) closeRegexMenu();
      showMainOverGame();
    }
    if (!down || Date.now() - started > 10000) {
      clearInterval(escWatch);
      escWatch = null;
      escHeld = false;
      if (opened) return;
      if (macroState.visible) closeMacroMenu();
      else if (regexState.visible) closeRegexMenu();
      else if (itemState.visible) hideItem();
      else if (priceState.visible) hidePrice();
      else passEscToGame();
    }
  }, 20);
}

/** Devolve o ESC ao jogo: solta o atalho, manda a tecla e registra de novo. */
function passEscToGame() {
  try {
    globalShortcut.unregister('Escape');
  } catch {
    /* ignora */
  }
  sendKeyTap(0x1b);
  setTimeout(() => {
    if (hotkeysActive && config?.window?.escMenu !== false) {
      try {
        globalShortcut.register('Escape', onEscHotkey);
      } catch {
        /* ignora */
      }
    }
  }, 60);
}

/* Ícone na bandeja (ao lado do relógio): abrir, esconder e sair. */
let tray = null;
let quitting = false;
/** Idioma da interface no processo principal (bandeja e mensagens): config.ui.lang, ou o idioma do Windows na 1ª abertura. */
function applyLang() {
  const l = config?.ui?.lang || (String(app.getLocale()).toLowerCase().startsWith('pt') ? 'pt-BR' : 'en');
  setLang(l);
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: tr('Abrir o Guia', 'Open the Guide'), click: () => showMain() },
      { type: 'separator' },
      {
        label: tr('Sair', 'Quit'),
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function createTray() {
  const file = path.join(__dirname, '..', 'dist', 'guia-do-exilado', 'browser', 'favicon.png');
  let img = nativeImage.createFromPath(file);
  if (!img.isEmpty()) img = img.resize({ width: 16, height: 16, quality: 'best' });
  tray = new Tray(img);
  tray.setToolTip('Guia do Exilado');
  applyLang();
  tray.on('click', () => {
    if (mainWin?.isVisible() && !mainWin.isMinimized()) hideMain();
    else showMain();
  });
}

function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 1200,
    minHeight: 680,
    show: false,
    backgroundColor: '#0c0b0a',
    title: 'Guia do Exilado',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0c0b0a', symbolColor: '#c9a27a', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // o cronômetro roda nesta janela
    },
  });
  mainWin.loadURL(rendererUrl('campanha'));
  // Zoom antigo guardado no perfil (de quando os overlays também eram file://): a janela principal fica em 100%.
  mainWin.webContents.on('did-finish-load', () => {
    mainWin?.webContents.setZoomFactor(appZoom());
    finishSplash();
  });
  mainWin.once('ready-to-show', () => {
    // Começa escondido, só com o ícone na bandeja (Configurações → Janela); aparece segurando ESC no jogo.
    if (config?.window?.startMinimized !== false && !process.env.GDE_SNAPSHOT_DIR) return;
    mainWin.show();
  });
  // ESC dentro do Guia aberto sobre o jogo: esconde e volta para o jogo.
  // Ignora o ESC que ainda está segurado desde a abertura (e a repetição automática).
  mainWin.webContents.on('before-input-event', (ev, input) => {
    if (input.key !== 'Escape' || input.type !== 'keyDown' || !overGame) return;
    if (escHeld || input.isAutoRepeat || Date.now() - overGameAt < 400) return;
    ev.preventDefault();
    hideMain();
  });
  // Fechar no X só esconde: o app segue rodando na bandeja (sair pelo menu do ícone).
  mainWin.on('close', (ev) => {
    if (quitting || process.env.GDE_SNAPSHOT_DIR) return;
    ev.preventDefault();
    hideMain();
  });
  mainWin.on('minimize', () => giveBackToGame());
  mainWin.on('move', obsPushMain);
  mainWin.on('resize', obsPushMain);
  mainWin.on('blur', () => {
    if (!overGame) return;
    // Logo depois de abrir (ESC ainda segurado), o jogo pode puxar o foco de volta: não esconde, reafirma.
    if (escHeld || Date.now() - overGameAt < 800) {
      setTimeout(() => {
        if (overGame && mainWin && !mainWin.isFocused()) mainWin.focus();
      }, 30);
      return;
    }
    overGame = false;
    mainWin.setAlwaysOnTop(false);
    // Clicou no jogo: o Guia some (continua na bandeja).
    setTimeout(() => {
      if (!overGame && foregroundInfo().poeFocused) mainWin?.hide();
    }, 50);
  });
  mainWin.on('closed', () => {
    mainWin = null;
    app.quit();
  });
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

/** Posição inicial: embaixo, no meio da tela (o jogo costuma rodar em tela cheia sem bordas). */
function defaultHudPosition() {
  const { bounds } = screen.getPrimaryDisplay();
  return {
    x: Math.round(bounds.x + (bounds.width - hudSize().width) / 2),
    y: Math.round(bounds.y + bounds.height - hudSize().height),
  };
}

function saveHudPosition() {
  if (!hudWin) return;
  const [x, y] = hudWin.getPosition();
  config.hud = { ...(config.hud || {}), pos: { x, y }, posH: hudSize().height, posV: 3 };
  configStore.write(config);
}

function createHudWindow() {
  // posV 3: posições salvas com o tamanho antigo do HUD são descartadas.
  let pos = config?.hud?.posV === 3 && config?.hud?.pos ? config.hud.pos : defaultHudPosition();
  // Se a altura do HUD mudou desde que a posição foi salva, mantém a parte de baixo no mesmo lugar.
  if (config?.hud?.posV === 3 && config?.hud?.pos) {
    const savedH = config.hud.posH || 134;
    if (savedH !== hudSize().height) pos = { x: pos.x, y: pos.y - (hudSize().height - savedH) };
  }
  hudWin = new BrowserWindow({
    ...hudSize(),
    x: pos.x,
    y: pos.y,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    focusable: false, // clicar no HUD não tira o foco do jogo
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  hudWin.setAlwaysOnTop(true, 'screen-saver');
  hudWin.setVisibleOnAllWorkspaces(true);
  applyHudLock();
  hudWin.loadURL(overlayUrl('hud'));
  hudWin.webContents.on('did-finish-load', () => applyZoom(hudWin));
  hudWin.on('closed', () => (hudWin = null));
  // Garante o tamanho fixo mesmo se o Windows reescalar a janela.
  hudWin.on('resize', () => {
    const b = hudWin.getBounds();
    if (b.width !== hudSize().width || b.height !== hudSize().height) hudWin.setBounds({ x: b.x, y: b.y, ...hudSize() });
  });
  lastEnvKey = '';
}

function applyHudLock() {
  if (!hudWin) return;
  // O clique sempre atravessa o HUD; botões e a alça de arrastar liberam o mouse só quando o cursor
  // está em cima deles (ver startHudHitTest). Sem "forward": o encaminhamento de movimentos do mouse
  // pela janela transparente inteira fazia o jogo engasgar ao passar o mouse por cima do HUD.
  hudWin.setIgnoreMouseEvents(true);
  hudHit = false;
  startHudHitTest();
}

let hudRects = [];
let hudHit = false;
let hudHitTimer = null;

/** Libera o mouse do HUD só enquanto o cursor está sobre um botão (retângulos enviados pelo HUD). */
function startHudHitTest() {
  if (hudHitTimer) return;
  hudHitTimer = true;
  const loop = () => {
    // Longe do HUD basta olhar de vez em quando; perto dele, 25 ms para o primeiro clique não se perder.
    const next = hudHitNear ? 25 : 100;
    setTimeout(loop, next);
    hudHitNear = false;
    hudHitTick();
  };
  loop();
}
let hudHitNear = false;
function hudHitTick() {
  {
    if (!hudWin || hudWin.isDestroyed() || dragTimer || !hudWin.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    const b = hudWin.getBounds();
    // Fora da janela do HUD não há o que testar (e o clique nunca é nosso).
    if (p.x < b.x - 20 || p.x > b.x + b.width + 20 || p.y < b.y - 20 || p.y > b.y + b.height + 20) {
      if (hudHit && !isKeyDown(0x01)) {
        hudHit = false;
        hudWin.setIgnoreMouseEvents(true);
      }
      return;
    }
    hudHitNear = true;
    const z = overlayZoom();
    // Margem de 8 px: o mouse é liberado um pouco ANTES de chegar no botão, para o primeiro clique não se perder.
    const m = 8;
    const inside = hudRects.some((r) => p.x >= b.x + r.x * z - m && p.x <= b.x + (r.x + r.w) * z + m && p.y >= b.y + r.y * z - m && p.y <= b.y + (r.y + r.h) * z + m);
    // Com o botão do mouse apertado não solta (clicar e arrastar um pouco para fora ainda conclui o clique).
    if (!inside && hudHit && isKeyDown(0x01)) return;
    if (inside !== hudHit) {
      hudHit = inside;
      hudWin.setIgnoreMouseEvents(!inside);
      if (inside) dlog('hud-mouse', { liberado: true });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Widgets (alarmes e notas fixas): janelinhas por cima do jogo        */
/* ------------------------------------------------------------------ */

const WIDGET_KINDS = ['alarm', 'note'];
const WIDGET_WIDTH = { alarm: 300, note: 330 };
const widgetWins = {};
const widgetShown = {};
const widgetDrag = {};
const widgetSize = { alarm: 120, note: 140 };
let widgetStore = null;
let widgetPos = {};
let widgetState = null;

function widgetDefaultPosition(kind) {
  const { bounds } = screen.getPrimaryDisplay();
  const z = overlayZoom();
  return kind === 'alarm'
    ? { x: Math.round(bounds.x + bounds.width - (WIDGET_WIDTH.alarm + 24) * z), y: Math.round(bounds.y + 90 * z) }
    : { x: Math.round(bounds.x + 24 * z), y: Math.round(bounds.y + 140 * z) };
}

function createWidgetWindow(kind) {
  const z = overlayZoom();
  const pos = widgetPos[kind] || widgetDefaultPosition(kind);
  const win = new BrowserWindow({
    width: Math.round(WIDGET_WIDTH[kind] * z),
    height: Math.round(widgetSize[kind] * z),
    x: pos.x,
    y: pos.y,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false, // clicar no widget não tira o foco do jogo
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadURL(overlayUrl('widget/' + kind));
  win.webContents.on('did-finish-load', () => applyZoom(win));
  win.on('closed', () => {
    widgetWins[kind] = null;
    widgetShown[kind] = false;
  });
  widgetWins[kind] = win;
}

function saveWidgetPosition(kind) {
  const win = widgetWins[kind];
  if (!win || win.isDestroyed() || !widgetStore) return;
  const [x, y] = win.getPosition();
  widgetPos[kind] = { x, y };
  widgetStore.write(widgetPos);
}

/** Mostra/esconde os widgets: só com o jogo (ou o Guia) em primeiro plano; alarme tocando aparece sempre. */
function evalWidgets(fg = lastFg) {
  if (!widgetState) return;
  const inGame = !fg.available || fg.poeFocused || BrowserWindow.getFocusedWindow() !== null;
  const ringing = widgetState.alarms.some((a) => a.state === 'ringing');
  const want = {
    alarm: !!widgetState.alarmOverlay && widgetState.alarms.length > 0 && (inGame || ringing),
    note: widgetState.notes.length > 0 && inGame,
  };
  const hasContent = { alarm: !!widgetState.alarmOverlay && widgetState.alarms.length > 0, note: widgetState.notes.length > 0 };
  for (const kind of WIDGET_KINDS) {
    let win = widgetWins[kind];
    if (win && win.isDestroyed()) win = widgetWins[kind] = null;
    // Criado só quando há o que mostrar; sem alarmes/notas, a janela (um processo inteiro) é fechada.
    if (!win) {
      if (!want[kind]) continue;
      createWidgetWindow(kind);
      win = widgetWins[kind];
    } else if (!hasContent[kind] && !want[kind] && !widgetDrag[kind]) {
      widgetWins[kind] = null;
      widgetShown[kind] = false;
      win.destroy();
      continue;
    }
    const visible = want[kind] || !!widgetDrag[kind];
    if (visible !== !!widgetShown[kind]) {
      widgetShown[kind] = visible;
      if (visible) win.showInactive();
      else win.hide();
    }
  }
}

function registerWidgetIpc() {
  ipcMain.on('widgets:state', (_e, state) => {
    widgetState = state && typeof state === 'object' ? state : null;
    for (const kind of WIDGET_KINDS) send(widgetWins[kind], 'widgets:state', widgetState);
    // Widgets criados sob demanda: o OBS precisa do estado mesmo quando a janela ainda não existe.
    if (obs?.running && WIDGET_KINDS.some((k) => !widgetWins[k] || widgetWins[k].isDestroyed())) obs.publish('widgets:state', widgetState);
    evalWidgets();
  });
  ipcMain.on('widgets:ready', (e) => {
    if (widgetState) e.sender.send('widgets:state', widgetState);
    send(mainWin, 'widgets:request-state', null);
  });
  ipcMain.on('widgets:command', (_e, cmd) => {
    dlog('widget-clique', { tipo: String(cmd?.type || '') });
    send(mainWin, 'widgets:command', cmd);
  });
  ipcMain.on('widget:size', (_e, kind, height) => {
    const win = widgetWins[kind];
    if (!win || win.isDestroyed()) return;
    const z = overlayZoom();
    widgetSize[kind] = Math.max(40, Math.min(900, Math.round(Number(height) || 120)));
    const b = win.getBounds();
    win.setBounds({ x: b.x, y: b.y, width: Math.round(WIDGET_WIDTH[kind] * z), height: Math.round(widgetSize[kind] * z) });
  });
  // Arrastar pela alça: o widget segue o cursor até soltar o botão.
  ipcMain.on('widget:drag-start', (_e, kind) => {
    const win = widgetWins[kind];
    if (!win || win.isDestroyed()) return;
    if (widgetDrag[kind]) {
      clearInterval(widgetDrag[kind]);
      widgetDrag[kind] = null;
    }
    const cur = screen.getCursorScreenPoint();
    const [wx, wy] = win.getPosition();
    const off = { x: cur.x - wx, y: cur.y - wy };
    let lx = null;
    let ly = null;
    const t0 = Date.now();
    const stop = () => {
      clearInterval(widgetDrag[kind]);
      widgetDrag[kind] = null;
      saveWidgetPosition(kind);
    };
    widgetDrag[kind] = setInterval(() => {
      if (win.isDestroyed()) return stop();
      if (Date.now() - t0 > 250 && !isKeyDown(0x01)) return stop();
      const p = screen.getCursorScreenPoint();
      const x = p.x - off.x;
      const y = p.y - off.y;
      if (x === lx && y === ly) return;
      lx = x;
      ly = y;
      // setBounds com tamanho fixo: setPosition em monitores com escala faz a janela crescer.
      const z = overlayZoom();
      win.setBounds({ x, y, width: Math.round(WIDGET_WIDTH[kind] * z), height: Math.round(widgetSize[kind] * z) });
      obsPushOverlay(kind);
    }, 16);
  });
  ipcMain.on('widget:drag-end', (_e, kind) => {
    if (!widgetDrag[kind]) return;
    clearInterval(widgetDrag[kind]);
    widgetDrag[kind] = null;
    saveWidgetPosition(kind);
  });
}

/* ------------------------------------------------------------------ */
/* Item info: janela perto do cursor com os dados do item copiado      */
/* ------------------------------------------------------------------ */

function createItemWindow() {
  itemWin = new BrowserWindow({
    width: itemWidth(),
    height: itemState.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  itemWin.setAlwaysOnTop(true, 'screen-saver');
  itemWin.setIgnoreMouseEvents(true, { forward: true });
  itemWin.loadURL(overlayUrl('item', 'item'));
  itemWin.webContents.on('did-finish-load', () => applyZoom(itemWin));
  itemWin.on('closed', () => (itemWin = null));
}

/** Abre o Craft of Exile (PoE2) com o item importado. URLs longas passam por uma página local que redireciona. */
function openCraftOfExile(text) {
  const clean = text
    .replace(/\r\n/g, '\n')
    // Itens que o personagem não pode usar trazem este aviso, que atrapalha a importação (igual ao Exile-UI).
    .replace(/-{8}\nYou cannot use this item[^\n]*\n?/g, '')
    .trim();
  const base = 'https://www.craftofexile.com/?game=poe2';
  if (!looksLikeItem(clean) || clean.length > 20000) {
    shell.openExternal(base);
    return;
  }
  const url = base + '&eimport=' + encodeURIComponent(clean);
  // O Windows costuma cortar URLs acima de ~2000 caracteres ao chamar o navegador: usa um redirecionamento local.
  if (url.length <= 1900) {
    shell.openExternal(url);
    return;
  }
  try {
    const file = path.join(app.getPath('temp'), `gde-craft-of-exile-${Date.now()}.html`);
    const target = JSON.stringify(url).replace(/</g, '\\u003c');
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>Craft of Exile</title><body style="background:#111;color:#ccc;font:16px sans-serif">Abrindo o Craft of Exile...<script>location.replace(${target})</script>`);
    void shell.openPath(file);
    setTimeout(() => fs.rm(file, { force: true }, () => {}), 60000);
  } catch {
    shell.openExternal(base);
  }
}

/**
 * Idioma do jogo, descoberto pelo item copiado ("Classe do Item:" = cliente em português). Só liga o português e só se o jogador
 * nunca escolheu o idioma do jogo à mão (Configurações → Idioma); quem prefere os nomes em inglês muda à mão e isso vale para sempre.
 */
function detectGameLanguage(text) {
  if (!/^Classe do Item: /m.test(text)) return;
  const ui = config?.ui || {};
  if (!ui.lang || ui.gameNamesManual || ui.gameNames === 'pt') return; // sem idioma gravado ainda: deixa a tela escolher o da 1ª abertura
  config.ui = { ...ui, gameNames: 'pt' };
  configStore.write(config);
  for (const w of [mainWin, hudWin, itemWin, macroWin, priceWin]) if (w && !w.isDestroyed()) send(w, 'config:changed', config);
  dlog('idioma do jogo detectado', { gameNames: 'pt' });
}

function looksLikeItem(text) {
  // Inglês ("Item Class:" / "Rarity:") ou português ("Classe do Item:" / "Raridade:").
  return (/^Item Class: /m.test(text) && /^Rarity: /m.test(text)) || (/^Classe do Item: /m.test(text) && /^Raridade: /m.test(text));
}

function placeItemWindow() {
  if (!itemWin) return;
  const c = itemState.anchor;
  const { bounds } = screen.getDisplayNearestPoint(c);
  const h = Math.min(itemState.height, bounds.height - 20);
  // À direita do cursor; se não couber, à esquerda.
  let x = c.x + 28;
  if (x + itemWidth() > bounds.x + bounds.width) x = c.x - itemWidth() - 28;
  let y = c.y - Math.round(h / 3);
  y = Math.max(bounds.y + 10, Math.min(y, bounds.y + bounds.height - h - 10));
  itemWin.setBounds({ x: Math.round(x), y: Math.round(y), width: itemWidth(), height: h });
}

let itemBooting = false;
let pendingItemText = null;
function showItem(text) {
  if (itemWin && itemWin.__ready) return doShowItem(text);
  // Janela ainda não pronta (jogo acabou de ganhar o foco): cria/espera e mostra em seguida.
  // Se chegar outro texto enquanto a janela carrega, vale só o último (um aperto = um painel).
  pendingItemText = text;
  if (itemBooting) return;
  itemBooting = true;
  void (async () => {
    try {
      if (!itemWin) createItemWindow();
      if (await whenOverlayReady(itemWin, 'app-item-info') && pendingItemText !== null) doShowItem(pendingItemText);
    } catch (err) {
      dlog('erro ao abrir o item info', String(err?.message || err));
    } finally {
      itemBooting = false;
      pendingItemText = null;
    }
  })();
}

function doShowItem(text) {
  if (!itemWin) return;
  itemState.anchor = screen.getCursorScreenPoint();
  itemState.shownAt = Date.now();
  itemState.visible = true;
  send(itemWin, 'item:show', text);
  placeItemWindow();
  itemWin.showInactive();
}

function hideItem() {
  if (!itemWin || !itemState.visible) return;
  itemState.visible = false;
  itemWin.setIgnoreMouseEvents(true, { forward: true });
  itemWin.hide();
}

/* ------------------------------------------------------------------ */
/* Checagem de preço (modelo do Exiled Exchange 2)                     */
/* ------------------------------------------------------------------ */

function createPriceWindow() {
  priceWin = new BrowserWindow({
    width: priceWidth(),
    height: priceState.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  priceWin.setAlwaysOnTop(true, 'screen-saver');
  // Ao terminar de digitar, devolve o foco ao jogo (a janela volta a não ser focável).
  priceWin.on('blur', () => {
    if (priceWin && !priceWin.isDestroyed()) priceWin.setFocusable(false);
  });
  priceWin.loadURL(overlayUrl('price', 'price'));
  priceWin.webContents.on('did-finish-load', () => applyZoom(priceWin));
  priceWin.on('closed', () => (priceWin = null));
}

function priceTipWidth() {
  return Math.round(380 * priceZoom());
}

function createPriceTipWindow() {
  priceTipWin = new BrowserWindow({
    width: priceTipWidth(),
    height: priceTip.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  priceTipWin.setAlwaysOnTop(true, 'screen-saver');
  priceTipWin.setIgnoreMouseEvents(true);
  priceTipWin.loadURL(overlayUrl('price-tip', 'price'));
  priceTipWin.webContents.on('did-finish-load', () => applyZoom(priceTipWin));
  priceTipWin.on('closed', () => (priceTipWin = null));
}

/** A prévia fica ao lado da janela de preço (do lado com mais espaço), alinhada à linha do anúncio. */
function placePriceTip() {
  if (!priceTipWin || priceTipWin.isDestroyed() || !priceWin || priceWin.isDestroyed()) return;
  const b = priceWin.getBounds();
  const { bounds } = screen.getDisplayNearestPoint({ x: b.x + Math.round(b.width / 2), y: b.y + 10 });
  const w = priceTipWidth();
  const h = Math.min(Math.round(priceTip.height * priceZoom()), bounds.height - 12);
  const left = b.x - bounds.x >= w + 8;
  const x = left ? b.x - w - 4 : b.x + b.width + 4;
  let y = b.y + Math.round(priceTip.rowTop) - 8;
  y = Math.max(bounds.y + 6, Math.min(y, bounds.y + bounds.height - h - 6));
  priceTipWin.setBounds({ x: Math.round(Math.min(Math.max(bounds.x, x), bounds.x + bounds.width - w)), y: Math.round(y), width: w, height: h });
}

function hidePriceTip() {
  if (priceTip.hideTimer) clearTimeout(priceTip.hideTimer);
  priceTip.hideTimer = null;
  priceTip.shown = false;
  if (priceTipWin && !priceTipWin.isDestroyed() && priceTipWin.isVisible()) priceTipWin.hide();
}

/**
 * Posição igual à do Exiled Exchange 2: fica ao lado do painel lateral do jogo, do lado oposto ao cursor
 * (cursor na metade direita → janela à esquerda do painel direito; senão, à direita do painel esquerdo).
 * O painel do jogo tem 986/1600 da altura da tela.
 */
function placePriceWindow() {
  if (!priceWin) return;
  const c = priceState.anchor;
  const { bounds } = screen.getDisplayNearestPoint(c);
  const w = priceWidth();
  const h = Math.min(priceState.height, bounds.height - 12);
  const panel = Math.round(bounds.height * (986 / 1600));
  const x = c.x - bounds.x > bounds.width / 2 ? bounds.x + bounds.width - panel - w : bounds.x + panel;
  const y = bounds.y + 6;
  priceWin.setBounds({ x: Math.round(Math.max(bounds.x, x)), y, width: w, height: h });
}

let priceBooting = false;
let pendingPrice = null;
function showPrice(text, locked) {
  if (priceWin && priceWin.__ready) return doShowPrice(text, locked);
  pendingPrice = { text, locked };
  if (priceBooting) return;
  priceBooting = true;
  void (async () => {
    try {
      if (!priceWin) createPriceWindow();
      if (await whenOverlayReady(priceWin, 'app-price-check') && pendingPrice) doShowPrice(pendingPrice.text, pendingPrice.locked);
    } catch (err) {
      dlog('erro ao abrir a checagem de preço', String(err?.message || err));
    } finally {
      priceBooting = false;
      pendingPrice = null;
    }
  })();
}

function doShowPrice(text, locked) {
  if (!priceWin) return;
  // A prévia do anúncio só nasce na primeira checagem (quando o jogador pode passar o mouse numa linha).
  if (!priceTipWin) createPriceTipWindow();
  hideItem();
  priceState.anchor = screen.getCursorScreenPoint();
  priceState.shownAt = Date.now();
  priceState.visible = true;
  priceState.locked = !!locked;
  priceState.engaged = false;
  priceState.guardUntil = Date.now() + 1500;
  priceState.holdMods = modifiersOf(locked ? config?.hotkeys?.priceLocked : config?.hotkeys?.priceCheck);
  startPriceWatch();
  send(priceWin, 'price:show', { text, locked: !!locked });
  placePriceWindow();
  priceWin.showInactive();
}

function hidePrice() {
  if (!priceWin || !priceState.visible) return;
  priceState.visible = false;
  stopPriceWatch();
  hidePriceTip();
  priceWin.setFocusable(false);
  priceWin.hide();
}

/**
 * Dois modos, como o Exiled Exchange 2:
 *  - "fechar sozinho" (padrão Ctrl+D): fecha ao afastar o mouse; segurar Ctrl mantém aberta;
 *  - "sem fechar sozinho" (padrão Ctrl+Alt+D): fica aberta até Esc, × ou clique fora.
 * Um aperto = uma cópia do item e uma busca.
 */
function startPriceCheck(locked) {
  const now = Date.now();
  // Repetição automática da tecla (começa ~500 ms depois): ignora enquanto espera o item ou logo depois de abrir.
  if (now - priceState.lastKey < 350 || priceState.pending || (priceState.visible && now - priceState.shownAt < 1200)) return;
  priceState.lastKey = now;
  const fg = foregroundInfo();
  const ours = !!priceWin && !priceWin.isDestroyed() && priceWin.isFocused();
  if (!fg.poeFocused && !ours) return;
  if (priceState.visible && priceState.locked && locked) {
    hidePrice();
    return;
  }
  // Guarda a janela do jogo: se algo tirar o foco dela logo depois de abrir a janela de preço, o foco volta.
  if (fg.poeFocused) priceState.gameHwnd = foregroundHandle();
  const accel = locked ? config?.hotkeys?.priceLocked : config?.hotkeys?.priceCheck;
  priceState.pending = { locked, until: now + 1500 };
  copyItemForPrice(accel || '', !locked);
  // Verifica a área de transferência a cada 40 ms enquanto espera o item (como o Exiled Exchange 2: 48 ms).
  if (pricePoll) clearInterval(pricePoll);
  pricePoll = setInterval(() => {
    if (!priceState.pending || Date.now() > priceState.pending.until) {
      clearInterval(pricePoll);
      pricePoll = null;
      priceState.pending = null;
      return;
    }
    void clipboardTick();
  }, 40);
}

function startPriceWatch() {
  if (priceWatch) return;
  priceWatch = setInterval(priceTick, 60);
}
function stopPriceWatch() {
  if (priceWatch) clearInterval(priceWatch);
  priceWatch = null;
}

let priceKeyWasDown = false;
/** Fecha: Esc, clique fora ou (no modo "fechar sozinho") afastar o mouse sem segurar Ctrl. */
function priceTick() {
  if (!priceState.visible || !priceWin || priceWin.isDestroyed()) return stopPriceWatch();
  const p = screen.getCursorScreenPoint();
  const b = priceWin.getBounds();
  const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
  const age = Date.now() - priceState.shownAt;
  // Rede de segurança: se o jogo perdeu o foco sem o jogador pedir (a janela de preço nunca deve tirá-lo), devolve.
  if (Date.now() < priceState.guardUntil && priceState.gameHwnd && !priceWin.isFocused() && !foregroundInfo().poeFocused) restoreForeground(priceState.gameHwnd);
  // Clique do botão esquerdo fora da janela = "hide-on-blur" do Exiled Exchange 2.
  const click = isKeyDown(0x01);
  if (click && !priceKeyWasDown && !inside && age > 500 && !priceWin.isFocused()) {
    priceKeyWasDown = true;
    return hidePrice();
  }
  priceKeyWasDown = click;
  if (priceState.locked) return;
  if (inside) {
    priceState.engaged = true;
    return;
  }
  const holding = priceState.holdMods.some((m) => isKeyDown(m === 'ctrl' ? 0x11 : m === 'alt' ? 0x12 : 0x10));
  if (holding || age < 600) return;
  // Antes de entrar na janela, conta a distância até o ponto do item; depois, até a própria janela.
  const margin = Math.round(40 * priceZoom());
  let dist;
  if (priceState.engaged) {
    const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width));
    const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height));
    dist = Math.hypot(dx, dy);
  } else {
    dist = Math.hypot(p.x - priceState.anchor.x, p.y - priceState.anchor.y);
  }
  if (dist > margin) hidePrice();
}

let clipBusy = false;
async function clipboardTick() {
  if (clipBusy) return;
  clipBusy = true;
  try {
    await clipboardTickInner();
  } catch (err) {
    dlog('erro no item info', String(err && err.stack ? err.stack : err));
  } finally {
    clipBusy = false;
  }
}

/** No Electron 45 a leitura da área de transferência é assíncrona (Promise<string>). */
async function readClipboardText() {
  const t = await clipboard.readText();
  return typeof t === 'string' ? t : '';
}

async function clipboardTickInner() {
  // Detecta cada cópia nova pelo número de sequência do Windows (ou, sem ele, pela mudança do texto).
  const seq = clipboardSequence();
  let changed = false;
  let text = null;
  if (Date.now() < suppressClipUntil) {
    lastSeq = seq;
    return;
  }
  // Política da GGG (overlays): a área de transferência só é lida por causa de uma ação do jogador no jogo.
  // Cópias feitas fora do PoE2 (navegador, gerenciador de senhas...) nunca são lidas, nem descartadas depois.
  const mayRead = () => {
    const fg = foregroundInfo();
    const priceWanted = !!priceState.pending && Date.now() < priceState.pending.until;
    return !fg.available || fg.poeFocused || priceWanted || Date.now() < forceShowUntil || !!process.env.GDE_SNAPSHOT_DIR;
  };
  if (seq !== null) {
    if (seq !== lastSeq) {
      lastSeq = seq;
      if (mayRead()) {
        changed = true;
        text = await readClipboardText();
      }
    }
  } else if (mayRead()) {
    text = await readClipboardText();
    if (text !== lastClip) changed = true;
  }
  if (changed) {
    lastClip = text;
    const isItem = looksLikeItem(text);
    // O jogo não copiou um item (cursor em lugar vazio): não deixa o pedido de preço pegar uma cópia qualquer depois.
    if (!isItem) priceState.pending = null;
    if (isItem) {
      // Foco medido agora (não o do último segundo): o jogador acabou de copiar no jogo.
      const fg = foregroundInfo();
      lastFg = fg;
      const priceWanted = !!priceState.pending && Date.now() < priceState.pending.until;
      const ok = !fg.available || fg.poeFocused || priceWanted || Date.now() < forceShowUntil || !!process.env.GDE_SNAPSHOT_DIR;
      dlog('item copiado', { ok, poeFocused: fg.poeFocused, cls: fg.className, firstLine: text.split(/\r?\n/)[0] });
      if (ok && fg.poeFocused) detectGameLanguage(text);
      if (ok) {
        const pend = priceState.pending;
        priceState.pending = null;
        if (pend && Date.now() < pend.until) {
          showPrice(text, pend.locked);
          return;
        }
        if (config?.itemInfo?.enabled !== false) {
          showItem(text);
          return;
        }
      }
    }
  }
  if (itemState.visible) {
    // Some ao afastar o mouse, depois de um tempo ou se o jogo perder o foco.
    const p = screen.getCursorScreenPoint();
    const dist = Math.hypot(p.x - itemState.anchor.x, p.y - itemState.anchor.y);
    const tooOld = Date.now() - itemState.shownAt > 30000;
    // Com o mouse em cima do painel (para clicar nos links), ele não some.
    const b = itemWin.getBounds();
    if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) return;
    const lostFocus = lastFg.available && !lastFg.poeFocused && !process.env.GDE_SNAPSHOT_DIR;
    if (dist > 220 || tooOld || lostFocus) hideItem();
  }
}

function startClipboardWatch() {
  const enabled = config?.itemInfo?.enabled !== false || config?.price?.enabled !== false;
  if (enabled && !clipTimer) {
    // Não lê o conteúdo da área de transferência ao ligar (política da GGG: só por ação do jogador no jogo). O número de
    // sequência do Windows basta para ignorar o que já estava copiado antes.
    lastClip = '';
    lastSeq = clipboardSequence();
    dlog('item info ligado', { seq: lastSeq });
    clipTimer = setInterval(() => {
      void clipboardTick();
    }, 200);
  } else if (!enabled && clipTimer) {
    clearInterval(clipTimer);
    clipTimer = null;
    hideItem();
  }
}

/* ------------------------------------------------------------------ */
/* Chat macros                                                         */
/* ------------------------------------------------------------------ */

function macroItems() {
  return Array.isArray(config?.macros?.items) ? config.macros.items.filter((m) => m && m.command).slice(0, 9) : [];
}

function createMacroWindow() {
  macroWin = new BrowserWindow({
    width: macroWidth(),
    height: macroState.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  macroWin.setAlwaysOnTop(true, 'screen-saver');
  macroWin.loadURL(overlayUrl('macros'));
  macroWin.webContents.on('did-finish-load', () => applyZoom(macroWin));
  macroWin.on('closed', () => (macroWin = null));
}

function placeMacroWindow() {
  const c = screen.getCursorScreenPoint();
  const { bounds } = screen.getDisplayNearestPoint(c);
  const h = Math.min(macroState.height, bounds.height - 20);
  const x = Math.max(bounds.x + 10, Math.min(c.x - Math.round(macroWidth() / 2), bounds.x + bounds.width - macroWidth() - 10));
  const y = Math.max(bounds.y + 10, Math.min(c.y - Math.round(h / 2), bounds.y + bounds.height - h - 10));
  macroWin.setBounds({ x, y, width: macroWidth(), height: h });
}

let macroBooting = false;
async function openMacroMenu() {
  if (macroBooting || !foregroundInfo().poeFocused) return;
  const items = macroItems();
  if (!items.length) return;
  if (!macroWin || !macroWin.__ready) {
    macroBooting = true;
    let ok = false;
    try {
      if (!macroWin) createMacroWindow();
      ok = await whenOverlayReady(macroWin, '.menu');
    } finally {
      macroBooting = false;
    }
    if (!ok || !macroWin || !foregroundInfo().poeFocused) return;
  }
  send(macroWin, 'macros:show', items);
  placeMacroWindow();
  macroWin.showInactive();
  macroState.visible = true;
  macroState.shownAt = Date.now();
  // Enquanto o menu está aberto, 1–9 escolhem e Esc fecha.
  MACRO_KEYS.forEach((k, i) => {
    try {
      globalShortcut.register(k, () => (k === 'Escape' ? closeMacroMenu() : void runMacro(i)));
    } catch {
      /* tecla ocupada */
    }
  });
}

function closeMacroMenu() {
  if (!macroState.visible) return;
  macroState.visible = false;
  for (const k of MACRO_KEYS) {
    try {
      globalShortcut.unregister(k);
    } catch {
      /* ignora */
    }
  }
  macroWin?.hide();
}

/** Uma escolha do jogador = uma mensagem no chat (Enter, Ctrl+V, Enter). */
async function sendChatCommand(command) {
  // Uma tecla = uma mensagem: só a primeira linha vale (quebra de linha no texto enviaria mais de uma mensagem).
  const text = String(command || '').split(/\r?\n/)[0].trim().slice(0, 256);
  if (!text || !foregroundInfo().poeFocused) return;
  suppressClipUntil = Date.now() + 2000;
  const previous = await readClipboardText();
  await clipboard.writeText(text);
  sendChatPaste();
  dlog('chat macro', { command: text.split(' ')[0] });
  // Devolve o que estava na área de transferência.
  setTimeout(() => void clipboard.writeText(previous), 500);
}

async function runMacro(index) {
  const item = macroItems()[index];
  closeMacroMenu();
  if (item) await sendChatCommand(item.command);
}

/* ------------------------------------------------------------------ */
/* Menu rápido de regex (F6): escolher a busca sem abrir o app         */
/* ------------------------------------------------------------------ */

const REGEX_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Up', 'Down', 'Return'];

function regexItems() {
  const q = config?.regex?.quick || {};
  const saved = Array.isArray(config?.regex?.saved) ? config.regex.saved : [];
  let list = saved.filter((s) => s && Array.isArray(s.variants) && s.variants.some((v) => typeof v === 'string' && v));
  if (q.onlyFavorites !== false) {
    const favs = list.filter((s) => s.fav);
    if (favs.length) list = favs;
  }
  return list.slice(0, 9).map((s) => ({
    id: String(s.id),
    name: String(s.name || '').slice(0, 60),
    variants: s.variants.filter((v) => typeof v === 'string' && v).slice(0, 10).map((v) => v.slice(0, 500)),
  }));
}

function createRegexWindow() {
  regexWin = new BrowserWindow({
    width: regexWidth(),
    height: regexState.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  regexWin.setAlwaysOnTop(true, 'screen-saver');
  regexWin.loadURL(overlayUrl('regex-quick', 'regex'));
  regexWin.webContents.on('did-finish-load', () => applyZoom(regexWin));
  regexWin.on('closed', () => (regexWin = null));
}

function placeRegexWindow() {
  // Sempre junto ao mouse.
  const c = screen.getCursorScreenPoint();
  const { bounds } = screen.getDisplayNearestPoint(c);
  const w = regexWidth();
  const h = Math.min(regexState.height, bounds.height - 20);
  let x = c.x + 24;
  if (x + w > bounds.x + bounds.width - 10) x = c.x - w - 24;
  let y = c.y - Math.round(h / 3);
  x = Math.max(bounds.x + 10, Math.min(x, bounds.x + bounds.width - w - 10));
  y = Math.max(bounds.y + 10, Math.min(y, bounds.y + bounds.height - h - 10));
  regexWin.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h });
}

let regexBooting = false;
async function openRegexMenu() {
  if (regexBooting || !foregroundInfo().poeFocused) return;
  if (!regexWin || !regexWin.__ready) {
    regexBooting = true;
    let ok = false;
    try {
      if (!regexWin) createRegexWindow();
      ok = await whenOverlayReady(regexWin, '.menu');
    } finally {
      regexBooting = false;
    }
    if (!ok || !regexWin || !foregroundInfo().poeFocused) return;
  }
  const items = regexItems();
  const q = config?.regex?.quick || {};
  closeMacroMenu();
  hideItem();
  send(regexWin, 'regex:show', { items, last: q.remember !== false ? q.lastId || null : null });
  placeRegexWindow();
  regexWin.showInactive();
  regexState.visible = true;
  regexState.shownAt = Date.now();
  // Enquanto o menu está aberto, 1–9, setas e Enter escolhem; Esc fecha.
  for (const k of REGEX_KEYS) {
    try {
      globalShortcut.register(k, () => send(regexWin, 'regex:key', k));
    } catch {
      /* tecla ocupada */
    }
  }
}

function closeRegexMenu() {
  if (!regexState.visible) return;
  regexState.visible = false;
  for (const k of REGEX_KEYS) {
    try {
      globalShortcut.unregister(k);
    } catch {
      /* ignora */
    }
  }
  regexWin?.hide();
}

/** Esperas (ms) antes do Ctrl+F e entre o Ctrl+F e o Ctrl+V (testado pelo autor no jogo em 30/11/2026: 15 + 45 ficou ótimo). */
const PASTE_WAIT_BEFORE_FIND = 15;
const PASTE_WAIT_BEFORE_PASTE = 45;

/** Uma escolha do jogador = a busca vai para a área de transferência e (opcional) para o campo de busca. */
function pickRegex(id, variantIndex) {
  const item = regexItems().find((s) => s.id === String(id));
  if (!item) return;
  const text = item.variants[Math.max(0, Math.min(item.variants.length - 1, Number(variantIndex) || 0))];
  const q = config?.regex?.quick || {};
  suppressClipUntil = Date.now() + 2000;
  clipboard.writeText(text);
  if (q.remember !== false && q.lastId !== item.id) {
    config.regex = { ...(config.regex || {}), quick: { ...q, lastId: item.id } };
    configStore.write(config);
    send(mainWin, 'config:changed', config);
  }
  if (q.closeAfter !== false) closeRegexMenu();
  dlog('regex rapida', { id: item.id });
  // Com o PoE2 em primeiro plano: Ctrl+F (foca o campo de busca) e Ctrl+V (cola a busca).
  if (q.autoPaste !== false && foregroundInfo().poeFocused) {
    // Esperas: a 1ª deixa a tecla da escolha soltar; a 2ª dá tempo ao jogo de focar o campo antes de colar.
    // Só mudam o tempo, não a quantidade de teclas: uma escolha do jogador = Ctrl+F e Ctrl+V, como antes.
    setTimeout(() => {
      sendCtrlTap(0x46);
      setTimeout(() => sendCtrlTap(0x56), PASTE_WAIT_BEFORE_PASTE);
    }, PASTE_WAIT_BEFORE_FIND);
  }
}

/* ------------------------------------------------------------------ */
/* Atalhos (registrados só com o PoE2 em primeiro plano)              */
/* ------------------------------------------------------------------ */

function registerHotkeys() {
  closeMacroMenu();
  closeRegexMenu();
  globalShortcut.unregisterAll();
  if (!hotkeysActive) return;
  hotkeyConflicts = new Set(); // só refeito ao registrar de verdade: o aviso continua visível quando o jogador abre o Guia
  const hk = config?.hotkeys || {};
  // Chat macros: só funcionam depois que o jogador escolhe uma tecla.
  const bindFn = (accel, fn) => {
    if (accel) tryRegister(accel, fn);
  };
  bindFn(hk.hideout, () => void sendChatCommand('/hideout'));
  if (config?.window?.escMenu !== false) bindFn('Escape', onEscHotkey);
  bindFn(hk.macroMenu, () => (macroState.visible ? closeMacroMenu() : openMacroMenu()));
  bindFn(hk.regexMenu, () => (regexState.visible ? closeRegexMenu() : openRegexMenu()));
  if (config?.price?.enabled !== false) {
    if (hk.priceLocked && hk.priceLocked === hk.priceCheck) dlog('atalhos de preço iguais: só o primeiro vale', { key: hk.priceLocked });
    bindFn(hk.priceLocked, () => startPriceCheck(true));
    bindFn(hk.priceCheck, () => startPriceCheck(false));
  }
  const bind = (accel, cmd) => {
    if (accel) tryRegister(accel, () => send(mainWin, 'hud:command', cmd));
  };
  bind(hk.prev, { type: 'prev' });
  bind(hk.next, { type: 'next' });
  bind(hk.pause, { type: 'pause' });
  const omnikey = hk.omnikey ?? 'Capslock';
  if (omnikey && config?.itemInfo?.omnikey !== false) {
    const ok = tryRegister(omnikey, () => {
      // Só age com o PoE2 em primeiro plano: uma tecla do jogador = um Ctrl+Alt+C.
      const fg = foregroundInfo();
      dlog('omnikey', { poeFocused: fg.poeFocused, cls: fg.className });
      if (!fg.poeFocused) return;
      forceShowUntil = Date.now() + 1500;
      sendAdvancedCopy();
    });
    dlog('omnikey registrada', { key: omnikey, ok });
  }
  if (hk.toggleHud) {
    tryRegister(hk.toggleHud, () => {
      config.hud = { ...(config.hud || {}), enabled: config?.hud?.enabled === false };
      configStore.write(config);
      send(mainWin, 'config:changed', config);
      lastEnvKey = '';
      pollEnv();
    });
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

/** Liga/desliga o servidor do OBS conforme Configurações → Transmissão (OBS). */
function syncObsServer(prev) {
  const c = config?.obs;
  const want = !!(c?.enabled && c?.key);
  const port = Number(c?.port) || 47631;
  if (!obs) return;
  if (!want) {
    obs.stop();
    stopObsMirror();
    return;
  }
  if (!obs.running || obs.port !== port || prev?.obs?.key !== c.key || obs.error) obs.start(port);
  startObsMirror();
}

/*
 * Espelho para o OBS: a cada 200 ms confere quais overlays estão visíveis e onde (HUD, timer, notas, popups,
 * macros). O conteúdo é desenhado pelo próprio OBS a partir dos mesmos dados: nenhuma imagem é gerada.
 */
let obsTimer = null;
const obsPrev = new Map();

let obsAppView = false;
const obsPushAt = {};
/** Janela de overlay sendo arrastada/redimensionada: o OBS acompanha a posição na hora (~60 vezes por segundo), não a cada 200 ms. */
function obsPushOverlay(name) {
  if (!obs?.running || !obs.hasClients) return;
  const ent = OBS_OVERLAYS.find((o) => o[0] === name);
  const win = ent && ent[1]();
  if (!win || win.isDestroyed() || (name === 'main' && !obsAppView)) return;
  const now = Date.now();
  if (now - (obsPushAt[name] || 0) < 16) return;
  obsPushAt[name] = now;
  const d = screen.getPrimaryDisplay().bounds;
  const b = win.getBounds();
  const rect = { x: b.x - d.x, y: b.y - d.y, w: b.width, h: b.height };
  const zoom = win.webContents.getZoomFactor();
  obs.setLayer(name, null, rect, ent[2], { live: true, zoom, route: ent[3] });
  obsPrev.set(name, JSON.stringify(rect) + '|' + zoom);
}
const obsPushMain = () => obsPushOverlay('main');

/** Cursor do Windows sobre o app espelhado: posição real do mouse (não a gravada), enviada só enquanto o app está aberto. */
let obsCursorTimer = null;
let obsCursorLast = '';
function obsCursorTick() {
  if (!obs?.running || !obs.hasClients || !obsAppView || !mainWin || mainWin.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const b = mainWin.getBounds();
  const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  const down = inside && isKeyDown(0x01);
  const fx = Math.round(((p.x - b.x) / b.width) * 10000) / 10000;
  const fy = Math.round(((p.y - b.y) / b.height) * 10000) / 10000;
  const key = inside + '|' + fx + '|' + fy + '|' + down;
  if (key === obsCursorLast) return;
  obsCursorLast = key;
  obs.publishCursor({ i: inside, x: fx, y: fy, d: down });
}
function obsCursor(on) {
  if (on && !obsCursorTimer) obsCursorTimer = setInterval(obsCursorTick, 16);
  else if (!on && obsCursorTimer) {
    clearInterval(obsCursorTimer);
    obsCursorTimer = null;
    obsCursorLast = '';
  }
}
/** Overlays espelhados no OBS: [nome, janela, camada, rota da página que o OBS desenha]. O app principal NÃO é espelhado. */
const OBS_OVERLAYS = [
  ['hud', () => hudWin, 1, 'hud'],
  ['alarm', () => widgetWins.alarm, 3, 'widget/alarm'],
  ['note', () => widgetWins.note, 3, 'widget/note'],
  ['item', () => itemWin, 4, 'item'],
  ['macros', () => macroWin, 5, 'macros'],
  ['regex', () => regexWin, 6, 'regex-quick'],
  ['main', () => mainWin, 2, 'app'],
];

function startObsMirror() {
  if (!obsTimer) obsTimer = setInterval(obsMirrorTick, 200);
}

function stopObsMirror() {
  obsCursor(false);
  if (obsAppView) {
    obsAppView = false;
    send(mainWin, 'obs:app-view', false);
  }
  if (obsTimer) clearInterval(obsTimer);
  obsTimer = null;
  obsPrev.clear();
}

/** Só posição, tamanho e visibilidade: o conteúdo de cada overlay o próprio OBS desenha (sem captura de imagem). */
function obsMirrorTick() {
  if (!obs?.running) return;
  try {
    const d = screen.getPrimaryDisplay().bounds;
    if (obs.hasClients) obs.setScreen(d.width, d.height);
    // O app grande só aparece no OBS quando está aberto por cima do jogo (ESC); aí a janela grava o próprio DOM.
    const appWanted = !!obs.hasClients && overGame && !!mainWin && !mainWin.isDestroyed() && mainWin.isVisible() && !mainWin.isMinimized();
    if (appWanted !== obsAppView) {
      obsAppView = appWanted;
      obsCursor(appWanted);
      dlog('obs-app', { ligado: appWanted });
      send(mainWin, 'obs:app-view', appWanted);
    }
    for (const [name, get, z, route] of OBS_OVERLAYS) {
      const win = get();
      if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || (name === 'main' && !overGame)) {
        obs.hideLayer(name);
        obsPrev.delete(name);
        continue;
      }
      if (!obs.hasClients) continue;
      const b = win.getBounds();
      const rect = { x: b.x - d.x, y: b.y - d.y, w: b.width, h: b.height };
      const zoom = win.webContents.getZoomFactor();
      const key = JSON.stringify(rect) + '|' + zoom;
      if (obsPrev.get(name) === key) continue;
      obs.setLayer(name, null, rect, z, { live: true, zoom, route });
      obsPrev.set(name, key);
    }
  } catch (err) {
    dlog('obs-mirror', { error: String(err?.message || err).slice(0, 120) });
  }
}

function registerIpc() {
  ipcMain.handle('config:get', () => config);
  ipcMain.handle('config:set', (e, next) => {
    const prev = config;
    // Só aceita objeto simples (um null ou texto vindo de um bug da tela não pode apagar os ajustes).
    if (!next || typeof next !== 'object' || Array.isArray(next)) return false;
    // A posição do HUD é gravada aqui (ao soltar o arrasto) e a tela não recebe essa mudança: sem isto, o próximo ajuste feito
    // na tela devolvia a posição antiga e o HUD voltava ao lugar anterior na próxima abertura.
    if (prev?.hud?.pos && next.hud && typeof next.hud === 'object') {
      next.hud = { ...next.hud, pos: prev.hud.pos, posH: prev.hud.posH, posV: prev.hud.posV };
    }
    config = next;
    configStore.write(config);
    if (prev?.ui?.lang !== config?.ui?.lang) applyLang();
    if (prev?.log?.file !== config?.log?.file || prev?.log?.character !== config?.log?.character) startWatcher();
    if (JSON.stringify(prev?.hotkeys) !== JSON.stringify(config?.hotkeys) || prev?.itemInfo?.omnikey !== config?.itemInfo?.omnikey || prev?.price?.enabled !== config?.price?.enabled) registerHotkeys();
    startClipboardWatch();
    if (prev?.hud?.scale !== config?.hud?.scale) {
      for (const w of [hudWin, itemWin, macroWin, regexWin, priceWin, priceTipWin]) applyZoom(w);
      if (hudWin) {
        const b = hudWin.getBounds();
        const size = hudSize();
        hudWin.setBounds({ x: b.x, y: b.y + b.height - size.height, ...size });
        saveHudPosition();
      }
    }
    syncObsServer(prev);
    if (prev?.ui?.appScale !== config?.ui?.appScale && mainWin && !mainWin.isDestroyed()) mainWin.webContents.setZoomFactor(appZoom());
    applyHudLock();
    lastEnvKey = '';
    pollEnv();
    for (const w of [mainWin, hudWin, itemWin, macroWin, priceWin]) if (w && !w.isDestroyed() && w.webContents !== e.sender) send(w, 'config:changed', config);
    return true;
  });

  ipcMain.handle('state:get', () => stateStore.read());
  ipcMain.handle('state:set', (_e, data) => {
    stateStore.write(data);
    return true;
  });

  ipcMain.handle('log:status', () => ({ file: watcher.file }));
  ipcMain.handle('log:restart', () => {
    startWatcher();
    return { file: watcher.file };
  });
  ipcMain.handle('log:candidates', () => findClientLogs());
  ipcMain.handle('log:pick', async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: tr('Selecione o Client.txt do Path of Exile 2', 'Select the Path of Exile 2 Client.txt'),
      filters: [{ name: tr('Log do PoE', 'PoE log'), extensions: ['txt'] }],
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('clipboard:write', async (_e, text) => {
    await clipboard.writeText(String(text ?? ''));
    return true;
  });

  ipcMain.handle('csv:save', (_e, { fileName, content }) => {
    const dir = exportsDir();
    fs.mkdirSync(dir, { recursive: true });
    let safe = String(fileName || 'campanhas-poe2.csv').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '');
    if (!safe || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(safe)) safe = 'campanhas-poe2.csv';
    const file = path.join(dir, safe);
    if (path.dirname(file) !== dir) throw new Error('nome de arquivo invalido');
    fs.writeFileSync(file, '\ufeff' + String(content ?? ''), 'utf8'); // BOM para o Excel abrir em UTF-8
    return file;
  });
  ipcMain.handle('shell:openExports', () => {
    fs.mkdirSync(exportsDir(), { recursive: true });
    return shell.openPath(exportsDir());
  });
  ipcMain.handle('shell:openExternal', (_e, url) => {
    if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
    return true;
  });

  ipcMain.on('item:size', (_e, height) => {
    // A janela mede em px de CSS; com zoom, o tamanho real é maior.
    itemState.height = Math.max(60, Math.min(1600, Math.round((Number(height) || 300) * itemZoom())));
    if (itemState.visible) placeItemWindow();
  });
  ipcMain.on('item:hide', () => hideItem());
  // Botão "Craft of Exile": abre o site já com o item importado (parâmetro eimport, texto copiado do jogo).
  // Só roda por clique do jogador; o texto do item vai para o navegador e dali para o craftofexile.com.
  ipcMain.on('item:craft', (_e, text) => openCraftOfExile(String(text ?? '')));
  ipcMain.on('price:size', (_e, height) => {
    priceState.height = Math.max(120, Math.min(1600, Math.round((Number(height) || 400) * priceZoom())));
    if (priceState.visible) placePriceWindow();
  });
  ipcMain.on('price:close', () => hidePrice());
  // Prévia do anúncio sob o mouse: item = objeto simples; null = mouse saiu da linha.
  ipcMain.on('price:tip', (_e, item, rowTop) => {
    if (!priceTipWin || priceTipWin.isDestroyed() || !priceState.visible) return;
    if (!item || typeof item !== 'object') {
      if (priceTip.hideTimer) clearTimeout(priceTip.hideTimer);
      priceTip.hideTimer = setTimeout(hidePriceTip, 80);
      return;
    }
    if (priceTip.hideTimer) clearTimeout(priceTip.hideTimer);
    priceTip.hideTimer = null;
    priceTip.rowTop = Math.max(0, Number(rowTop) || 0) * priceZoom();
    send(priceTipWin, 'price:tip', item);
    placePriceTip();
    if (!priceTip.shown) {
      priceTip.shown = true;
      priceTipWin.showInactive();
    }
  });
  ipcMain.on('price:tip-size', (_e, height) => {
    priceTip.height = Math.max(60, Math.min(1400, Math.round(Number(height) || 200)));
    if (priceTip.shown) placePriceTip();
  });
  ipcMain.on('price:focus', () => {
    // Só quando o jogador clica num campo de número: a janela fica focável para receber o teclado.
    if (!priceWin || priceWin.isDestroyed() || !priceState.visible) return;
    priceState.engaged = true;
    if (!priceWin.isFocused()) priceState.prevFg = foregroundHandle();
    priceWin.setFocusable(true);
    priceWin.focus();
  });
  ipcMain.on('price:blur', () => {
    if (!priceWin || priceWin.isDestroyed()) return;
    priceWin.blur();
    priceWin.setFocusable(false);
    // Devolve o foco ao jogo, senão os atalhos só voltam depois de um clique nele.
    if (priceState.prevFg) restoreForeground(priceState.prevFg);
    priceState.prevFg = null;
    priceState.guardUntil = Date.now() + 1500;
  });
  const priceCall = (fn) => async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      dlog('preço: erro', { msg: err.message, status: err.status, network: err.network, detail: err.detail });
      return { ok: false, error: String(err.message || err), retry: err.retry || 0 };
    }
  };
  ipcMain.handle('price:leagues', priceCall(() => trade.leagues()));
  ipcMain.handle('price:data', priceCall(() => trade.data()));
  ipcMain.handle('price:stats-pt', priceCall(() => trade.statsPt()));
  ipcMain.handle('price:search', priceCall((league, query) => trade.search(String(league), query)));
  ipcMain.handle('price:fetch', priceCall((ids, queryId) => trade.fetchListings(ids, String(queryId))));
  ipcMain.handle('price:exchange', priceCall((league, query) => trade.exchange(String(league), query)));
  ipcMain.handle('price:ninja', priceCall((league, type) => trade.ninja(String(league), String(type))));
  ipcMain.handle('channel:get', () => channel?.status ?? null);
  ipcMain.handle('channel:refresh', () => channel?.check());
  ipcMain.handle('update:get', () => updater?.status ?? null);
  ipcMain.handle('update:check', () => updater?.check());
  ipcMain.handle('update:install', () => updater?.install());
  ipcMain.on('macros:run', (_e, index) => void runMacro(Number(index)));
  ipcMain.on('macros:close', () => closeMacroMenu());
  ipcMain.on('regex:pick', (_e, id, variant) => pickRegex(id, variant));
  ipcMain.on('regex:close', () => closeRegexMenu());
  ipcMain.on('regex:size', (_e, height) => {
    regexState.height = Math.max(80, Math.min(900, Math.ceil(Number(height) || 400)));
    if (regexWin && regexState.visible) placeRegexWindow();
  });
  ipcMain.on('macros:size', (_e, height) => {
    macroState.height = Math.max(60, Math.min(1200, Math.round((Number(height) || 300) * overlayZoom())));
    if (macroState.visible) placeMacroWindow();
  });
  ipcMain.on('item:interactive', (_e, on) => {
    if (itemWin) itemWin.setIgnoreMouseEvents(!on, { forward: true });
  });

  // Relay entre a janela principal (dona do estado) e o HUD.
  registerWidgetIpc();
  ipcMain.on('hud:state', (_e, snapshot) => {
    send(hudWin, 'hud:state', snapshot);
  });
  ipcMain.on('obs:app-event', (_e, payload) => {
    if (obs?.running && payload && typeof payload === 'object') obs.publishApp(String(payload.base || ''), payload.event);
  });
  ipcMain.handle('obs:status', () => ({ running: !!obs?.running, port: obs?.port || 0, error: obs?.error || '' }));
  ipcMain.on('hud:ready', () => {
    send(mainWin, 'hud:request-state', null);
  });
  ipcMain.on('hud:command', (_e, cmd) => {
    dlog('hud-clique', { tipo: String(cmd?.type || '') });
    if (cmd?.type === 'openRoute' && mainWin) showMainOverGame();
    send(mainWin, 'hud:command', cmd);
  });
  ipcMain.on('hud:rects', (_e, rects) => {
    hudRects = (Array.isArray(rects) ? rects : [])
      .slice(0, 20)
      .map((r) => ({ x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Number(r?.w) || 0, h: Number(r?.h) || 0 }));
  });
  ipcMain.on('hud:reset-position', () => {
    if (!hudWin) return;
    const p = defaultHudPosition();
    hudWin.setBounds({ ...p, ...hudSize() });
    saveHudPosition();
  });
  // Arrastar pela alça: o HUD segue o cursor até o botão ser solto.
  function endHudDrag() {
    if (!dragTimer) return;
    clearInterval(dragTimer);
    dragTimer = null;
    saveHudPosition();
  }
  ipcMain.on('hud:drag-start', () => {
    if (!hudWin) return;
    endHudDrag(); // um arrasto que ficou preso (soltar o botão fora da janela) nunca trava o HUD
    const cur = screen.getCursorScreenPoint();
    const [wx, wy] = hudWin.getPosition();
    const off = { x: cur.x - wx, y: cur.y - wy };
    hudWin.setIgnoreMouseEvents(false);
    hudHit = true;
    let lx = null;
    let ly = null;
    const t0 = Date.now();
    dragTimer = setInterval(() => {
      if (!hudWin) return endHudDrag();
      // Botão esquerdo solto (o evento pointerup pode se perder): termina o arrasto.
      if (Date.now() - t0 > 250 && !isKeyDown(0x01)) return endHudDrag();
      const p = screen.getCursorScreenPoint();
      const x = p.x - off.x;
      const y = p.y - off.y;
      if (x === lx && y === ly) return; // parado: nada a mover
      lx = x;
      ly = y;
      // setBounds com tamanho fixo: setPosition em monitores com escala (125%, 150%) faz a janela crescer.
      hudWin.setBounds({ x, y, ...hudSize() });
      obsPushOverlay('hud');
    }, 16);
  });
  ipcMain.on('hud:drag-end', () => endHudDrag());
}

/* ------------------------------------------------------------------ */
/* Ciclo de vida                                                       */
/* ------------------------------------------------------------------ */

app.on('second-instance', () => showMain());
app.on('before-quit', () => {
  quitting = true;
});

/**
 * Tela de abertura (electron/splash.cjs), numa janela transparente (só o estandarte e o brilho, sem fundo): assim que o app
 * inicia mostra o estandarte parado; quando a interface termina de carregar, a rosa-dos-ventos gira, o nome aparece, e tudo esmaece antes de
 * o app abrir. O app começa escondido na bandeja, então esta tela é o único sinal de que abriu. Trava de segurança: 15 s.
 */
let splashWin = null;
let splashAt = 0;
let splashShown = false;
let splashFinishWanted = false;
const SPLASH_HOLD_MS = 600; // o estandarte parado fica pelo menos isto na tela antes de a animação do nome começar
const SPLASH_PLAY_MS = 2200; // duração da animação do nome
function showSplash() {
  if (process.env.GDE_SNAPSHOT_DIR) return;
  try {
    splashWin = new BrowserWindow({
      width: 520, height: 330, frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true, alwaysOnTop: true,
      show: false, focusable: false, backgroundColor: '#00000000', center: true, hasShadow: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    splashWin.once('ready-to-show', () => {
      if (!splashWin || splashWin.isDestroyed()) return;
      splashWin.showInactive();
      splashShown = true;
      splashAt = Date.now();
      if (splashFinishWanted) finishSplash();
    });
    void splashWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(splashHtml()));
    setTimeout(closeSplash, 15000);
  } catch {
    splashWin = null;
  }
}
/** A interface carregou: toca a animação do nome, esmaece e fecha. */
function finishSplash() {
  if (!splashWin || splashWin.isDestroyed()) return;
  if (!splashShown) {
    splashFinishWanted = true; // a interface carregou antes de a tela aparecer: espera ela aparecer
    return;
  }
  splashFinishWanted = false;
  const wait = Math.max(0, SPLASH_HOLD_MS - (Date.now() - splashAt));
  setTimeout(() => {
    if (!splashWin || splashWin.isDestroyed()) return;
    void splashWin.webContents.executeJavaScript("document.body.classList.add('go')").catch(() => undefined);
    setTimeout(() => {
      if (!splashWin || splashWin.isDestroyed()) return;
      void splashWin.webContents.executeJavaScript("document.body.classList.add('out')").catch(() => undefined);
      setTimeout(closeSplash, 340);
    }, SPLASH_PLAY_MS);
  }, wait);
}
function closeSplash() {
  if (splashWin && !splashWin.isDestroyed()) splashWin.destroy();
  splashWin = null;
}

app.whenReady().then(() => {
  showSplash();
  const dataDir = app.getPath('userData');
  configStore = new JsonStore(dataDir, 'config');
  stateStore = new JsonStore(dataDir, 'state');
  widgetStore = new JsonStore(dataDir, 'widgets');
  widgetPos = widgetStore.read() || {};
  config = configStore.read() || {};
  applyLang();
  dlog('inicio', { version: app.getVersion(), focus: foregroundInfo().available });

  watcher = new LogWatcher((ev) => {
    if (ev.type === 'area') {
      game.hasArea = true;
      game.atLogin = false;
      game.campaign = isCampaignArea(ev.areaId);
    } else if (ev.type === 'login') {
      game.atLogin = true;
    } else if (ev.type === 'status' && !ev.ok) {
      game.hasArea = false;
    }
    send(mainWin, 'log:event', ev);
    lastEnvKey = '';
  });

  registerIpc();
  registerOverlayProtocol();
  if (buildModule) {
    try {
      buildApi = buildModule.iniciarBuild({
        app,
        ipcMain,
        dialog,
        net,
        raiz: path.join(__dirname, '..'),
        clientTxtDoApp: () => watcher?.file || null,
        enviar: (canal, dados) => send(mainWin, canal, dados),
        tr,
      });
    } catch (err) {
      dlog('build:falha-ao-iniciar', { erro: String(err?.message || err) });
    }
  }
  createMainWindow();
  createTray();
  createHudWindow();
  trade = new TradeClient(dlog);
  // Aquece o cache (dados do site e liga) para a primeira checagem ser rápida.
  if (config?.price?.enabled !== false) setTimeout(() => void trade.warmUp(config?.price?.league || '', config?.ui?.gameNames === 'pt'), 4000);
  registerHotkeys();

  // Atualizador: confere a última Release do GitHub ao abrir e a cada 6 horas.
  updater = new Updater((st) => send(mainWin, 'update:status', st), dlog);
  // Fork pessoal: o atualizador baixa a versão oficial (sem a aba Build), então só confere se o jogador ligar.
  const autoCheck = () => {
    if (config?.updates?.autoCheck === true) void updater.check();
  };
  setTimeout(autoCheck, 8000);
  updateTimer = setInterval(autoCheck, 6 * 60 * 60 * 1000);
  // Selo da live no rodapé (sempre visível): só lê um JSON público do GitHub.
  channel = new ChannelWatcher((st) => send(mainWin, 'channel:status', st), dlog, () => true);
  channel.start();
  // Fonte de Navegador do OBS: servidor local só em 127.0.0.1, desligado por padrão.
  obs = new ObsServer(() => config, dlog);
  obs.rendererDir = RENDERER_DIR;
  // Cliente novo no OBS com o app aberto: pede um quadro completo da página (os eventos seguintes são só mudanças).
  obs.onConnect = () => {
    if (obsAppView) send(mainWin, 'obs:app-snapshot', null);
  };
  syncObsServer(null);
  startClipboardWatch();

  // A leitura do log começa quando a interface chama `log:restart` (pronta para receber eventos).
  envTimer = setInterval(pollEnv, 1000);
  // O foco do jogo é conferido a cada 150 ms para os atalhos valerem logo que o jogo ganha o foco.
  focusTimer = setInterval(() => syncHotkeys(), 250);


  // Apenas para desenvolvimento: captura as duas janelas em PNG e fecha (GDE_SNAPSHOT_DIR=pasta).
  if (process.env.GDE_SNAPSHOT_DIR) {
    setTimeout(async () => {
      const dir = process.env.GDE_SNAPSHOT_DIR;
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ hudVisible: hudWin?.isVisible(), game, hudBounds: hudWin?.getBounds() }));
      if (process.env.GDE_SNAPSHOT_ITEM) {
        showItem(fs.readFileSync(process.env.GDE_SNAPSHOT_ITEM, 'utf8'));
        await new Promise((r) => setTimeout(r, 2500));
      }
      if (process.env.GDE_SNAPSHOT_PRICE) {
        showPrice(fs.readFileSync(process.env.GDE_SNAPSHOT_PRICE, 'utf8'), true);
        await new Promise((r) => setTimeout(r, Number(process.env.GDE_SNAPSHOT_PRICE_WAIT || 9000)));
      }
      if (process.env.GDE_SNAPSHOT_TIP && priceWin) {
        // Teste visual da prévia do anúncio: simula o mouse numa linha da lista.
        const tip = fs.readFileSync(process.env.GDE_SNAPSHOT_TIP, 'utf8');
        await priceWin.webContents.executeJavaScript(`window.exilado.price.tip(${tip}, 260)`);
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (process.env.GDE_SNAPSHOT_MACROS) {
        if (!macroWin) createMacroWindow();
        await whenOverlayReady(macroWin, '.menu');
        macroState.visible = true;
        send(macroWin, 'macros:show', macroItems());
        placeMacroWindow();
        macroWin.showInactive();
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (process.env.GDE_SNAPSHOT_REGEX) {
        // Teste visual do menu rápido de regex (GDE_SNAPSHOT_REGEX=list|sub).
        if (!regexWin) createRegexWindow();
        await whenOverlayReady(regexWin, '.menu');
        regexState.visible = true;
        regexWin.setSize(regexWidth(), 420);
        applyZoom(regexWin);
        send(regexWin, 'regex:show', { items: regexItems(), last: null });
        if (process.env.GDE_SNAPSHOT_REGEX === 'sub') {
          await new Promise((r) => setTimeout(r, 600));
          send(regexWin, 'regex:key', '2');
        }
        regexWin.setPosition(200, 200);
        regexWin.showInactive();
        await new Promise((r) => setTimeout(r, 1500));
      }
      for (const [name, win] of [['main', mainWin], ['hud', hudWin], ['item', itemWin], ['macros', macroWin], ['regex', regexWin], ['price', priceWin], ['price-tip', priceTipWin]]) {
        if (!win) continue;
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG());
        } catch (err) {
          fs.writeFileSync(path.join(dir, name + '.err.txt'), String(err));
        }
      }
      for (const route of (process.env.GDE_SNAPSHOT_ROUTES || '').split(',').filter(Boolean)) {
        await mainWin.webContents.executeJavaScript(`location.hash = '#/${route}'`);
        await new Promise((r) => setTimeout(r, 1500));
        const img = await mainWin.webContents.capturePage();
        fs.writeFileSync(path.join(dir, 'main-' + route.replace(/[^a-z0-9]+/gi, '-') + '.png'), img.toPNG());
      }
      app.quit();
    }, Number(process.env.GDE_SNAPSHOT_DELAY || 5000));
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (envTimer) clearInterval(envTimer);
  if (focusTimer) clearInterval(focusTimer);
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  if (clipTimer) clearInterval(clipTimer);
  if (updateTimer) clearInterval(updateTimer);
  channel?.stop();
  obs?.stop();
  stopObsMirror();
  if (escTimer) clearInterval(escTimer);
  watcher?.stop();
});

app.on('window-all-closed', () => app.quit());
