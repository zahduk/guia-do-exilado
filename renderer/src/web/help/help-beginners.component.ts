import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TPipe } from '../i18n/i18n';
import { BEGINNER_SLIDES } from './beginner-slides';

@Component({
  selector: 'app-help-beginners',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './help-beginners.component.html',
  styleUrl: './help-beginners.component.scss',
})
export class HelpBeginnersComponent {
  private router = inject(Router);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly slides = BEGINNER_SLIDES;
  protected readonly index = signal(0);
  protected readonly slide = computed(() => this.slides[this.index()]);
  // A one-item list keyed by slide id: the slide is rebuilt on change, so its entry animation plays again.
  protected readonly shown = computed(() => [this.slide()]);

  constructor() {
    // Arrows work right away, without clicking the slide first.
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.deck')?.focus({ preventScroll: true }));
  }

  protected go(i: number): void {
    this.index.set(Math.max(0, Math.min(this.slides.length - 1, i)));
  }

  protected key(ev: KeyboardEvent): void {
    const moves: Record<string, number> = { ArrowRight: this.index() + 1, ArrowLeft: this.index() - 1, Home: 0, End: this.slides.length - 1 };
    if (!(ev.key in moves)) return;
    ev.preventDefault();
    this.go(moves[ev.key]);
  }

  protected open(route: string): void {
    void this.router.navigateByUrl(route);
  }
}
