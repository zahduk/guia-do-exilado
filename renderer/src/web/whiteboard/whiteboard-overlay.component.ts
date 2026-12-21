import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { bridge, type WhiteboardKey, type WhiteboardPrefs } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { keyLabel } from '../ui/key-label';
import {
  WB_COLORS,
  WB_TOOLS,
  WB_WIDTH_DEFAULT,
  WB_WIDTH_MAX,
  WB_WIDTH_MIN,
  addShape,
  canRedo,
  canUndo,
  clampWidth,
  clearBoard,
  emptyBoard,
  eraseShape,
  isWbColor,
  redo,
  undo,
  type WbShape,
  type WbTool,
} from './whiteboard-board';
import { appendPoint, boardSvg, hitShape, shapePath, toFraction, type WbSize } from './whiteboard-shapes';

type Pos = { x: number; y: number };

// A config broadcast this recent still carries the toolbar's previous state (main saves after a short pause).
const LOCAL_WINS_MS = 600;
// A press with less movement than this (page px) leaves no arrow, rectangle or ellipse.
const MIN_SHAPE_PX = 3;
const STATUS_MS = 2600;
const BAR_MARGIN = 8;
const DEFAULT_TOP = 12;

// Tool icons (24 px box, stroke only).
const TOOL_ICONS: Record<WbTool, string> = {
  pen: 'M4 20l4-1L19 8a2.1 2.1 0 0 0-3-3L5 16zM14 7l3 3',
  arrow: 'M5 19L19 5M10 5h9v9',
  rect: 'M4 6h16v12H4z',
  ellipse: 'M12 18c4.4 0 8-2.7 8-6s-3.6-6-8-6-8 2.7-8 6 3.6 6 8 6z',
  erase: 'M8 20h12M5 15l8-8 5 5-6 6H8zM10 10l5 5',
};

// Drawing over the game in SVG (the OBS copy replays the page DOM, not a canvas). Nothing is read from the screen.
@Component({
  selector: 'app-whiteboard',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './whiteboard-overlay.component.html',
  styleUrls: ['../tools/widgets.scss', './whiteboard-overlay.component.scss'],
})
export class WhiteboardOverlayComponent implements AfterViewInit, OnDestroy {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);

  protected readonly tools = WB_TOOLS;
  protected readonly colors = WB_COLORS;
  protected readonly icons = TOOL_ICONS;
  protected readonly widthMin = WB_WIDTH_MIN;
  protected readonly widthMax = WB_WIDTH_MAX;
  protected readonly dots = [[2, 2], [6, 2], [10, 2], [2, 6], [6, 6], [10, 6], [2, 10], [6, 10], [10, 10]];

  private readonly bar = viewChild.required<ElementRef<HTMLElement>>('bar');

  protected readonly board = signal(emptyBoard());
  private readonly draft = signal<WbShape | null>(null);
  protected readonly tool = signal<WbTool>('pen');
  protected readonly color = signal<string>(WB_COLORS[0]);
  protected readonly width = signal(WB_WIDTH_DEFAULT);
  protected readonly play = signal(false);
  protected readonly collapsed = signal(false);
  protected readonly dragging = signal(false);
  // Fraction of the free room; null = top centre.
  private readonly barPos = signal<Pos | null>(null);
  private readonly barSize = signal({ w: 0, h: 0 });
  private readonly size = signal<WbSize>({ w: window.innerWidth, h: window.innerHeight });
  private readonly status = signal<'' | 'saved' | 'failed'>('');
  private readonly savedName = signal('');
  protected readonly saving = signal(false);

  private nextId = 1;
  private erasing = false;
  private eraseStarted = false;
  private drag: { px: number; py: number; left: number; top: number } | null = null;
  private localAt = 0;
  private statusTimer = 0;
  private rectsRaf = 0;
  private ro: ResizeObserver | null = null;
  private subs: (() => void)[] = [];
  private readonly pathCache = new WeakMap<WbShape, { key: string; d: string }>();

  protected readonly viewBox = computed(() => `0 0 ${this.size().w} ${this.size().h}`);
  protected readonly paths = computed(() => {
    const s = this.size();
    return this.board().shapes.map((sh) => ({ id: sh.id, d: this.cachedPath(sh, s), color: sh.color, width: sh.width }));
  });
  protected readonly draftPath = computed(() => {
    const d = this.draft();
    return d ? { d: shapePath(d, this.size()), color: d.color, width: d.width } : null;
  });
  protected readonly canUndo = computed(() => canUndo(this.board()));
  protected readonly canRedo = computed(() => canRedo(this.board()));
  protected readonly empty = computed(() => this.board().shapes.length === 0);

  protected readonly barStyle = computed(() => {
    const pos = this.barPos();
    if (!pos) return { left: '50%', top: DEFAULT_TOP + 'px', transform: 'translateX(-50%)' };
    const { w, h } = this.size();
    const b = this.barSize();
    const left = BAR_MARGIN + pos.x * Math.max(0, w - b.w - BAR_MARGIN * 2);
    const top = BAR_MARGIN + pos.y * Math.max(0, h - b.h - BAR_MARGIN * 2);
    return { left: Math.round(left) + 'px', top: Math.round(top) + 'px', transform: 'none' };
  });

  protected readonly closeTitle = computed(() => {
    const key = keyLabel(this.cfg.config().hotkeys.whiteboard);
    return key ? this.i18n.t('wb.close', { key }) : this.i18n.t('wb.closeNoKey');
  });

  protected readonly hint = computed(() => {
    const st = this.status();
    if (st === 'saved') return this.i18n.t('wb.saved', { name: this.savedName() });
    if (st === 'failed') return this.i18n.t('wb.saveFailed');
    return this.i18n.t(this.play() ? 'wb.hint.play' : 'wb.hint.draw');
  });

  constructor() {
    document.body.classList.add('hud-mode');
    this.subs.push(
      bridge.whiteboard.onShow((m) => this.setPlayLocal(m?.play === true)),
      bridge.whiteboard.onMode((m) => this.setPlayLocal(m?.play === true)),
      bridge.whiteboard.onKey((k) => this.onKey(k)),
    );
    effect(() => {
      const c = this.cfg.config().whiteboard;
      untracked(() => this.adoptConfig(c));
    });
    effect(() => {
      this.barStyle();
      this.play();
      this.collapsed();
      untracked(() => this.sendRects());
    });
    window.addEventListener('resize', this.onResize);
  }

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => {
      const r = this.bar().nativeElement.getBoundingClientRect();
      this.barSize.set({ w: r.width, h: r.height });
      this.sendRects();
    });
    this.ro.observe(this.bar().nativeElement);
  }

  ngOnDestroy(): void {
    this.subs.forEach((u) => u());
    this.ro?.disconnect();
    window.removeEventListener('resize', this.onResize);
    cancelAnimationFrame(this.rectsRaf);
    clearTimeout(this.statusTimer);
  }

  private readonly onResize = () => {
    this.size.set({ w: window.innerWidth, h: window.innerHeight });
    this.sendRects();
  };

  private cachedPath(sh: WbShape, s: WbSize): string {
    const key = `${s.w}x${s.h}`;
    const hit = this.pathCache.get(sh);
    if (hit && hit.key === key) return hit.d;
    const d = shapePath(sh, s);
    this.pathCache.set(sh, { key, d });
    return d;
  }

  private adoptConfig(c: { color?: string; width?: number; bar?: Pos | null; collapsed?: boolean } | undefined): void {
    if (!c || Date.now() - this.localAt < LOCAL_WINS_MS || this.drag) return;
    if (isWbColor(c.color)) this.color.set(c.color.toLowerCase());
    if (c.width !== undefined) this.width.set(clampWidth(c.width));
    this.barPos.set(c.bar && Number.isFinite(c.bar.x) && Number.isFinite(c.bar.y) ? { x: c.bar.x, y: c.bar.y } : null);
    this.collapsed.set(c.collapsed === true);
  }

  private savePrefs(p: WhiteboardPrefs): void {
    this.localAt = Date.now();
    bridge.whiteboard.savePrefs(p);
  }

  private setPlayLocal(play: boolean): void {
    this.play.set(play);
    this.draft.set(null);
    this.erasing = false;
  }

  private onKey(k: WhiteboardKey): void {
    if (this.play()) return;
    if (k === 'undo') this.undo();
    else if (k === 'redo') this.redo();
  }

  // --- toolbar ---

  protected pickTool(t: WbTool): void {
    this.tool.set(t);
  }

  protected pickColor(c: string): void {
    this.color.set(c);
    if (this.tool() === 'erase') this.tool.set('pen');
    this.savePrefs({ color: c });
  }

  protected setWidth(v: string, save: boolean): void {
    this.width.set(clampWidth(v));
    if (save) this.savePrefs({ width: this.width() });
  }

  protected undo(): void {
    this.board.update(undo);
  }

  protected redo(): void {
    this.board.update(redo);
  }

  protected clear(): void {
    this.board.update(clearBoard);
  }

  protected toggleMode(): void {
    const next = !this.play();
    this.setPlayLocal(next);
    bridge.whiteboard.setMode(next);
  }

  protected toggleCollapsed(): void {
    this.collapsed.update((v) => !v);
    this.savePrefs({ collapsed: this.collapsed() });
  }

  protected close(): void {
    bridge.whiteboard.close();
  }

  protected async save(): Promise<void> {
    if (this.saving() || this.empty()) return;
    this.saving.set(true);
    try {
      const url = await this.renderPng();
      const res = await bridge.whiteboard.savePng(url);
      this.showStatus(res?.ok ? 'saved' : 'failed', res?.name ?? '');
    } catch {
      this.showStatus('failed', '');
    } finally {
      this.saving.set(false);
    }
  }

  // Only the drawing, on a transparent background (the game itself is never captured).
  private async renderPng(): Promise<string> {
    const s = this.size();
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(boardSvg(this.board().shapes, s));
    await img.decode();
    const dpr = window.devicePixelRatio || 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(s.w * dpr));
    canvas.height = Math.max(1, Math.round(s.h * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }

  private showStatus(st: 'saved' | 'failed', name: string): void {
    this.savedName.set(name);
    this.status.set(st);
    clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => this.status.set(''), STATUS_MS);
  }

  // --- toolbar drag ---

  protected dragStart(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    const r = this.bar().nativeElement.getBoundingClientRect();
    this.drag = { px: ev.clientX, py: ev.clientY, left: r.left, top: r.top };
    this.dragging.set(true);
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    ev.preventDefault();
  }

  protected dragMove(ev: PointerEvent): void {
    if (!this.drag) return;
    const { w, h } = this.size();
    const b = this.barSize();
    const roomX = Math.max(1, w - b.w - BAR_MARGIN * 2);
    const roomY = Math.max(1, h - b.h - BAR_MARGIN * 2);
    const left = this.drag.left + ev.clientX - this.drag.px - BAR_MARGIN;
    const top = this.drag.top + ev.clientY - this.drag.py - BAR_MARGIN;
    this.barPos.set({ x: Math.max(0, Math.min(1, left / roomX)), y: Math.max(0, Math.min(1, top / roomY)) });
  }

  protected dragEnd(): void {
    if (!this.drag) return;
    this.drag = null;
    this.dragging.set(false);
    const pos = this.barPos();
    if (pos) this.savePrefs({ bar: { x: Math.round(pos.x * 1000) / 1000, y: Math.round(pos.y * 1000) / 1000 } });
  }

  // --- drawing ---

  protected down(ev: PointerEvent): void {
    if (this.play() || ev.button !== 0) return;
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    const s = this.size();
    if (this.tool() === 'erase') {
      this.erasing = true;
      this.eraseStarted = false;
      this.eraseAt(ev.clientX, ev.clientY);
      return;
    }
    const p = toFraction(ev.clientX, ev.clientY, s);
    const kind = this.tool() as WbShape['kind'];
    this.draft.set({ id: this.nextId++, kind, color: this.color(), width: this.width(), points: kind === 'pen' ? [p] : [p, p] });
  }

  protected move(ev: PointerEvent): void {
    if (this.erasing) return this.eraseAt(ev.clientX, ev.clientY);
    const d = this.draft();
    if (!d) return;
    const s = this.size();
    const p = toFraction(ev.clientX, ev.clientY, s);
    const points = d.kind === 'pen' ? appendPoint(d.points, p, s) : [d.points[0], p];
    if (points !== d.points) this.draft.set({ ...d, points });
  }

  protected up(): void {
    this.erasing = false;
    const d = this.draft();
    this.draft.set(null);
    if (!d || !this.worthKeeping(d)) return;
    this.board.update((b) => addShape(b, d));
  }

  private worthKeeping(d: WbShape): boolean {
    if (d.kind === 'pen') return d.points.length > 0;
    const { w, h } = this.size();
    const [a, b] = [d.points[0], d.points[d.points.length - 1]];
    return Math.hypot((b[0] - a[0]) * w, (b[1] - a[1]) * h) >= MIN_SHAPE_PX;
  }

  // One eraser drag undoes as one step.
  private eraseAt(x: number, y: number): void {
    const id = hitShape(this.board().shapes, x, y, this.size());
    if (id === null) return;
    this.board.update((b) => eraseShape(b, id, this.eraseStarted));
    this.eraseStarted = true;
  }

  private sendRects(): void {
    cancelAnimationFrame(this.rectsRaf);
    this.rectsRaf = requestAnimationFrame(() => {
      const r = this.bar().nativeElement.getBoundingClientRect();
      bridge.whiteboard.setRects([{ x: r.left, y: r.top, w: r.width, h: r.height }]);
    });
  }
}
