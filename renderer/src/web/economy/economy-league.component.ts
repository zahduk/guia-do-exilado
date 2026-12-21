import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { LeagueStartOpts, priceIn, rankLeagueStart } from './economy-history';
import { EconomyHistoryState } from './economy-history.state';
import { EconomyState } from './economy.state';

const TOP = 50;

// "Começo de liga": what rose (or fell) the most in the first week of the last leagues; a static file shipped with the app.
@Component({
  selector: 'app-economy-league',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './economy-league.component.html',
  styleUrl: './eco2.scss',
})
export class EconomyLeagueComponent implements OnInit {
  protected readonly h = inject(EconomyHistoryState);
  protected readonly eco = inject(EconomyState);

  protected readonly opts = signal<LeagueStartOpts>({ mode: 'avg', dir: 'buy', minVol: 'mid' });
  protected readonly vols = ['low', 'mid', 'high'] as const;

  protected readonly data = this.h.leagueStart;
  protected readonly rows = computed(() => {
    const d = this.data();
    return d ? rankLeagueStart(d, this.opts()).slice(0, TOP) : [];
  });
  protected readonly leagueNames = computed(() => (this.data()?.leagues ?? []).map((l) => l.name).join(' · '));
  protected readonly total = computed(() => this.data()?.leagues.length ?? 0);

  // Exalted below one Divine, Divine above, at that day's rate.
  protected price(ex: number, div: number | null): { text: string; icon: string; alt: string } {
    const p = priceIn(ex, div);
    const name = p.unit === 'div' ? 'Divine Orb' : 'Exalted Orb';
    return { text: this.eco.fmt(p.value), icon: this.h.icon(name), alt: this.eco.nm(name) };
  }

  ngOnInit(): void {
    void this.h.loadLeagueStart();
  }

  protected set<K extends keyof LeagueStartOpts>(k: K, v: LeagueStartOpts[K]): void {
    this.opts.update((o) => ({ ...o, [k]: v }));
  }
}
