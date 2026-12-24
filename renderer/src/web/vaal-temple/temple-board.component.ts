import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { I18n } from '../i18n/i18n';
import { ATZIRI_ART, EXIT_SIDES, MEDALLIONS, roomArt } from './temple-art';
import { DOOR, ENTRANCE, adj, blockReason, connects, coord, maxTier, needsConnection, reachable } from './temple-engine';
import { ROMAN, TempleNames } from './temple-names.service';
import type { Board, RoomId } from './temple-types';

const HW = 41;
const HH = 35;
const OX = 9 * HW + 34;
const OY = 40;
const center = (i: number) => {
  const col = i % 9;
  const row = Math.floor(i / 9);
  return { x: OX + (col - row) * HW, y: OY + (col + row + 1) * HH };
};
const diamond = ({ x, y }: { x: number; y: number }, k: number): string => `${x},${y - HH * k} ${x + HW * k},${y} ${x},${y + HH * k} ${x - HW * k},${y}`;
const TILES = Array.from({ length: 81 }, (_, i) => ({ i, ...center(i), points: diamond(center(i), 0.95) }));
const FRAME = `${OX},${OY - 6} ${OX + 9 * HW + 8},${OY + 9 * HH} ${OX},${OY + 18 * HH + 6} ${OX - 9 * HW - 8},${OY + 9 * HH}`;
const AXES = Array.from({ length: 9 }, (_, n) => ({ col: 'ABCDEFGHI'[n], row: n + 1, a: center(n), b: center(n * 9) }));

@Component({
  selector: 'app-temple-board',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './temple-board.component.html',
  styleUrl: './temple-board.component.scss',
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
  readonly selected = input<number | null>(null);
  readonly marks = input<ReadonlyMap<number, number>>(new Map());
  readonly lost = input<ReadonlySet<number>>(new Set());
  readonly route = input<ReadonlySet<number>>(new Set());
  readonly pick = output<number>();
  readonly removed = output<number>();

  protected readonly viewBox = `0 0 ${2 * OX} ${2 * OY + 18 * HH}`;
  protected readonly frame = FRAME;
  protected readonly axes = AXES;
  protected readonly roman = ROMAN;
  protected readonly atziri = ATZIRI_ART;
  protected readonly lockArt = MEDALLIONS.lock.art;
  protected readonly door = center(DOOR);
  protected readonly entry = center(ENTRANCE);

  private readonly svg = viewChild<ElementRef<SVGSVGElement>>('svg');
  private readonly wrap = viewChild.required<ElementRef<HTMLElement>>('wrap');
  // One tab stop for the whole grid; arrows move inside it.
  protected readonly focused = signal(ENTRANCE);
  private readonly hover = signal<{ readonly i: number; readonly x: number; readonly y: number } | null>(null);

  private readonly on = computed(() => reachable(this.board()));

  protected readonly tiles = computed(() => {
    const b = this.board();
    const on = this.on();
    const brush = this.brush();
    return TILES.map((t) => {
      const c = b[t.i];
      const off = needsConnection(c) && !on.has(t.i);
      return {
        ...t,
        c,
        off,
        art: c && c.id !== 'path' ? roomArt(c.id) : '',
        tier: c && maxTier(c.id) > 1 ? c.t : 0,
        arms: c?.id === 'path' ? EXIT_SIDES.filter(([bit]) => c.mask & bit).map(([, dx, dy]) => ({ x: t.x + dx * HW * 0.86, y: t.y + dy * HH * 0.86 })) : [],
        kind: !c ? '' : c.id === 'path' ? 'path' : needsConnection(c) ? 'room' : 'special',
        // With the rules off every tile is allowed: nothing to point out.
        open: this.rules() && !!brush && !c && !blockReason(b, t.i, brush, this.mask()),
      };
    });
  });

  protected readonly joins = computed(() => {
    const b = this.board();
    const on = this.on();
    return TILES.flatMap(({ i, x, y }) =>
      adj[i]
        .filter((j) => j > i && connects(b[i], b[j], i, j))
        .map((j) => {
          const to = center(j);
          const len = Math.hypot(to.x - x, to.y - y);
          const dx = ((to.x - x) / len) * 6;
          const dy = ((to.y - y) / len) * 6;
          const mx = (x + to.x) / 2;
          const my = (y + to.y) / 2;
          return { id: `${i}-${j}`, x1: mx - dx, y1: my - dy, x2: mx + dx, y2: my + dy, off: !on.has(i) };
        }),
    );
  });

  protected readonly tip = computed(() => {
    const h = this.hover();
    if (!h || this.mini()) return null;
    const text = this.describe(h.i);
    return text && { ...text, x: h.x, y: h.y };
  });

  private describe(i: number): { title: string; sub: string; tone: string } | null {
    const at = coord(i);
    const c = this.board()[i];
    if (c) return { title: this.names.cell(c), sub: [this.names.tier(c.id, c.t), at].filter(Boolean).join(' · '), tone: '' };
    const brush = this.brush();
    if (!brush) return i === DOOR ? { title: this.i18n.t('temple.door'), sub: at, tone: '' } : null;
    const block = this.rules() ? blockReason(this.board(), i, brush, this.mask()) : null;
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
    this.hover.set({ i, x: Math.max(0, Math.min(ev.clientX - box.left + 16, box.width - 260)), y: ev.clientY - box.top + 18 });
  }

  protected out(): void {
    this.hover.set(null);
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
    this.svg()?.nativeElement.querySelector<SVGElement>(`[data-i="${i + step}"]`)?.focus();
  }
}
