import { signal } from '@angular/core';

export interface View {
  readonly z: number;
  readonly x: number;
  readonly y: number;
}
interface Size {
  readonly w: number;
  readonly h: number;
}

export const WHOLE: View = { z: 1, x: 0, y: 0 };
const MAX = 3;
const STEP = 1.25;
const WHEEL = 0.0016;
const WHEEL_MAX = 120;
// A shorter move is still a click on a room.
const DRAG_FROM = 4;
const EASE = 0.34;
// Time without moving before the drawing is painted sharp again.
const REST_MS = 220;
const EDGE = 12;

const clamp = (n: number, max: number): number => Math.max(-max, Math.min(max, n)) || 0;

// The temple never leaves its frame: at 100% there is nothing to move.
export const inside = ({ z, x, y }: View, { w, h }: Size): View => ({ z, x: clamp(x, (w * (z - 1)) / 2), y: clamp(y, (h * (z - 1)) / 2) });

// Zooms around a point, given from the centre of the frame, which stays under the mouse.
export const zoomAt = (v: View, factor: number, px: number, py: number, size: Size): View => {
  const z = Math.max(1, Math.min(MAX, v.z * factor));
  return inside({ z, x: px - ((px - v.x) * z) / v.z, y: py - ((py - v.y) * z) / v.z }, size);
};

export const wheelFactor = (deltaY: number): number => Math.exp(-clamp(deltaY, WHEEL_MAX) * WHEEL);

const settled = (a: View, b: View): boolean => Math.abs(a.z - b.z) < 0.002 && Math.abs(a.x - b.x) < 0.3 && Math.abs(a.y - b.y) < 0.3;

// Zoom and drag of the temple. Writes the transform straight to the element, so moving does not redraw the screen.
export class TempleZoom {
  readonly percent = signal(100);
  private view = WHOLE;
  private target = WHOLE;
  private frame = 0;
  private rest = 0;
  private drag: { readonly id: number; readonly x: number; readonly y: number; readonly from: View; moved: boolean } | null = null;
  private readonly stop = new AbortController();
  private readonly host: HTMLElement;
  private readonly moved: HTMLElement;
  private readonly onMove: () => void;
  private readonly resized: ResizeObserver;

  constructor(host: HTMLElement, moved: HTMLElement, onMove: () => void) {
    this.host = host;
    this.moved = moved;
    this.onMove = onMove;
    const { signal } = this.stop;
    host.addEventListener('wheel', (ev) => this.wheel(ev), { passive: false, signal });
    host.addEventListener('pointerdown', (ev) => this.down(ev), { signal });
    host.addEventListener('pointermove', (ev) => this.move(ev), { signal });
    for (const end of ['pointerup', 'pointercancel'] as const) host.addEventListener(end, () => this.up(), { signal });
    // A finger starts captured by the tile under it: losing that one is not the end of the drag.
    host.addEventListener('lostpointercapture', (ev) => ev.target === host && this.up(), { signal });
    this.resized = new ResizeObserver(() => this.target.z > 1 && this.go(inside(this.target, this.size())));
    this.resized.observe(host);
  }

  closer(): void {
    this.go(zoomAt(this.target, STEP, 0, 0, this.size()));
  }

  farther(): void {
    this.go(zoomAt(this.target, 1 / STEP, 0, 0, this.size()));
  }

  whole(): void {
    this.go(WHOLE);
  }

  // Brings a tile picked with the keyboard into the frame.
  reveal(tile: Element): void {
    const box = this.host.getBoundingClientRect();
    const t = tile.getBoundingClientRect();
    const dx = Math.max(0, box.left + EDGE - t.left) || Math.min(0, box.right - EDGE - t.right);
    const dy = Math.max(0, box.top + EDGE - t.top) || Math.min(0, box.bottom - EDGE - t.bottom);
    if (dx || dy) this.go(inside({ ...this.target, x: this.view.x + dx, y: this.view.y + dy }, this.size()));
  }

  destroy(): void {
    this.stop.abort();
    this.resized.disconnect();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.rest);
  }

  private size(): Size {
    return { w: this.host.clientWidth, h: this.host.clientHeight };
  }

  // The wheel only zooms when it has something to zoom; otherwise the page scrolls as usual.
  private wheel(ev: WheelEvent): void {
    const pageDown = (this.host.closest('main')?.scrollTop ?? 0) > 0;
    if (this.target.z === 1 && (ev.deltaY >= 0 || pageDown)) return;
    ev.preventDefault();
    const box = this.host.getBoundingClientRect();
    this.go(zoomAt(this.target, wheelFactor(ev.deltaY), ev.clientX - box.left - box.width / 2, ev.clientY - box.top - box.height / 2, this.size()));
    if (this.drag) this.drag = { ...this.drag, x: ev.clientX, y: ev.clientY, from: this.target };
  }

  private down(ev: PointerEvent): void {
    if (ev.button || this.target.z <= 1) return;
    this.drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, from: this.target, moved: false };
  }

  private move(ev: PointerEvent): void {
    const d = this.drag;
    if (!d || ev.pointerId !== d.id) return;
    // Released outside the frame before the drag began: no pointerup arrives here.
    if (!(ev.buttons & 1)) return this.up();
    const dx = ev.clientX - d.x;
    const dy = ev.clientY - d.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_FROM) return;
      d.moved = true;
      this.host.setPointerCapture(d.id);
      this.host.classList.add('dragging');
    }
    this.go(inside({ z: d.from.z, x: d.from.x + dx, y: d.from.y + dy }, this.size()));
  }

  private up(): void {
    this.drag = null;
    this.host.classList.remove('dragging');
  }

  private go(to: View): void {
    this.target = to;
    this.percent.set(Math.round(to.z * 100));
    this.moved.style.willChange = 'transform';
    clearTimeout(this.rest);
    this.rest = window.setTimeout(() => (this.moved.style.willChange = ''), REST_MS);
    this.onMove();
    this.frame ||= requestAnimationFrame(() => this.paint());
  }

  private paint(): void {
    const { target: to, view: v } = this;
    // Dragging follows the mouse with no easing.
    const k = this.drag?.moved ? 1 : EASE;
    const next = { z: v.z + (to.z - v.z) * k, x: v.x + (to.x - v.x) * k, y: v.y + (to.y - v.y) * k };
    const done = settled(next, to);
    this.view = done ? to : next;
    this.moved.style.transform = done && to.z === 1 ? '' : `translate3d(${this.view.x}px, ${this.view.y}px, 0) scale(${this.view.z})`;
    this.frame = done ? 0 : requestAnimationFrame(() => this.paint());
  }
}
