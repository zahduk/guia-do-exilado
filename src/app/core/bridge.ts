import type { EstadoDoAcompanhamento } from './build/acompanhamento/estado';
import type { ItemDaLista, ResultadoBuildSalva } from './build/build/builds-salvas';
import type { AppConfig, EnvInfo, HudSnapshot, LogEvent, PersistedState, WidgetCommand, WidgetKind, WidgetSnapshot } from './models';

type Unsub = () => void;

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'none' | 'downloading' | 'installing' | 'error';
  current: string;
  kind: 'installed' | 'portable' | 'dev';
  latest?: string;
  url?: string;
  notes?: string;
  progress?: number;
  error?: string;
  checkedAt?: number;
}

export interface ObsStatus {
  running: boolean;
  port: number;
  error: string;
}

export interface QuickRegexItem {
  id: string;
  name: string;
  variants: string[];
}

export interface QuickRegexPayload {
  items: QuickRegexItem[];
  last: string | null;
}

export interface HudCommand {
  type: 'prev' | 'next' | 'openRoute' | 'pause' | 'close';
}

/** Aba Build (electron-src/build.ts): builds importadas e o acompanhamento do personagem. */
export interface ExiladoBuildApi {
  listar(): Promise<ItemDaLista[]>;
  importar(entrada: string): Promise<ResultadoBuildSalva>;
  abrir(id: string): Promise<ResultadoBuildSalva>;
  reimportar(id: string): Promise<ResultadoBuildSalva>;
  renomear(id: string, nome: string): Promise<void>;
  remover(id: string): Promise<void>;
  mudarFase(id: string, titulo: string | null, fase: string): Promise<void>;
  versaoDoPob(): Promise<string | null>;
  estado(): Promise<EstadoDoAcompanhamento | null>;
  seguir(id: string | null): Promise<void>;
  /** Fixa a etapa (título do conjunto) da build seguida; null = seguir a fase do jogo. */
  escolherEtapa(titulo: string | null): Promise<void>;
  escolherPersonagem(caminho: string): Promise<void>;
  escolherPastaDoPob(): Promise<void>;
  onEstado(cb: (estado: EstadoDoAcompanhamento) => void): Unsub;
}

/** Resposta dos pedidos de preço (o processo principal nunca lança: devolve ok/erro). */
export type PriceReply<T> = { ok: true; data: T } | { ok: false; error: string; retry?: number };

export interface ExiladoPriceApi {
  onShow(cb: (p: { text: string; locked: boolean }) => void): Unsub;
  size(height: number): void;
  close(): void;
  /** Prévia do anúncio sob o mouse (null = saiu da linha); `rowTop` = topo da linha na janela de preço, em px. */
  tip(item: unknown | null, rowTop: number): void;
  onTip(cb: (item: unknown) => void): Unsub;
  tipSize(height: number): void;
  /** Pede o teclado para digitar num campo (a janela normalmente não rouba o foco do jogo). */
  focus(): void;
  blur(): void;
  leagues(): Promise<PriceReply<{ list: { id: string; text: string }[]; suggested: string }>>;
  data(): Promise<PriceReply<{ stats: unknown[]; items: unknown[]; static: unknown[] }>>;
  /** Modificadores do site em português (br), para traduzir itens de um cliente em português. */
  statsPt(): Promise<PriceReply<{ stats: unknown[]; items: unknown[]; static: unknown[] }>>;
  search(league: string, query: unknown): Promise<PriceReply<{ id: string; result: string[]; total: number; inexact: boolean }>>;
  fetch(ids: string[], queryId: string): Promise<PriceReply<unknown[]>>;
  exchange(league: string, query: unknown): Promise<PriceReply<{ id: string; total: number; result: unknown[] }>>;
  ninja(league: string, type: string): Promise<PriceReply<{ rates: Record<string, number>; primary: string; lines: Record<string, { name: string; value: number; change: number | null; volume: number | null; detailsId: string; image: string; spark: number[] }> } | null>>;
}

export interface ExiladoBridge {
  isElectron: boolean;
  config: {
    get(): Promise<Partial<AppConfig> | null>;
    set(cfg: AppConfig): Promise<boolean>;
    onChanged(cb: (cfg: Partial<AppConfig>) => void): Unsub;
  };
  state: { get(): Promise<PersistedState | null>; set(data: PersistedState): Promise<boolean> };
  log: {
    onEvent(cb: (ev: LogEvent) => void): Unsub;
    status(): Promise<{ file: string | null }>;
    restart(): Promise<{ file: string | null }>;
    candidates(): Promise<{ file: string; mtime: number; size: number }[]>;
    pick(): Promise<string | null>;
  };
  env: { onUpdate(cb: (env: EnvInfo) => void): Unsub };
  clipboard: { write(text: string): Promise<boolean> };
  files: {
    saveCsv(fileName: string, content: string): Promise<string>;
    openExports(): Promise<string>;
    openExternal(url: string): Promise<boolean>;
  };
  channel: {
    get(): Promise<ChannelStatus | null>;
    refresh(): Promise<ChannelStatus | null>;
    onStatus(cb: (s: ChannelStatus) => void): Unsub;
  };
  obs: {
    status(): Promise<ObsStatus>;
    /** O OBS quer ver o app aberto (ligado/desligado): a janela principal grava o próprio DOM só enquanto isso vale. */
    onAppView(cb: (on: boolean) => void): Unsub;
    onAppSnapshot(cb: () => void): Unsub;
    appEvent(payload: { base: string; event: unknown }): void;
  };
  update: {
    get(): Promise<UpdateStatus | null>;
    check(): Promise<UpdateStatus>;
    install(): Promise<void>;
    onStatus(cb: (s: UpdateStatus) => void): Unsub;
  };
  macros: {
    onShow(cb: (items: { label: string; command: string; icon?: string }[]) => void): Unsub;
    run(index: number): void;
    close(): void;
    size(height: number): void;
  };
  regex: {
    onShow(cb: (p: QuickRegexPayload) => void): Unsub;
    onKey(cb: (key: string) => void): Unsub;
    pick(id: string, variant: number): void;
    close(): void;
    size(height: number): void;
  };
  item: {
    onShow(cb: (text: string) => void): Unsub;
    size(height: number): void;
    hide(): void;
    interactive(on: boolean): void;
    /** Abre o Craft of Exile com o item (texto copiado do jogo) já importado. */
    craftOfExile(text: string): void;
  };
  price: ExiladoPriceApi;
  build: ExiladoBuildApi;
  widgets: {
    sendState(s: WidgetSnapshot): void;
    onState(cb: (s: WidgetSnapshot) => void): Unsub;
    ready(): void;
    onRequestState(cb: () => void): Unsub;
    command(cmd: WidgetCommand): void;
    onCommand(cb: (cmd: WidgetCommand) => void): Unsub;
    size(kind: WidgetKind, height: number): void;
    dragStart(kind: WidgetKind): void;
    dragEnd(kind: WidgetKind): void;
  };
  hud: {
    sendState(s: HudSnapshot): void;
    onState(cb: (s: HudSnapshot) => void): Unsub;
    ready(): void;
    onRequestState(cb: () => void): Unsub;
    command(cmd: HudCommand): void;
    onCommand(cb: (cmd: HudCommand) => void): Unsub;
    setRects(rects: { x: number; y: number; w: number; h: number }[]): void;
    dragStart(): void;
    dragEnd(): void;
    resetPosition(): void;
  };
}

/** Implementação de navegador (ng serve sem Electron) para desenvolver a interface. */
function browserFallback(): ExiladoBridge {
  const noop = () => () => {};
  const read = <T>(k: string): T | null => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null') as T;
    } catch {
      return null;
    }
  };
  const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
  return {
    isElectron: false,
    config: {
      get: async () => read('gde-config'),
      set: async (c) => (write('gde-config', c), true),
      onChanged: noop,
    },
    state: {
      get: async () => read('gde-state'),
      set: async (s) => (write('gde-state', s), true),
    },
    log: {
      onEvent: noop,
      status: async () => ({ file: null }),
      restart: async () => ({ file: null }),
      candidates: async () => [],
      pick: async () => null,
    },
    env: { onUpdate: noop },
    clipboard: { write: async (t) => (await navigator.clipboard?.writeText(t), true) },
    files: {
      saveCsv: async (name) => name,
      openExports: async () => '',
      openExternal: async (url) => (window.open(url, '_blank'), true),
    },
    channel: { get: async () => null, refresh: async () => null, onStatus: noop },
    obs: { status: async () => ({ running: false, port: 0, error: '' }), onAppView: noop, onAppSnapshot: noop, appEvent: () => {} },
    update: { get: async () => null, check: async () => ({ state: 'none', current: '0.0.0', kind: 'dev' }), install: async () => {}, onStatus: noop },
    macros: { onShow: noop, run: () => {}, close: () => {}, size: () => {} },
    regex: { onShow: noop, onKey: noop, pick: () => {}, close: () => {}, size: () => {} },
    item: { onShow: noop, size: () => {}, hide: () => {}, interactive: () => {}, craftOfExile: () => {} },
    price: {
      onShow: noop,
      size: () => {},
      close: () => {},
      tip: () => {},
      onTip: noop,
      tipSize: () => {},
      focus: () => {},
      blur: () => {},
      leagues: async () => ({ ok: false, error: 'Disponível só no aplicativo.' }),
      data: async () => ({ ok: false, error: 'Disponível só no aplicativo.' }),
      statsPt: async () => ({ ok: false, error: 'Disponível só no aplicativo.' }),
      search: async () => ({ ok: false, error: 'Disponível só no aplicativo.' }),
      fetch: async () => ({ ok: false, error: 'Disponível só no aplicativo.' }),
      exchange: async () => ({ ok: false, error: 'Disponível só no aplicativo.' }),
      ninja: async () => ({ ok: false, error: 'Disponível só no aplicativo.' }),
    },
    build: {
      listar: async () => [],
      importar: async () => ({ ok: false, erro: { tipo: 'falha-do-motor', detalhe: 'Disponível só no aplicativo.' } }),
      abrir: async () => ({ ok: false, erro: { tipo: 'build-nao-encontrada' } }),
      reimportar: async () => ({ ok: false, erro: { tipo: 'build-nao-encontrada' } }),
      renomear: async () => {},
      remover: async () => {},
      mudarFase: async () => {},
      versaoDoPob: async () => null,
      estado: async () => null,
      seguir: async () => {},
      escolherEtapa: async () => {},
      escolherPersonagem: async () => {},
      escolherPastaDoPob: async () => {},
      onEstado: noop,
    },
    widgets: {
      sendState: () => {},
      onState: noop,
      ready: () => {},
      onRequestState: noop,
      command: () => {},
      onCommand: noop,
      size: () => {},
      dragStart: () => {},
      dragEnd: () => {},
    },
    hud: {
      sendState: () => {},
      onState: noop,
      ready: () => {},
      onRequestState: noop,
      command: () => {},
      onCommand: noop,
      setRects: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      resetPosition: () => {},
    },
  };
}

declare global {
  interface Window {
    exilado?: ExiladoBridge;
  }
}

export const bridge: ExiladoBridge = window.exilado ?? browserFallback();

/** Status da live do autor (vem do arquivo público de status no GitHub). */
export interface ChannelStatus {
  live: boolean;
  title: string;
  game: string;
  viewers: number;
}
