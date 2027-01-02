import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { I18n } from '../i18n/i18n';
import { ATZIRI_ART, EXIT_SIDES, MEDALLIONS, artShift, roomArt, roomTone } from './temple-art';
import { DOOR, ENTRANCE, adj, blockReason, coord, holds, maxTier, needsConnection, reachable, snakesOf } from './temple-engine';
import { ROMAN, TempleNames } from './temple-names.service';
import { IconComponent } from '../ui/icon.component';
import type { Board, RoomId } from './temple-types';
import { TempleZoom } from './temple-zoom';

interface Point {
  readonly x: number;
  readonly y: number;
}

// Half a tile step, in drawing units; a tile fills TILE of it and the rest is the gap the links cross.
const HW = 44;
const HH = 39;
const TILE = 0.88;
const CORNER = 0.13;
const OX = 9 * HW + 26;
const OY = 34;
// Every drawing fits inside the tile at this size, corners included.
const ART = 38;
const LINK = 6;

const center = (i: number): Point => {
  const col = i % 9;
  const row = Math.floor(i / 9);
  return { x: OX + (col - row) * HW, y: OY + (col + row + 1) * HH };
};
// Diamond with rounded corners.
const diamond = ({ x, y }: Point, k: number): string => {
  const w = HW * k;
  const h = HH * k;
  const a = w * CORNER;
  const b = h * CORNER;
  return `M${x - a} ${y - h + b}Q${x} ${y - h} ${x + a} ${y - h + b}L${x + w - a} ${y - b}Q${x + w} ${y} ${x + w - a} ${y + b}L${x + a} ${y + h - b}Q${x} ${y + h} ${x - a} ${y + h - b}L${x - w + a} ${y + b}Q${x - w} ${y} ${x - w + a} ${y - b}Z`;
};
const linkOf = (a: Point, b: Point) => {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const dx = ((b.x - a.x) / len) * LINK;
  const dy = ((b.y - a.y) / len) * LINK;
  const x = (a.x + b.x) / 2;
  const y = (a.y + b.y) / 2;
  return { x1: x - dx, y1: y - dy, x2: x + dx, y2: y + dy };
};
const TILES = Array.from({ length: 81 }, (_, i) => {
  const p = center(i);
  return { i, ...p, shape: diamond(p, TILE), halo: diamond(p, TILE * 1.1) };
});
const DOOR_COLUMN = DOOR % 9;
const AXES = Array.from({ length: 9 }, (_, n) => {
  const a = center(n);
  const b = center(n * 9);
  // Atziri takes the place of her column's letter.
  const lift = n === DOOR_COLUMN ? { x: HW, y: HH + 46 } : { x: 30, y: 24 };
  return { col: 'ABCDEFGHI'[n], row: n + 1, a: { x: a.x + lift.x, y: a.y - lift.y }, b: { x: b.x - 30, y: b.y - 24 } };
});
// Outside the grid, one step past the tile they open.
const door = center(DOOR);
const entry = center(ENTRANCE);
const THRONE = { x: door.x + HW, y: door.y - HH };
const GATE = { x: entry.x - HW, y: entry.y + HH };
const GATE_JOIN = { id: 'gate', ...linkOf(entry, GATE), off: false, snake: 0 };
const THRONE_JOIN = { id: 'throne', ...linkOf(door, THRONE), off: false };
// Sides of a Path that lead nowhere yet: the linked ones already show their link.
const openExits = (b: Board, i: number, mask: number) =>
  EXIT_SIDES.filter(([bit, , , step]) => {
    const outside = (i === ENTRANCE && bit === 4) || (i === DOOR && bit === 1);
    return mask & bit && !outside && !(adj[i].includes(i + step) && holds(b[i], b[i + step], i, i + step));
  });
// Only what is drawn, with no margin around: the temple fills the screen it has.
const CLOSE_BOX = (() => {
  const labels = AXES.flatMap(({ a, b }) => [a, b]);
  const xs = [...TILES.flatMap(({ x }) => [x - HW, x + HW]), ...labels.flatMap(({ x }) => [x - 8, x + 8])];
  const ys = [...TILES.flatMap(({ y }) => [y - HH, y + HH]), ...labels.map(({ y }) => y - 14), THRONE.y - HH, GATE.y + 42];
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return [left, top, Math.max(...xs) - left, Math.max(...ys) - top].join(' ');
})();

@Component({
  selector: 'app-temple-board',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './temple-board.component.html',
  styleUrls: ['./temple-tones.scss', './temple-board.component.scss'],
})
export class TempleBoardComponent {
  private readonly names = inject(TempleNames);
  protected readonly i18n = inject(I18n);

  readonly board = input.required<Board>();
  // Small preview: no labels, no pointer.
  readonly mini = input(false);
  readonly brush = input<RoomId | null>(null);
  readonly mask = input(15);
  readonly rules = input(true);
  readonly russian = input(false);
  readonly selected = input<number | null>(null);
  readonly marks = input<ReadonlyMap<number, number>>(new Map());
  readonly lost = input<ReadonlySet<number>>(new Set());
  readonly route = input<ReadonlySet<number>>(new Set());
  readonly pick = output<number>();
  readonly removed = output<number>();

  protected readonly viewBox = `0 0 ${2 * OX} ${2 * OY + 18 * HH}`;
  protected readonly closeBox = CLOSE_BOX;
  protected readonly art = ART;
  protected readonly throne = { ...THRONE, shape: diamond(THRONE, 0.92) };
  protected readonly gate = { ...GATE, shape: diamond(GATE, 0.42) };
  protected readonly axes = AXES;
  protected readonly roman = ROMAN;
  protected readonly atziri = ATZIRI_ART;
  protected readonly lockArt = MEDALLIONS.lock.art;

  private readonly svg = viewChild<ElementRef<SVGSVGElement>>('svg');
  private readonly wrap = viewChild.required<ElementRef<HTMLElement>>('wrap');
  private readonly moved = viewChild.required<ElementRef<HTMLElement>>('moved');
  protected readonly zoom = signal<TempleZoom | null>(null);
  protected readonly percent = computed(() => this.zoom()?.percent() ?? 100);
  // One tab stop for the whole grid; arrows move inside it.
  protected readonly focused = signal(ENTRANCE);
  private readonly hover = signal<{ readonly i: number; readonly x: number; readonly top: number | null; readonly bottom: number | null } | null>(null);

  private readonly on = computed(() => reachable(this.board()));
  private readonly snakes = computed(() => snakesOf(this.board()));
  // Snake under the mouse: the others fade. Not while placing a room, when every tile matters.
  protected readonly lit = computed(() => {
    const h = this.hover();
    return h && !this.mini() && !this.brush() ? this.snakes()[h.i] : 0;
  });

  constructor() {
    afterNextRender(() => {
      if (!this.mini()) this.zoom.set(new TempleZoom(this.wrap().nativeElement, this.moved().nativeElement, () => this.out()));
    });
    inject(DestroyRef).onDestroy(() => this.zoom()?.destroy());
  }

  protected readonly tiles = computed(() => {
    const b = this.board();
    const on = this.on();
    const brush = this.brush();
    const snakes = this.snakes();
    return TILES.map((t) => {
      const c = b[t.i];
      const off = needsConnection(c) && !on.has(t.i);
      const [sx, sy] = c ? artShift(c.id) : [0, 0];
      return {
        ...t,
        c,
        off,
        snake: snakes[t.i],
        tone: off ? 'loose' : c ? roomTone(c.id) : '',
        art: c && c.id !== 'path' ? roomArt(c.id) : '',
        artX: t.x + (sx - 0.5) * ART,
        artY: t.y + (sy - 0.5) * ART,
        tier: c && maxTier(c.id) > 1 ? c.t : 0,
        exits: c?.id === 'path' ? openExits(b, t.i, c.mask).map(([, dx, dy]) => ({ x: t.x + dx * HW * 0.62, y: t.y + dy * HH * 0.62 })) : null,
        kind: !c ? '' : c.id === 'path' ? 'path' : needsConnection(c) ? 'room' : 'special',
        // With the rules off every tile is allowed: nothing to point out.
        open: this.rules() && !!brush && !c && !blockReason(b, t.i, brush, this.mask(), true, this.russian()),
      };
    });
  });

  protected readonly joins = computed(() => {
    const b = this.board();
    const on = this.on();
    const snakes = this.snakes();
    const rooms = TILES.flatMap(({ i, x, y }) =>
      adj[i]
        .filter((j) => j > i && holds(b[i], b[j], i, j))
        .map((j) => ({ id: `${i}-${j}`, ...linkOf({ x, y }, center(j)), off: !on.has(i), snake: Math.max(snakes[i], snakes[j]) })),
    );
    return [...rooms, GATE_JOIN, ...(on.has(DOOR) ? [{ ...THRONE_JOIN, snake: snakes[DOOR] }] : [])];
  });

  protected readonly tip = computed(() => {
    const h = this.hover();
    if (!h || this.mini()) return null;
    const text = this.describe(h.i);
    return text && { ...text, x: h.x, top: h.top, bottom: h.bottom };
  });

  private describe(i: number): { title: string; sub: string; tone: string } | null {
    const at = coord(i);
    const c = this.board()[i];
    if (c) return { title: this.names.cell(c), sub: [this.names.tier(c.id, c.t), at].filter(Boolean).join(' · '), tone: '' };
    const brush = this.brush();
    if (!brush) return i === DOOR ? { title: this.i18n.t('temple.door'), sub: at, tone: '' } : null;
    const block = this.rules() ? blockReason(this.board(), i, brush, this.mask(), true, this.russian()) : null;
    const a = this.names.room(brush);
    return block ? { title: this.i18n.t('temple.blocked', { a, at }), sub: this.names.block(block), tone: 'no' } : { title: this.i18n.t('temple.place', { a, at }), sub: '', tone: 'yes' };
  }

  protected label(i: number): string {
    const d = this.describe(i);
    const n = this.marks().get(i);
    if (n && d) return `${n}: ${d.title}. ${d.sub}`;
    return d ? [d.title, d.sub].filter(Boolean).join('. ') : `${coord(i)}. ${this.i18n.t('temple.empty')}`;
  }

  protected over(ev: PointerEvent, i: number): void {
    const box = this.wrap().nativeElement.getBoundingClientRect();
    const y = ev.clientY - box.top;
    // The frame cuts what leaves it, so in the lower half the text goes above the mouse.
    const above = y > box.height / 2;
    this.hover.set({ i, x: Math.max(0, Math.min(ev.clientX - box.left + 16, box.width - 260)), top: above ? null : y + 18, bottom: above ? box.height - y + 12 : null });
  }

  protected out(): void {
    this.hover.set(null);
  }

  protected focus(i: number, ev: FocusEvent): void {
    this.focused.set(i);
    const tile = ev.target as Element;
    if (tile.matches(':focus-visible')) this.zoom()?.reveal(tile);
  }

  protected click(i: number): void {
    this.focused.set(i);
    this.pick.emit(i);
  }

  protected menu(ev: Event, i: number): void {
    ev.preventDefault();
    if (this.board()[i] && i !== ENTRANCE) this.removed.emit(i);
  }

  protected key(ev: KeyboardEvent): void {
    const i = this.focused();
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      this.pick.emit(i);
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      this.menu(ev, i);
      return;
    }
    const step = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (step === undefined) return;
    ev.preventDefault();
    if (!adj[i].includes(i + step)) return;
    this.focused.set(i + step);
    this.svg()?.nativeElement.querySelector<SVGElement>(`[data-i="${i + step}"]`)?.focus({ preventScroll: true });
  }
}
