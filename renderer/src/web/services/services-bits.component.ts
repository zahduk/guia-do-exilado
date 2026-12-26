import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { ServiceCurrency, ServiceItem, ServiceRep, ServiceRepTier, ServiceSchedule } from '../background/bridge';
import { IconsService } from '../background/icons.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ServicesState } from './services.state';
import { CURRENCY_IMAGES, CURRENCY_NAMES, STARS, TYPE_ICONS, TYPE_IMAGES, WEEK, dayOn, fmtAmount, hoursText, inHours, toViewer } from './services-view';

// Number with the game picture of the currency next to it.
@Component({
  selector: 'app-svc-price',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="price" [class]="size()" [title]="short() ? full() : ''"
    >{{ text() }} <img [src]="img()" [alt]="name()" [title]="name()" width="26" height="26" loading="lazy"
  /></span>`,
  styleUrl: './services-bits.scss',
})
export class SvcPriceComponent {
  private i18n = inject(I18n);
  readonly amount = input.required<number>();
  readonly currency = input.required<ServiceCurrency>();
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  // Table cells: big numbers as "1.2M", the whole number on hover.
  readonly short = input(false);
  protected readonly full = computed(() => fmtAmount(this.amount(), this.i18n.lang()));
  protected readonly text = computed(() => fmtAmount(this.amount(), this.i18n.lang(), this.short()));
  protected readonly img = computed(() => CURRENCY_IMAGES[this.currency()]);
  protected readonly name = computed(() => CURRENCY_NAMES[this.currency()]);
}

@Component({
  selector: 'app-svc-rep',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="rate" [title]="'svc.rep.d' | t">
    <span class="stars" aria-hidden="true">
      @for (n of stars; track n) {
        <span [class.on]="rep().average !== null && n <= rep().average! + 0.25">★</span>
      }
    </span>
    @if (rep().average !== null) {
      <b>{{ avg() }}</b>
    }
    <small>{{ 'svc.rep.count' | t: { n: rep().count } }}</small>
  </span>`,
  styleUrl: './services-bits.scss',
})
export class SvcRepComponent {
  private i18n = inject(I18n);
  readonly rep = input.required<ServiceRep>();
  protected readonly stars = STARS;
  protected readonly avg = computed(() => fmtAmount(this.rep().average ?? 0, this.i18n.lang()));
}

// Picture of a listing: the item itself when its name is known, or its category (titles are free text).
@Component({
  selector: 'app-svc-pic',
  imports: [IconComponent],
  host: { '[class.small]': 'small()', 'aria-hidden': 'true' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (img(); as src) {
      <img [src]="src" [class.round]="src.startsWith('builds/')" alt="" loading="lazy" />
    } @else {
      <app-icon [name]="icon()" [size]="small() ? 16 : 20" />
    }`,
  styleUrl: './services-pic.scss',
})
export class SvcPicComponent {
  private icons = inject(IconsService);
  readonly type = input.required<string>();
  readonly title = input('');
  readonly small = input(false);
  protected readonly img = computed(() => (this.title() && this.icons.get(this.title().trim())) || TYPE_IMAGES[this.type()] || '');
  protected readonly icon = computed(() => TYPE_ICONS[this.type()] ?? 'star');

  constructor() {
    void this.icons.load();
  }
}

// Pill of a reputation tier; nothing below Bronze.
@Component({
  selector: 'app-svc-tier',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (tier() !== 'none') {
    <span class="tier" [attr.data-tier]="tier()">{{ 'svc.tier.' + tier() | t }}</span>
  }`,
  styleUrl: './services-bits.scss',
})
export class SvcTierComponent {
  readonly tier = input.required<ServiceRepTier>();
}

// Character, reputation tier and Discord name.
@Component({
  selector: 'app-svc-who',
  imports: [TPipe, SvcTierComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="who">
    @if (pickable()) {
      <button type="button" class="char" [title]="('svc.who.only' | t) + ' · ' + discord()" (click)="$event.stopPropagation(); pick.emit()">{{ s().character }}</button>
    } @else {
      <span class="char" [title]="discord()">{{ s().character }}</span>
    }
    <app-svc-tier [tier]="s().rep.tier" />
    @if (withRep()) {
      <span class="note" [title]="'svc.rep.d' | t">
        @if (s().rep.average !== null) {
          <b>★ {{ avg() }}</b> ·
        }
        {{ (s().rep.count === 1 ? 'svc.rep.n1' : s().rep.count || s().rep.average !== null ? 'svc.rep.n' : 'svc.rep.none') | t: { n: s().rep.count } }}
      </span>
    }
  </div>`,
  styleUrl: './services-bits.scss',
})
export class SvcWhoComponent {
  private i18n = inject(I18n);
  readonly s = input.required<ServiceItem>();
  // Rating in one line under the name, for the table.
  readonly withRep = input(false);
  // The name becomes a button that asks for this player's listings only.
  readonly pickable = input(false);
  readonly pick = output<void>();
  protected readonly discord = computed(() => `${this.i18n.t('svc.discord')}: ${this.s().owner.name}`);
  protected readonly avg = computed(() => fmtAmount(this.s().rep.average ?? 0, this.i18n.lang()));
}

// "In hours now" / "Outside hours", worked out in the viewer's clock; never "online".
@Component({
  selector: 'app-svc-hours',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="avail" [class.on]="open()" [class.said]="schedule() && under() === open()"
      ><i></i>{{ (schedule() ? (open() ? 'svc.hours.in' : 'svc.hours.out') : 'svc.hours.none') | t }}</span
    >
    @if (text()) {
      <span class="hours">{{ text() }}</span>
    }`,
  styleUrl: './services-bits.scss',
})
export class SvcHoursComponent {
  private state = inject(ServicesState);
  private i18n = inject(I18n);
  readonly schedule = input.required<ServiceSchedule | null>();
  // What the title above says; only a screen reader gets it again, until the hours turn.
  readonly under = input<boolean | null>(null);
  protected readonly open = computed(() => inHours(this.schedule(), this.state.now()));
  protected readonly text = computed(() => {
    const s = this.schedule();
    return s ? hoursText(this.i18n, toViewer(s, this.state.now())) : '';
  });
}

// Seven day boxes, lit on the days the hours start (viewer's clock).
@Component({
  selector: 'app-svc-week',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="week">
    @for (d of week; track d) {
      <span [class.on]="on(d)" [title]="'svc.day.' + d | t">{{ 'svc.dayShort.' + d | t }}</span>
    }
  </div>`,
  styleUrl: './services-bits.scss',
})
export class SvcWeekComponent {
  private state = inject(ServicesState);
  readonly schedule = input.required<ServiceSchedule>();
  protected readonly week = WEEK;
  private readonly days = computed(() => toViewer(this.schedule(), this.state.now()).days);
  protected on(d: number): boolean {
    return dayOn(this.days(), d);
  }
}
