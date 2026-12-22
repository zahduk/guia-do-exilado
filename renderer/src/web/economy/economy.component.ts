import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent, PageHeadTab } from '../ui/page-head.component';
import { SelectComponent } from '../ui/select.component';
import { SideNavComponent, SideNavItem } from '../ui/side-nav.component';
import { EconomyConverterComponent } from './economy-converter.component';
import { EconomyDetailComponent } from './economy-detail.component';
import { EconomyQuotesComponent } from './economy-quotes.component';
import { EconomySearchComponent } from './economy-search.component';
import { EconomyTableComponent } from './economy-table.component';
import { ActivatedRoute } from '@angular/router';
import { EconomyBynameComponent } from './economy-byname.component';
import { EconomyFlipComponent } from './economy-flip.component';
import { EconomyGambleComponent } from './economy-gamble.component';
import { agoKey } from './economy-history';
import { EconomyHistoryState } from './economy-history.state';
import { EconomyLeagueComponent } from './economy-league.component';
import { EconomyRatesComponent } from './economy-rates.component';
import { ECONOMY_MODES, EconomyMode, EconomyState, FAV_KEY, KINDS } from './economy.state';

const CLOCK_MS = 15 * 1000;
const RESULT_MS = 8 * 1000;

// Prices come through the main process; nothing is read from the game screen.
@Component({
  selector: 'app-economy',
  imports: [
    TPipe,
    IconComponent,
    SelectComponent,
    SideNavComponent,
    PageHeadComponent,
    EconomyQuotesComponent,
    EconomySearchComponent,
    EconomyTableComponent,
    EconomyDetailComponent,
    EconomyConverterComponent,
    EconomyRatesComponent,
    EconomyLeagueComponent,
    EconomyFlipComponent,
    EconomyBynameComponent,
    EconomyGambleComponent,
  ],
  providers: [EconomyState, EconomyHistoryState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './economy.component.html',
  styleUrls: ['./shared.scss', './economy.component.scss'],
})
export class EconomyComponent implements OnInit {
  private i18n = inject(I18n);
  private route = inject(ActivatedRoute);
  protected readonly state = inject(EconomyState);
  protected readonly hist = inject(EconomyHistoryState);

  private readonly updated = computed<Date | null>(() => {
    const times = this.state.times();
    const at = this.state.shownKinds().map((k) => times[k]).filter((t): t is number => t !== undefined);
    return at.length ? new Date(Math.min(...at)) : null;
  });

  private readonly now = signal(Date.now());
  // A second click with the same outcome shows it for the full time again.
  private readonly clicks = signal(0);
  protected readonly busy = computed(() => (this.usesHistory() ? this.hist.busy() : this.state.busy()));
  private readonly result = computed(() => (this.usesHistory() ? this.hist.refreshed() : this.state.refreshed()));

  // Beside the Refresh button: how old the numbers are and how the last click went.
  protected readonly status = computed<{ text: string; tone: '' | 'ok' | 'bad' }>(() => {
    if (this.busy()) return { text: this.i18n.t('eco2.upd.busy'), tone: '' };
    const result = this.result();
    if (result === 'fail') return { text: this.i18n.t('eco2.upd.fail'), tone: 'bad' };
    const at = this.usesHistory() ? this.hist.publishedAt() : (this.updated()?.getTime() ?? 0);
    if (!at) return { text: '', tone: '' };
    const { key, n } = agoKey(at, Math.max(this.now(), Date.now()));
    const age = this.i18n.t(key, { n });
    if (!result) return { text: age, tone: '' };
    return { text: `${this.i18n.t(result === 'new' ? 'eco2.upd.new' : 'eco2.upd.same')}\n${age}`, tone: 'ok' };
  });

  constructor() {
    const clock = setInterval(() => this.now.set(Date.now()), CLOCK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(clock));
    // "Already up to date" stops being true after a while: only the age stays.
    effect((onCleanup) => {
      this.clicks();
      const result = this.result();
      if (result !== 'new' && result !== 'same') return;
      const timer = setTimeout(() => {
        this.state.refreshed.set('');
        this.hist.refreshed.set('');
      }, RESULT_MS);
      onCleanup(() => clearTimeout(timer));
    });
    effect(() => {
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(this.state.favs()));
      } catch {
        /* no space left */
      }
    });
  }

  protected readonly convOptions = computed(() => this.state.currencyRows());

  protected readonly modeTabs: readonly PageHeadTab[] = [
    { id: 'currency', label: 'eco.tab.prices' },
    { id: 'rates', label: 'eco2.tab.rates' },
    { id: 'league', label: 'eco2.tab.league' },
    { id: 'flip', label: 'eco2.tab.flip' },
    { id: 'byname', label: 'eco2.tab.byname' },
    { id: 'gamble', label: 'eco2.tab.gamble' },
    { id: 'converter', label: 'eco.tab.converter' },
  ];

  // The hourly history is downloaded only when its tabs are opened (or on Refresh).
  protected readonly usesHistory = computed(() => this.state.mode() === 'rates' || this.state.mode() === 'flip');

  protected setMode(m: EconomyMode): void {
    this.state.mode.set(m);
    this.state.refreshed.set('');
    this.hist.refreshed.set('');
    if (m === 'rates' || m === 'flip') void this.hist.load();
  }

  protected refresh(): void {
    this.clicks.update((n) => n + 1);
    if (this.usesHistory()) void this.hist.load(true);
    else void this.state.refresh();
  }

  protected async setLeague(id: string): Promise<void> {
    this.hist.forget();
    const load = this.state.setLeague(id);
    if (this.usesHistory()) void this.hist.load();
    await load;
  }

  protected readonly navItems = computed<SideNavItem[]>(() => [
    { id: 'fav', icon: 'star', label: 'eco.favorites', count: this.state.favs().length },
    ...KINDS.map((k) => ({ id: k.id, icon: k.icon, label: k.label, section: k.section, image: k.image })),
  ]);

  protected readonly title = computed(() => (this.state.mode() === 'currency' && this.state.searching() ? this.i18n.t('eco.results') : ''));

  protected openView(id: string): void {
    this.state.mode.set('currency');
    this.state.filter.set('');
    void this.state.setView(id);
  }

  async ngOnInit(): Promise<void> {
    const tab = this.route.snapshot.queryParamMap.get('tab') as EconomyMode | null;
    if (tab && ECONOMY_MODES.includes(tab)) this.state.mode.set(tab);
    await this.state.start();
    if (this.usesHistory()) void this.hist.load();
  }

  protected time(): string {
    const d = this.updated();
    return d ? d.toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' }) : '';
  }

  // "2026-12-20" (day the league start file was made) in the interface language.
  protected lsDate(day: string): string {
    const [y, m, d] = day.split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d).toLocaleDateString(this.i18n.locale()) : day;
  }
}
