import { ChangeDetectionStrategy, Component, ElementRef, HostListener, afterNextRender, computed, effect, inject, output, signal } from '@angular/core';
import type { ServiceCurrency, ServiceDraft, ServiceEta, ServiceKind } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { IconComponent } from '../ui/icon.component';
import { SvcPriceComponent } from './services-bits.component';
import { ServicesState } from './services.state';
import { CURRENCIES, CURRENCY_IMAGES, CURRENCY_NAMES, ETAS, MAX_ACTIVE, WEEK, dayOn, typeKey, typesOf, wholeOf } from './services-view';

const KINDS: readonly ServiceKind[] = ['service', 'sell'];
const MAX_AMOUNT = 1e6;
const MAX_QTY = 100000;
const WEEKDAYS = 62;
const TITLE = [3, 60] as const;
const NEEDS_MAX = 80;
const DETAILS_MAX = 300;

const toMin = (hhmm: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};
const toClock = (min: number): string => [Math.floor(min / 60) % 24, min % 60].map((n) => String(n).padStart(2, '0')).join(':');
// Without a thousands mark, which the field refuses.
const typed = (n: number, lang: string): string => String(n).replace('.', lang === 'en' ? '.' : ',');
// "0,5" or "0.5", up to 2 places: "1.500" may mean a thousand, so it is refused instead of going out as 1.5.
const priceOf = (text: string): number => (/^\d*[.,]?\d{0,2}$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN);
// On Discord the player types the league, and the server takes any case.
const sameLeague = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

// The "new listing" window: service or bulk sale, always from a verified character.
@Component({
  selector: 'app-services-create',
  imports: [BusyDirective, TPipe, IconComponent, SelectComponent, SvcPriceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './services-create.component.html',
  styleUrls: ['./services-shared.scss', './services-create.component.scss'],
})
export class ServicesCreateComponent {
  protected readonly state = inject(ServicesState);
  private i18n = inject(I18n);
  readonly closed = output<boolean>();

  protected readonly kinds = KINDS;
  protected readonly currencies = CURRENCIES;
  protected readonly currencyImages = CURRENCY_IMAGES;
  protected readonly currencyNames = CURRENCY_NAMES;
  protected readonly week = WEEK;
  protected readonly limits = { title: TITLE[1], needs: NEEDS_MAX, details: DETAILS_MAX };
  protected readonly maxActive = MAX_ACTIVE;

  // An ended ad being posted again fills the fields.
  private readonly from0 = this.state.creatingFrom();
  protected readonly kind = signal<ServiceKind>(this.from0?.kind ?? (this.state.view() === 'market' ? 'sell' : 'service'));
  protected readonly type = signal<string>(this.from0?.type ?? '');
  // Chosen by hand; until then, the character of the ad posted again, or the one of the league on screen.
  protected readonly pickedLink = signal(0);
  protected readonly title = signal(this.from0?.title ?? '');
  // The fields keep the text as typed: writing the number back would erase it halfway ("0.").
  protected readonly qtyText = signal(String(this.from0?.qty ?? 100));
  protected readonly minQtyText = signal(String(this.from0?.minQty ?? 10));
  protected readonly amountText = signal(typed(this.from0?.amount ?? 1, this.i18n.lang()));
  protected readonly qty = computed(() => wholeOf(this.qtyText()));
  protected readonly minQty = computed(() => wholeOf(this.minQtyText()));
  protected readonly amount = computed(() => priceOf(this.amountText()));
  protected readonly currency = signal<ServiceCurrency>(this.from0?.currency ?? 'divine');
  protected readonly eta = signal<ServiceEta>(this.from0?.eta ?? '30m');
  protected readonly needs = signal(this.from0?.needs ?? '');
  protected readonly days = signal(this.from0?.schedule?.days ?? WEEKDAYS);
  protected readonly from = signal(toClock(this.from0?.schedule?.fromMin ?? 19 * 60));
  protected readonly to = signal(toClock(this.from0?.schedule?.toMin ?? 23 * 60));
  protected readonly details = signal(this.from0?.details ?? '');

  private pressedOut = false;

  protected readonly bulk = computed(() => this.kind() !== 'service');
  protected readonly publishing = computed(() => this.state.busy() === 'create');
  protected readonly full = computed(() => this.state.fullKinds()[this.kind()]);
  protected readonly links = computed(() => this.state.verifiedLinks());
  private readonly link = computed(() => {
    const links = this.links();
    return links.find((l) => l.id === this.pickedLink()) ?? links.find((l) => l.character === this.from0?.character && !this.leagueEnded(l.league)) ?? links.find((l) => sameLeague(l.league, this.state.league())) ?? links[0];
  });
  protected readonly linkId = computed(() => this.link()?.id ?? 0);
  // The listing goes to the character's league, which may have ended.
  protected readonly leagueWarning = computed(() => {
    const league = this.link()?.league;
    const shown = this.state.league();
    if (!league || !shown || sameLeague(league, shown)) return null;
    return { key: this.leagueEnded(league) ? 'svc.new.league.gone' : 'svc.new.league.other', league };
  });
  protected readonly typeOptions = computed<SelectOption[]>(() => typesOf(this.kind()).map((t) => ({ value: t, label: this.i18n.t(typeKey(this.kind(), t)) })));
  protected readonly linkOptions = computed<SelectOption[]>(() => this.links().map((l) => ({ value: l.id, label: `${l.character} · ${l.league}` })));
  protected readonly etaOptions = computed<SelectOption[]>(() => ETAS.map((e) => ({ value: e, label: this.i18n.t('svc.eta.' + e) })));

  protected readonly problem = computed(() => {
    const title = this.title().trim();
    if (title.length < TITLE[0]) return 'svc.new.err.title';
    const a = this.amount();
    if (!Number.isFinite(a) || a <= 0 || a > MAX_AMOUNT) return 'svc.new.err.price';
    if (this.bulk()) {
      const q = this.qty();
      const m = this.minQty();
      if (!Number.isInteger(q) || q < 1 || q > MAX_QTY || !Number.isInteger(m) || m < 1 || m > q) return 'svc.new.err.qty';
    }
    if (!this.days()) return 'svc.new.err.days';
    if (toMin(this.from()) < 0 || toMin(this.to()) < 0) return 'svc.new.err.hours';
    return '';
  });

  private leagueEnded(league: string): boolean {
    const leagues = this.state.leagues();
    return leagues.length > 0 && !leagues.some((o) => sameLeague(String(o.value), league));
  }

  private readonly opener = document.activeElement as HTMLElement | null;

  constructor() {
    // Tab goes on inside the dialog, not in the page behind it.
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => host.nativeElement.querySelector<HTMLElement>('.modal')?.focus({ preventScroll: true }));
    effect(() => {
      const types = typesOf(this.kind());
      if (!types.includes(this.type())) this.type.set(types[0]);
    });
  }

  ngOnDestroy(): void {
    if (this.opener?.isConnected) this.opener.focus();
  }

  @HostListener('document:keydown.escape')
  protected escape(): void {
    if (!this.state.busy()) this.close();
  }

  // A method, not an expression: a template listener that ends in false cancels the event, and no field in here would get the cursor.
  protected press(ev: Event): void {
    this.pressedOut = ev.target === ev.currentTarget;
  }

  // Selecting a field's text and letting go out here is a click too: it must not throw the draft away.
  protected outside(): void {
    if (this.pressedOut) this.close();
  }

  // Closing mid-publish would hide the result of a request already sent.
  protected close(): void {
    if (!this.publishing()) this.closed.emit(false);
  }

  protected dayOn(d: number): boolean {
    return dayOn(this.days(), d);
  }

  protected toggleDay(d: number): void {
    this.days.update((m) => m ^ (1 << d));
  }

  protected async publish(): Promise<void> {
    if (this.full() || this.problem() || !this.linkId()) return;
    const draft: ServiceDraft = {
      linkId: this.linkId(),
      kind: this.kind(),
      type: this.type() as ServiceDraft['type'],
      title: this.title().trim(),
      amount: Math.round(this.amount() * 100) / 100,
      currency: this.currency(),
      days: this.days(),
      fromMin: toMin(this.from()),
      toMin: toMin(this.to()),
      // Minutes east of UTC, the same sign the server uses.
      tz: -new Date().getTimezoneOffset(),
      details: this.details().trim(),
      ...(this.bulk() ? { qty: this.qty(), minQty: this.minQty() } : { eta: this.eta(), needs: this.needs().trim() }),
    };
    if (!(await this.state.create(draft))) return;
    if (this.from0) this.state.forgetAd(this.from0.id);
    this.closed.emit(true);
  }
}
