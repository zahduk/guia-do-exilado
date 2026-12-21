import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { DataService } from '../background/data.service';
import { TPipe } from '../i18n/i18n';
import { MotionService } from '../ui/motion.service';
import { FULL_TURNS, pickLanding, slicePaths, targetRotation, type ClassName, type WheelEntry, type WheelMode } from './class-wheel';
import { ClassWheelService } from './class-wheel.service';

const SPIN_MS = 11000;
// Reduced motion still spins (the draw is the point), just shorter.
const SPIN_MS_CALM = 3500;
const CALM_TURNS = 2;
const SETTLE_MS = 150;
const EASE ='cubic-bezier(.08,.6,.06,1)';
const RADIUS = 100;
const LABEL_RADIUS = 60;
const CLASS_COLOURS = ['#5a3b2a', '#3d4a2c', '#2d4a40', '#4a432a', '#3a2d4a', '#2a3a5a', '#4a2d2d', '#2d4a2d', '#4a3a24', '#2d3f4a', '#46304a', '#3f3a2d'];

interface Slice {
  readonly entry: WheelEntry;
  readonly d: string;
  readonly fill: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

@Component({
  selector: 'app-class-wheel',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './class-wheel.component.html',
  styleUrl: './class-wheel.component.scss',
})
export class ClassWheelComponent {
  protected readonly wheel = inject(ClassWheelService);
  private readonly data = inject(DataService);
  private readonly motion = inject(MotionService);
  private readonly svg = viewChild<ElementRef<SVGSVGElement>>('wheelSvg');
  private anim: Animation | null = null;
  private timer = 0;

  protected readonly spinning = signal(false);
  protected readonly many = computed(() => this.wheel.entries().length > 12);

  protected readonly slices = computed<Slice[]>(() => {
    const entries = this.wheel.entries();
    const paths = slicePaths(entries.length, RADIUS, LABEL_RADIUS);
    return entries.map((entry, i) => {
      const p = paths[i];
      // Left-half labels turned around: the wheel reads right before the first spin.
      const flip = p.labelX < 0 ? 180 : 0;
      const alt = this.wheel.mode() === 'ascendancy' && i % 2 === 1;
      const base = CLASS_COLOURS[entry.classIndex % CLASS_COLOURS.length];
      return { entry, d: p.d, fill: alt ? `color-mix(in srgb, ${base} 78%, #ffffff 8%)` : base, label: this.name(entry.name), x: p.labelX, y: p.labelY, angle: p.labelAngle + flip };
    });
  });

  protected readonly eliminatedList = computed(() => this.wheel.all().filter((e) => this.wheel.eliminated().has(e.id)));

  constructor() {
    void this.wheel.load();
    this.wheel.settle();
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      this.anim?.cancel();
      this.wheel.settle();
    });
  }

  protected name(n: ClassName): string {
    return this.data.namesMode() === 'pt' ? n.pt : n.en;
  }

  // Drawn last so its outline is not hidden under the neighbouring slices.
  protected readonly wonSlice = computed(() => {
    const id = this.spinning() ? null : this.wheel.result()?.id;
    return id ? this.slices().find((s) => s.entry.id === id) : undefined;
  });

  protected setMode(mode: WheelMode): void {
    if (!this.spinning()) this.wheel.setMode(mode);
  }

  protected toggleEliminate(ev: Event): void {
    if (!this.spinning()) this.wheel.setEliminate((ev.target as HTMLInputElement).checked);
  }

  protected reset(): void {
    if (!this.spinning()) this.wheel.reset();
  }

  protected spin(): void {
    if (this.spinning()) return;
    this.wheel.dropLastResult();
    const entries = this.wheel.entries();
    if (!entries.length) return;
    const landing = pickLanding(entries.length);
    const calm = this.motion.level() === 'off';
    const from = this.wheel.rotation();
    const to = targetRotation(from, landing, entries.length, calm ? CALM_TURNS : FULL_TURNS);
    this.spinning.set(true);
    this.wheel.startSpin(entries[landing.index], to);
    // Web Animations: the app's "no motion" CSS rule would cut a CSS transition to zero.
    const el = this.svg()?.nativeElement;
    const duration = calm ? SPIN_MS_CALM : SPIN_MS;
    this.anim?.cancel();
    this.anim = el?.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }], { duration, easing: EASE }) ?? null;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(this.timer);
      this.anim?.cancel();
      this.anim = null;
      this.spinning.set(false);
      this.wheel.settle();
    };
    // A window that is not painting (app behind the game) may never finish the animation: the timer settles it anyway.
    this.timer = window.setTimeout(done, duration + SETTLE_MS);
    this.anim?.finished.then(done, done);
  }
}
