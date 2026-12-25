import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, signal, viewChild } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { SvcTierComponent } from './services-bits.component';
import type { ListingsTable } from './services-table';
import type { PlayerMatch } from './services-view';

// Search box of a list: free text, or one player picked from the names found.
@Component({
  selector: 'app-svc-search',
  imports: [TPipe, SvcTierComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(focusin)': 'inside.set(true)', '(focusout)': 'leave($event)', '(keydown.escape)': 'closeNames($event)' },
  template: `<div class="box">
      @if (table().filter().player; as p) {
        <span class="chip">
          <span>{{ p.name }}</span>
          <button type="button" (click)="showAll()" [title]="'svc.who.all' | t" [attr.aria-label]="'svc.who.all' | t">×</button>
        </span>
      }
      <input #field type="search" [value]="table().filter().query" (input)="type($any($event.target).value)" [placeholder]="hint() | t" [attr.aria-label]="hint() | t" />
    </div>
    @if (players().length) {
      <div class="pop">
        <p>{{ 'svc.who.players' | t }}</p>
        @for (p of players(); track p.id) {
          <button type="button" (click)="pick(p)">
            <span class="name">{{ p.name }}</span>
            <app-svc-tier [tier]="p.tier" />
            <small>{{ 'svc.who.n' | t: { n: p.count } }}</small>
          </button>
        }
      </div>
    }`,
  styleUrls: ['./services-pop.scss', './services-search.component.scss'],
})
export class ServicesSearchComponent {
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly table = input.required<ListingsTable>();
  readonly placeholder = input.required<string>();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  protected readonly inside = signal(false);
  protected readonly players = computed(() => (this.inside() && !this.table().filter().player ? this.table().players() : []));
  protected readonly hint = computed(() => (this.table().filter().player ? 'svc.who.search' : this.placeholder()));

  protected type(query: string): void {
    this.inside.set(true);
    this.table().patch({ query });
  }

  protected pick(p: PlayerMatch): void {
    this.table().patch({ player: { id: p.id, name: p.name }, query: '' });
    this.focus();
  }

  protected showAll(): void {
    this.table().patch({ player: null });
    this.focus();
  }

  // Back in the box, with the names closed.
  focus(): void {
    this.field().nativeElement.focus();
    this.inside.set(false);
  }

  // Esc in a search box also erases the text: with the names open it only closes them.
  protected closeNames(e: Event): void {
    if (this.players().length) e.preventDefault();
    this.focus();
  }

  protected leave(e: FocusEvent): void {
    if (!this.host.nativeElement.contains(e.relatedTarget as Node | null)) this.inside.set(false);
  }
}
