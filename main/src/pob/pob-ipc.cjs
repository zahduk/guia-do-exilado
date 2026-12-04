'use strict';
/**
 * PoB2 IPC handlers (ExileLens sidecar lifecycle, build evaluation, and official Trade upgrade search).
 */
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { PobWorker } = require('./pob-worker.cjs');
const shared = require('../app/shared.cjs');
const { tr } = require('../app/lang.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { foregroundInfo } = require('../app/win32.cjs');
const itemWindow = require('../windowing/item-window.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const overlays = require('../windowing/overlays.cjs');

function initPobWorker() {
  shared.pobWorker = new PobWorker(app.getPath('userData'), dlog, (st) => {
    overlays.send(shared.mainWin, 'pob:status', st);
  });
  return shared.pobWorker;
}

async function shutdownPobWorker() {
  if (shared.pobWorker) await shared.pobWorker.shutdown();
}

async function buildCurrencyRates(league) {
  try {
    const n = await shared.trade.ninja(String(league || ''), 'Currency');
    if (!n?.lines) return { divine: 1 };
    const rates = { divine: 1 };
    for (const [id, entry] of Object.entries(n.lines)) {
      if (typeof entry?.value === 'number' && entry.value > 0) rates[id] = entry.value;
    }
    return rates;
  } catch {
    return { divine: 1 };
  }
}

function registerPobIpc() {
  ipcMain.on('pob-trader:open-from-item', (_e, text) => {
    itemWindow.hideItem();
    if (!shared.mainWin || shared.mainWin.isDestroyed()) mainWindow.createMainWindow();
    if (shared.mainWin && !shared.mainWin.isDestroyed()) {
      if (foregroundInfo().poeFocused) mainWindow.showMainOverGame();
      else mainWindow.showMain();
      const payload = { raw: String(text ?? ''), at: Date.now() };
      if (shared.mainWin.webContents.isLoading()) {
        shared.mainWin.webContents.once('did-finish-load', () => overlays.send(shared.mainWin, 'pob-trader:open-from-item', payload));
      } else {
        overlays.send(shared.mainWin, 'pob-trader:open-from-item', payload);
      }
    }
  });

  ipcMain.handle('pob:status', () => shared.pobWorker?.getStatus() ?? { state: 'idle', running: false, pid: null, pobPath: '', buildPath: '', lastError: '' });
  ipcMain.handle('pob:discover', (_e, savedPath) => shared.pobWorker.discover(String(savedPath || '')));
  ipcMain.handle('pob:validate', (_e, pobPath) => shared.pobWorker.validate(String(pobPath || '')));
  ipcMain.handle('pob:pick-folder', async () => {
    const res = await dialog.showOpenDialog(shared.mainWin, {
      title: tr('Selecione a pasta do Path of Building (PoE2)', 'Select the Path of Building (PoE2) folder'),
      properties: ['openDirectory'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('pob:pick-xml', async () => {
    const res = await dialog.showOpenDialog(shared.mainWin, {
      title: tr('Selecione a build (.xml) do Path of Building 2', 'Select the Path of Building 2 build (.xml)'),
      filters: [{ name: tr('Build PoB2 (XML)', 'PoB2 Build (XML)'), extensions: ['xml'] }],
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('pob:import-code', (_e, input, profileId) => shared.pobWorker.importCode(String(input || ''), String(profileId || '')));
  ipcMain.handle('pob:load-build', (_e, opts) => shared.pobWorker.loadBuild(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob:list-presets', () => shared.pobWorker.listPresets());
  ipcMain.handle('pob:set-preset', (_e, opts) => shared.pobWorker.setPreset(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob:evaluate', (_e, opts) => shared.pobWorker.evaluateItem(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob:delete-xml', (_e, filePath) => shared.pobWorker.deleteManagedXml(String(filePath || '')));

  ipcMain.handle('pob-trader:meta', (_e, opts) => shared.pobWorker.traderGetMeta(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob-trader:detect-slot', (_e, opts) => shared.pobWorker.traderDetectSlot(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob-trader:slot-mods', (_e, opts) => shared.pobWorker.traderListSlotMods(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob-trader:generate-query', (_e, opts) => shared.pobWorker.traderGenerateQuery(opts && typeof opts === 'object' ? opts : {}));

  ipcMain.handle('pob-trader:search-upgrades', async (e, opts) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    const targetWin = BrowserWindow.fromWebContents(e.sender) || shared.mainWin;
    const emitProgress = (p) => {
      try {
        if (!e.sender.isDestroyed()) overlays.send(targetWin, 'pob-trader:progress', p);
      } catch {
        /* ignore */
      }
    };
    try {
      emitProgress({ stage: 'weights' });
      const genRes = await shared.pobWorker.traderGenerateQuery(o);
      if (!genRes.ok) return genRes;
      const gen = genRes.data;

      emitProgress({ stage: 'searching' });
      const league = String(o.league || 'Standard');
      const searchRes = await shared.trade.searchUpgradesPaginated({
        league,
        postBody: gen.post_body,
        anonymousPostBody: gen.anonymous_post_body,
        isWeapon: !!gen.is_weapon,
        fetchPages: Number(o.fetchPages) || 10,
        adjustWeight: o.adjustWeight !== false,
        onProgress: emitProgress,
      });

      const currencyRates = await buildCurrencyRates(league);
      emitProgress({ stage: 'evaluating', count: searchRes.items.length });

      const evalRes = await shared.pobWorker.traderEvaluateResults({
        buildPath: o.buildPath,
        pobPath: o.pobPath,
        context: o.context,
        itemSet: o.itemSet,
        treeSet: o.treeSet,
        loadout: o.loadout,
        slotName: gen.slot_name || o.slotName || 'Weapon 1',
        nodeId: o.nodeId,
        listings: searchRes.items,
        statWeights: o.statWeights,
        augmentBehaviour: o.augmentBehaviour || 'Copy Current',
        anointBehaviour: o.anointBehaviour || 'Copy Current',
        lastQuery: searchRes.finalQuery,
        league,
        isAnonymous: searchRes.usedAnonymousFallback,
        currencyRates,
        baselineItemRaw: o.baselineItemRaw || undefined,
      });
      if (!evalRes.ok) return evalRes;

      return {
        ok: true,
        data: {
          queryId: searchRes.queryId,
          total: searchRes.total,
          fetchedCount: searchRes.fetchedCount,
          league,
          fullTradeUrl: gen.full_trade_url || '',
          usedAnonymousFallback: !!searchRes.usedAnonymousFallback,
          sessionExpired: !!searchRes.sessionExpired,
          authenticated: !!searchRes.authenticated,
          isWeapon: !!gen.is_weapon,
          minWeight: gen.min_weight,
          currentStatDiff: gen.current_stat_diff,
          fullFilterCount: gen.full_filter_count,
          anonFilterCount: gen.anon_filter_count,
          modWeights: gen.mod_weights || [],
          equippedLabel: evalRes.data.equipped_label || '',
          evaluatedCount: evalRes.data.evaluated_count || 0,
          filteredOutCount: evalRes.data.filtered_out_count || 0,
          items: evalRes.data.items || [],
          currencyRates,
        },
      };
    } catch (err) {
      dlog('pob-trader search error', { msg: err?.message, status: err?.status, retry: err?.retry });
      return { ok: false, error: String(err?.message || err), code: 'TRADER_ERROR', retry: err?.retry || 0 };
    }
  });

  ipcMain.handle('pob-trader:evaluate-url', async (e, opts) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    const targetWin = BrowserWindow.fromWebContents(e.sender) || shared.mainWin;
    const emitProgress = (p) => {
      try {
        if (!e.sender.isDestroyed()) overlays.send(targetWin, 'pob-trader:progress', p);
      } catch {
        /* ignore */
      }
    };
    try {
      const parsedRes = await shared.pobWorker.traderParseUrl({
        buildPath: o.buildPath,
        pobPath: o.pobPath,
        url: String(o.url || ''),
      });
      if (!parsedRes.ok) return parsedRes;
      const parsed = parsedRes.data;
      const league = String(o.league || parsed.league || 'Standard');

      emitProgress({ stage: 'searching' });
      const searchRes = await shared.trade.searchUpgradesPaginated({
        league,
        postBody: parsed.post_body,
        anonymousPostBody: parsed.post_body,
        isWeapon: false,
        fetchPages: Number(o.fetchPages) || 10,
        adjustWeight: false,
        onProgress: emitProgress,
      });

      const currencyRates = await buildCurrencyRates(league);
      emitProgress({ stage: 'evaluating', count: searchRes.items.length });

      const evalRes = await shared.pobWorker.traderEvaluateResults({
        buildPath: o.buildPath,
        pobPath: o.pobPath,
        context: o.context,
        itemSet: o.itemSet,
        treeSet: o.treeSet,
        loadout: o.loadout,
        slotName: o.slotName || 'Weapon 1',
        nodeId: o.nodeId,
        listings: searchRes.items,
        statWeights: o.statWeights,
        augmentBehaviour: o.augmentBehaviour || 'Copy Current',
        anointBehaviour: o.anointBehaviour || 'Copy Current',
        lastQuery: searchRes.finalQuery,
        league,
        isAnonymous: searchRes.usedAnonymousFallback,
        currencyRates,
        baselineItemRaw: o.baselineItemRaw || undefined,
      });
      if (!evalRes.ok) return evalRes;

      return {
        ok: true,
        data: {
          queryId: searchRes.queryId,
          total: searchRes.total,
          fetchedCount: searchRes.fetchedCount,
          league,
          fullTradeUrl: String(o.url || ''),
          usedAnonymousFallback: !!searchRes.usedAnonymousFallback,
          sessionExpired: !!searchRes.sessionExpired,
          authenticated: !!searchRes.authenticated,
          isWeapon: false,
          minWeight: 0,
          currentStatDiff: 0,
          fullFilterCount: 0,
          anonFilterCount: 0,
          modWeights: [],
          equippedLabel: evalRes.data.equipped_label || '',
          evaluatedCount: evalRes.data.evaluated_count || 0,
          filteredOutCount: evalRes.data.filtered_out_count || 0,
          items: evalRes.data.items || [],
          currencyRates,
        },
      };
    } catch (err) {
      dlog('pob-trader url error', { msg: err?.message, status: err?.status, retry: err?.retry });
      return { ok: false, error: String(err?.message || err), code: 'TRADER_ERROR', retry: err?.retry || 0 };
    }
  });
}

Object.assign(exports, { initPobWorker, shutdownPobWorker, registerPobIpc });
