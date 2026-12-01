'use strict';
const { contextBridge, ipcRenderer } = require('electron');

function on(channel) {
  return (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  };
}

contextBridge.exposeInMainWorld('exilado', {
  isElectron: true,
  // Aba Build (electron-src/build.ts).
  build: {
    listar: () => ipcRenderer.invoke('build:listar'),
    importar: (entrada) => ipcRenderer.invoke('build:importar', entrada),
    abrir: (id) => ipcRenderer.invoke('build:abrir', id),
    reimportar: (id) => ipcRenderer.invoke('build:reimportar', id),
    renomear: (id, nome) => ipcRenderer.invoke('build:renomear', id, nome),
    remover: (id) => ipcRenderer.invoke('build:remover', id),
    mudarFase: (id, titulo, fase) => ipcRenderer.invoke('build:mudar-fase', id, titulo, fase),
    versaoDoPob: () => ipcRenderer.invoke('build:versao-do-pob'),
    estado: () => ipcRenderer.invoke('build:estado'),
    seguir: (id) => ipcRenderer.invoke('build:seguir', id),
    escolherEtapa: (titulo) => ipcRenderer.invoke('build:escolher-etapa', titulo),
    escolherPersonagem: (caminho) => ipcRenderer.invoke('build:escolher-personagem', caminho),
    escolherPastaDoPob: () => ipcRenderer.invoke('build:escolher-pasta-do-pob'),
    onEstado: on('build:acompanhamento'),
  },
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    set: (cfg) => ipcRenderer.invoke('config:set', cfg),
    onChanged: on('config:changed'),
  },
  state: {
    get: () => ipcRenderer.invoke('state:get'),
    set: (data) => ipcRenderer.invoke('state:set', data),
  },
  log: {
    onEvent: on('log:event'),
    status: () => ipcRenderer.invoke('log:status'),
    restart: () => ipcRenderer.invoke('log:restart'),
    candidates: () => ipcRenderer.invoke('log:candidates'),
    pick: () => ipcRenderer.invoke('log:pick'),
  },
  env: { onUpdate: on('env:update') },
  clipboard: { write: (text) => ipcRenderer.invoke('clipboard:write', text) },
  files: {
    saveCsv: (fileName, content) => ipcRenderer.invoke('csv:save', { fileName, content }),
    openExports: () => ipcRenderer.invoke('shell:openExports'),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  },
  channel: {
    get: () => ipcRenderer.invoke('channel:get'),
    refresh: () => ipcRenderer.invoke('channel:refresh'),
    onStatus: on('channel:status'),
  },
  obs: {
    status: () => ipcRenderer.invoke('obs:status'),
    onAppView: on('obs:app-view'),
    onAppSnapshot: on('obs:app-snapshot'),
    appEvent: (payload) => ipcRenderer.send('obs:app-event', payload),
  },
  update: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: on('update:status'),
  },
  macros: {
    onShow: on('macros:show'),
    run: (i) => ipcRenderer.send('macros:run', i),
    close: () => ipcRenderer.send('macros:close'),
    size: (h) => ipcRenderer.send('macros:size', h),
  },
  regex: {
    onShow: on('regex:show'),
    onKey: on('regex:key'),
    pick: (id, variant) => ipcRenderer.send('regex:pick', id, variant),
    close: () => ipcRenderer.send('regex:close'),
    size: (h) => ipcRenderer.send('regex:size', h),
  },
  item: {
    onShow: on('item:show'),
    size: (h) => ipcRenderer.send('item:size', h),
    hide: () => ipcRenderer.send('item:hide'),
    interactive: (on) => ipcRenderer.send('item:interactive', !!on),
    craftOfExile: (text) => ipcRenderer.send('item:craft', String(text ?? '')),
  },
  price: {
    onShow: on('price:show'),
    size: (h) => ipcRenderer.send('price:size', h),
    close: () => ipcRenderer.send('price:close'),
    tip: (item, rowTop) => ipcRenderer.send('price:tip', item, rowTop),
    onTip: on('price:tip'),
    tipSize: (h) => ipcRenderer.send('price:tip-size', h),
    focus: () => ipcRenderer.send('price:focus'),
    blur: () => ipcRenderer.send('price:blur'),
    leagues: () => ipcRenderer.invoke('price:leagues'),
    data: () => ipcRenderer.invoke('price:data'),
    statsPt: () => ipcRenderer.invoke('price:stats-pt'),
    search: (league, query) => ipcRenderer.invoke('price:search', league, query),
    fetch: (ids, queryId) => ipcRenderer.invoke('price:fetch', ids, queryId),
    exchange: (league, query) => ipcRenderer.invoke('price:exchange', league, query),
    ninja: (league, type) => ipcRenderer.invoke('price:ninja', league, type),
  },
  widgets: {
    sendState: (s) => ipcRenderer.send('widgets:state', s),
    onState: on('widgets:state'),
    ready: () => ipcRenderer.send('widgets:ready'),
    onRequestState: on('widgets:request-state'),
    command: (cmd) => ipcRenderer.send('widgets:command', cmd),
    onCommand: on('widgets:command'),
    size: (kind, h) => ipcRenderer.send('widget:size', kind, h),
    dragStart: (kind) => ipcRenderer.send('widget:drag-start', kind),
    dragEnd: (kind) => ipcRenderer.send('widget:drag-end', kind),
  },
  hud: {
    sendState: (snapshot) => ipcRenderer.send('hud:state', snapshot),
    onState: on('hud:state'),
    ready: () => ipcRenderer.send('hud:ready'),
    onRequestState: on('hud:request-state'),
    command: (cmd) => ipcRenderer.send('hud:command', cmd),
    onCommand: on('hud:command'),
    setRects: (rects) => ipcRenderer.send('hud:rects', rects),
    dragStart: () => ipcRenderer.send('hud:drag-start'),
    dragEnd: () => ipcRenderer.send('hud:drag-end'),
    resetPosition: () => ipcRenderer.send('hud:reset-position'),
  },
});
