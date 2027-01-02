'use strict';
// Anti-cheat: reads only Client.txt and the foreground window; no memory reads, injection or screen capture.
// Keys and clipboard reads only come from ONE player action with PoE2 focused.
const { app, protocol, globalShortcut, Menu, session } = require('electron');
// First: every IPC channel registered after this only answers the app's own pages.
require('./app/ipc-guard.cjs').install();
const path = require('node:path');
const fs = require('node:fs');
const { JsonStore } = require('./host-files/store.cjs');
const { openConfig } = require('./host-files/config-items.cjs');
const storeProblem = require('./host-files/store-problem.cjs');
const { foregroundInfo, watchForeground } = require('./app/win32.cjs');
const { TradeClient } = require('./trade/trade.cjs');
const { Updater } = require('./app/updater.cjs');
const { updateMode } = require('./app/update-mode.cjs');
const { notify } = require('./app/notify.cjs');
const { tr } = require('./app/lang.cjs');
const { ChannelWatcher } = require('./app/channel.cjs');
const shared = require('./app/shared.cjs');
const { dlog, logUrl } = require('./app/debug-log.cjs');
const { computerInfo } = require('./app/support-log.cjs');
const security = require('./app/security.cjs');
const { installQuitGuard } = require('./app/quit-guard.cjs');
const { limitPermissions } = require('./app/permissions.cjs');
const tradeCheck = require('./trade/trade-check-window.cjs');
const { RENDERER_DIR } = require('./app/constants.cjs');
const appIpc = require('./app/ipc.cjs');
const snapshot = require('./app/snapshot.cjs');
const logSession = require('./host-files/log-session.cjs');
const obsMirror = require('./server/obs-mirror.cjs');
const chat = require('./shortcuts/chat.cjs');
const clipboardWatch = require('./shortcuts/clipboard-watch.cjs');
const gameFocus = require('./shortcuts/game-focus.cjs');
const hotkeys = require('./shortcuts/hotkeys.cjs');
const pobIpc = require('./pob/pob-ipc.cjs');
const lootfilterIpc = require('./lootfilter/lootfilter-ipc.cjs');
const authorWindow = require('./lootfilter/author-window.cjs');
const tradeIpc = require('./trade/trade-ipc.cjs');
const tradeAuth = require('./trade/trade-auth.cjs');
const compareWindow = require('./windowing/compare-window.cjs');
const { dropCrashedWindows } = require('./windowing/crash-reload.cjs');
const hudWindow = require('./windowing/hud-window.cjs');
const itemWindow = require('./windowing/item-window.cjs');
const macroMenu = require('./windowing/macro-menu.cjs');
const mainWindow = require('./windowing/main-window.cjs');
const overlays = require('./windowing/overlays.cjs');
const overlayResize = require('./windowing/overlay-resize.cjs');
const priceTipWindow = require('./windowing/price-tip.cjs');
const priceWindow = require('./windowing/price-window.cjs');
const regexMenu = require('./windowing/regex-menu.cjs');
const layoutWindow = require('./windowing/layout-window.cjs');
const splashWindow = require('./windowing/splash-window.cjs');
const trayMenu = require('./windowing/tray.cjs');
const widgets = require('./windowing/widgets.cjs');
const { watchScreens } = require('./windowing/refit.cjs');

// Keep the blank lines between slots.
// --- slot: anoints ---
const anointsIpc = require('./anoints/anoints-ipc.cjs');

// --- slot: gems ---
const gemsWindow = require('./windowing/gems-window.cjs');

// --- slot: tree ---
const treeWindow = require('./windowing/tree-window.cjs');

// --- slot: stash ---
const stashWindow = require('./windowing/stash-window.cjs');

// --- slot: runes ---
const runesWindow = require('./windowing/runes-window.cjs');

// --- slot: follow ---
const followWindow = require('./windowing/follow-window.cjs');
const noticeWindow = require('./windowing/notice-window.cjs');
const followIpc = require('./follow/follow-ipc.cjs');
const characterIpc = require('./character/character-ipc.cjs');
const followPages = require('./follow/page-window.cjs');

// --- slot: live ---
const tradeLiveIpc = require('./trade/trade-live-ipc.cjs');

// --- slot: castles ---
const castlesIpc = require('./castles/castles-ipc.cjs');

// --- slot: treq ---
const tradeRequestsIpc = require('./trade/trade-requests-ipc.cjs');

// --- slot: services ---
const servicesIpc = require('./services/services-ipc.cjs');
const contentIpc = require('./content/content-ipc.cjs');

// --- slot: patrimony ---
const patrimonyIpc = require('./patrimony/patrimony-ipc.cjs');
const sessionStashIpc = require('./patrimony/session-stash-ipc.cjs');
const stashSetupIpc = require('./patrimony/stash-setup-ipc.cjs');

// --- slot: whiteboard ---
const whiteboardWindow = require('./windowing/whiteboard-window.cjs');

// --- slot: rewards ---
const rewardsScan = require('./rewards-scan/rewards-scan.cjs');

// --- slot: discord ---
const discordIpc = require('./discord/discord-ipc.cjs');

// Test-only switches that loosen the focus and clipboard checks never apply to a release build.
if (app.isPackaged) security.stripTestEnv(process.env);

// Development/tests: separate data folder (does not touch the real settings).
if (process.env.GDE_USER_DATA) app.setPath('userData', process.env.GDE_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let updateTimer = null;
let envTimer = null;
let focusTimer = null;

// With the game maxing out the GPU, a large app window competing for it froze both.
try {
  const cfgFile = path.join(app.getPath('userData'), 'config.json');
  if (fs.existsSync(cfgFile) && JSON.parse(fs.readFileSync(cfgFile, 'utf8'))?.window?.disableGpu === true) app.disableHardwareAcceleration();
} catch {
  /* no config yet: keep using the graphics card */
}

// One process fewer (~55 MB).
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');

// Electron's default menu brings Ctrl+R, and a reload leaves the main window blank (its address no longer has the file name).
if (app.isPackaged) Menu.setApplicationMenu(null);

// codeCache: the overlays open about a third faster, without compiling the same scripts again on every load.
protocol.registerSchemesAsPrivileged([{ scheme: 'gde', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);

function registerIpc() {
  appIpc.registerAppIpc();
  logSession.registerLogIpc();
  itemWindow.registerItemIpc();
  compareWindow.registerCompareIpc();
  pobIpc.registerPobIpc();
  lootfilterIpc.registerLootfilterIpc();
  priceWindow.registerPriceIpc();
  priceTipWindow.registerPriceTipIpc();
  tradeIpc.registerTradeIpc();
  macroMenu.registerMacroIpc();
  regexMenu.registerRegexIpc();
  layoutWindow.registerLayoutIpc();
  overlayResize.registerResizeIpc();
  widgets.registerWidgetIpc();
  hudWindow.registerHudIpc();
  obsMirror.registerObsIpc();
  // --- slot: anoints ---
  anointsIpc.registerAnointsIpc();

  // --- slot: gems ---
  gemsWindow.registerGemsIpc();
  // Omnikey on a gem or an uncut gem: only taken with the feature on and a PoB2 build added (else the item popup opens).
  clipboardWatch.registerItemRoute('gem', gemsWindow.onGemCopied, gemsWindow.routeEnabled);
  clipboardWatch.registerItemRoute('uncutGem', gemsWindow.onUncutCopied, gemsWindow.routeEnabled);

  // --- slot: tree ---
  treeWindow.registerTreeIpc();

  // --- slot: stash ---
  stashWindow.registerStashIpc();

  // --- slot: runes ---
  runesWindow.registerRunesIpc();

  // --- slot: follow ---
  followIpc.registerFollowIpc();
  characterIpc.registerCharacterIpc();
  followWindow.registerFollowWindowIpc();
  noticeWindow.registerNoticeIpc();

  // --- slot: live ---
  tradeLiveIpc.registerTradeLiveIpc();

  // --- slot: castles ---
  castlesIpc.registerCastlesIpc();

  // --- slot: treq ---
  tradeRequestsIpc.registerTradeRequestsIpc();

  // --- slot: services ---
  servicesIpc.registerServicesIpc();

  // --- slot: content ---
  contentIpc.registerContentIpc();

  // --- slot: patrimony ---
  patrimonyIpc.registerPatrimonyIpc();
  sessionStashIpc.registerSessionStashIpc();
  stashSetupIpc.registerStashSetupIpc();

  // --- slot: whiteboard ---
  whiteboardWindow.registerWhiteboardIpc();

  // --- slot: rewards ---
  rewardsScan.registerRewardsIpc();

  // --- slot: discord ---
  discordIpc.registerDiscordIpc();
}

app.on('second-instance', () => mainWindow.showMain());

// No app window may leave the app's pages or open windows; the trade login window has its own rules.
const navRules = { packaged: app.isPackaged, rendererDir: RENDERER_DIR };
app.on('web-contents-created', (_e, wc) => {
  const guard = (ev, url) => {
    // These load outside sites, have no preload and keep their own navigation rules.
    if (tradeAuth.isLoginContents(wc) || tradeCheck.isCheckContents(wc) || followPages.isPageContents(wc) || authorWindow.isAuthorContents(wc) || servicesIpc.isLoginContents(wc)) return;
    if (security.isAllowedNavigation(url, navRules)) return;
    ev.preventDefault();
    dlog('navegação bloqueada', { url: logUrl(url) });
  };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

// Outside pages get nothing by themselves: no permission (the app's own pages get theirs in limitPermissions) and no download.
app.on('session-created', (ses) => {
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (e) => e.preventDefault());
});
// Without this, Electron answers a site that asks for a certificate with the first one in Windows (an e-CPF has the player's name and CPF).
app.on('select-client-certificate', (e, _wc, _url, _list, done) => {
  e.preventDefault();
  done();
});

// Notes, alarms and map history live in the page's own storage, which Chromium may keep in memory for a minute: a power cut would lose it.
const PAGE_STORAGE_MS = 10_000;
app.whenReady().then(() => setInterval(() => session.defaultSession.flushStorageData(), PAGE_STORAGE_MS).unref());

installQuitGuard(app, () => shared.quitting);
dropCrashedWindows(app);

// Electron does not wait for promises: what a chat message still has to put back on the clipboard holds the exit, once and briefly.
const GIVE_BACK_WAIT_MS = 500;
let heldForClipboard = false;
app.on('before-quit', (e) => {
  shared.quitting = true;
  shared.stateStore?.flush();
  shared.configStore?.flush();
  shared.trade?.limits.flush();
  void pobIpc.shutdownPobWorker();
  const writing = heldForClipboard ? null : chat.giveBackNow();
  if (!writing) return;
  heldForClipboard = true;
  e.preventDefault();
  void Promise.race([writing, new Promise((r) => setTimeout(r, GIVE_BACK_WAIT_MS))]).then(() => app.quit());
});

const loggedTickErrors = new Set();
/** Messages that change on every tick (with a number in them) stop being logged after this many. */
const MAX_TICK_ERRORS = 50;
function safeTick(name, fn) {
  return () => {
    try {
      fn();
    } catch (err) {
      const msg = String(err?.message || err);
      if (loggedTickErrors.has(name + msg) || loggedTickErrors.size >= MAX_TICK_ERRORS) return;
      loggedTickErrors.add(name + msg);
      dlog('erro no timer', { timer: name, msg, at: String(err?.stack || '').split(/\r?\n/)[1]?.trim() || '' });
    }
  };
}

// Last net for errors outside any try: logged (Electron would otherwise show an error dialog over the game).
process.on('uncaughtException', (err) => dlog('erro não tratado', { msg: String(err?.message || err), at: String(err?.stack || '').split(/\r?\n/)[1]?.trim() || '' }));
process.on('unhandledRejection', (err) => dlog('promessa rejeitada sem tratamento', { msg: String(err?.message || err) }));

const errorAt = (err) => String(err?.stack || '').split(/\r?\n/)[1]?.trim() || '';

// Chromium ends the whole app when the graphics process keeps dying. 'killed' is also how the app itself closes a helper.
app.on('child-process-gone', (_e, d) => {
  if (!shared.quitting && !['clean-exit', 'killed'].includes(d.reason)) dlog('processo do app caiu', { tipo: d.type, nome: d.name || '', motivo: d.reason, codigo: d.exitCode ?? null });
});

// One broken start step is logged and the next ones still run (hotkeys, timers, updater).
function safeStep(name, fn) {
  try {
    fn();
  } catch (err) {
    dlog('erro ao iniciar', { etapa: name, msg: String(err?.message || err), at: errorAt(err) });
  }
}

// The installer waits for this process to end, then opens the new version.
const LEAVE_FOR_UPDATE_MS = 400;

function installPendingUpdate() {
  const install = shared.updater.installOnStart();
  if (!install) return false;
  const body =
    install === 'started'
      ? tr('Instalando a versão nova. O app abre sozinho em instantes.', 'Installing the new version. The app opens by itself in a moment.')
      : tr('A versão nova ainda está sendo instalada. Abra o app de novo em instantes.', 'The new version is still being installed. Open the app again in a moment.');
  safeStep('updateNotice', () => notify({ title: 'Guia do Exilado', body }, () => undefined));
  // exit, not quit: nothing that the quit handlers stop has started yet.
  setTimeout(() => app.exit(0), LEAVE_FOR_UPDATE_MS);
  return true;
}

app.whenReady().then(async () => {
  // Config, IPC and the main window are what every later step builds on: a failure there still stops the start.
  splashWindow.showSplash();
  const dataDir = app.getPath('userData');
  shared.configStore = new JsonStore(dataDir, 'config', storeProblem.report);
  shared.stateStore = new JsonStore(dataDir, 'state', storeProblem.report);
  widgets.loadWidgetPositions(dataDir);
  shared.config = security.sanitizeStoredConfig(openConfig(shared.configStore));
  trayMenu.applyLang();
  storeProblem.ready();
  dlog('inicio', { version: app.getVersion(), focus: foregroundInfo().available, ...computerInfo(shared.config) });
  safeStep('newUpdater', () => (shared.updater = new Updater((st) => overlays.send(shared.mainWin, 'update:status', st), dlog, { mode: () => updateMode(shared.config) })));
  await shared.updater?.dropWithdrawn();
  let leaving = false;
  safeStep('pendingUpdate', () => (leaving = installPendingUpdate()));
  if (leaving) return;
  safeStep('permissions', () => limitPermissions(session.defaultSession));

  safeStep('logWatcher', () => logSession.createWatcher());

  registerIpc();
  overlays.registerOverlayProtocol();
  mainWindow.createMainWindow();
  safeStep('tray', () => trayMenu.createTray());
  safeStep('hud', () => hudWindow.createHudWindow());
  safeStep('screens', () => watchScreens());
  safeStep('pobWorker', () => pobIpc.initPobWorker());
  safeStep('trade', () => {
    shared.trade = new TradeClient(dlog);
    if (shared.config?.price?.enabled !== false) setTimeout(() => shared.trade.warmUp(shared.config?.price?.league || '', shared.config?.ui?.gameNames === 'pt').catch((err) => dlog('preço: aquecimento falhou', { msg: err.message })), 4000);
  });
  safeStep('hotkeys', () => hotkeys.registerHotkeys());
  // --- slot: castles ---
  safeStep('castles', () => castlesIpc.startCastles());

  safeStep('updater', () => {
    const tick = () => void shared.updater?.tick();
    setTimeout(tick, 8000);
    setTimeout(() => void shared.updater?.cleanTemp(), 30_000);
    updateTimer = setInterval(tick, 6 * 60 * 60 * 1000);
  });
  safeStep('channel', () => {
    shared.channel = new ChannelWatcher((st) => overlays.send(shared.mainWin, 'channel:status', st), dlog, () => true);
    shared.channel.start();
  });
  safeStep('obs', () => obsMirror.startObs());
  safeStep('clipboardWatch', () => clipboardWatch.startClipboardWatch());

  // Log reading starts when the UI calls `log:restart` (ready to receive events).
  safeStep('focusTimers', () => {
    envTimer = setInterval(safeTick('pollEnv', () => gameFocus.pollEnv()), 1000);
    focusTimer = setInterval(safeTick('syncHotkeys', () => gameFocus.syncHotkeys()), 250);
    // Instant foreground-change notice; the two timers above stay as a fallback.
    dlog('aviso de troca de janela', { ativo: watchForeground(safeTick('foreground', () => gameFocus.syncHotkeys())) });
  });

  if (process.env.GDE_SNAPSHOT_DIR) safeStep('snapshot', () => snapshot.runSnapshot());
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (envTimer) clearInterval(envTimer);
  if (focusTimer) clearInterval(focusTimer);
  clipboardWatch.stopClipboardWatch();
  if (updateTimer) clearInterval(updateTimer);
  shared.channel?.stop();
  shared.obs?.stop();
  obsMirror.stopObsMirror();
  tradeLiveIpc.stopTradeLive();
  castlesIpc.stopCastles();
  logSession.stopWatcher();
  rewardsScan.stopRewardsScan();
  discordIpc.stopDiscord();
  // Windows does not send this event when it shuts down: the install then waits for the next start.
  shared.updater?.installOnQuit();
  dlog('fim');
});

app.on('window-all-closed', () => app.quit());
