import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { Castle, CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { SelectComponent } from '../ui/select.component';
import { ACCOUNT_RE, type BestTarget, FACTIONS, enemyNeighbours, inDanger, noTargetKey } from './castles-data';
import { CastlesMedalComponent } from './castles-medal.component';
import { CastlesRowComponent } from './castles-row.component';
import { enemiesText, pct, shortNum } from './castles-text';
import { CastlesService } from './castles.service';

const MINE_SHOWN = 3;

// Over the map: the best castle to attack and the player's own. One card unfolds at a time, so both always fit.
@Component({
  selector: 'app-castles-picks',
  imports: [TPipe, SelectComponent, CastlesMedalComponent, CastlesRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-picks.component.html',
  styleUrls: ['./castles-ui.scss', './castles-over.scss', './castles-picks.component.scss'],
})
export class CastlesPicksComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly factions = FACTIONS.map((f) => ({ value: f.id, label: f.id }));
  protected readonly open = signal<'' | 'target' | 'mine'>('');
  protected readonly editing = signal(false);
  protected readonly draft = signal('');
  protected readonly bad = computed(() => !!this.draft().trim() && !ACCOUNT_RE.test(this.draft().trim()));

  protected readonly best = computed<BestTarget | null>(() => this.svc.targets()[0] ?? null);
  protected readonly noTarget = computed(() => noTargetKey(this.svc.castles(), this.svc.myFaction()));
  protected readonly others = computed(() => this.svc.targets().slice(1));

  // In danger first, then the weakest.
  private readonly own = computed(() => [...this.svc.mine()].sort((a, b) => Number(inDanger(b)) - Number(inDanger(a)) || a.strength - b.strength));
  protected readonly mineShown = computed(() => {
    const list = this.open() === 'mine' ? this.own() : this.own().slice(0, MINE_SHOWN);
    return list.map((c) => ({ c, ...this.mineSub(c), power: shortNum(this.i18n, this.svc.power(c)) }));
  });
  protected readonly mineMore = computed(() => this.own().length > MINE_SHOWN);

  protected pickFaction(f: string | number): void {
    this.svc.setFaction(f as CastleFaction);
  }

  private mineSub(c: Castle): { sub: string; tone: string } {
    if (c.underAttack) return { sub: this.i18n.t('castles.map.tag.attack'), tone: 'bad' };
    if (c.bloodMoon) return { sub: this.i18n.t('castles.map.tag.moon'), tone: 'bad' };
    return { sub: enemiesText(this.i18n, enemyNeighbours(c, this.svc.byIndex()).length), tone: 'quiet' };
  }

  protected power(c: Castle): string {
    return this.i18n.t('castles.fac.power', { n: Math.round(c.strength * 100) });
  }

  protected routes(t: BestTarget): string {
    return this.i18n.t(t.from.length === 1 ? 'castles.target.routesOne' : 'castles.target.routes', { n: t.from.length });
  }

  // Why it is worth it, when it changes the map for one of the sides.
  protected gains(t: BestTarget): string[] {
    const out: string[] = [];
    if (t.join) out.push(this.i18n.t('castles.target.join', { list: new Intl.ListFormat(this.i18n.locale(), { type: 'conjunction' }).format(t.join.map(String)) }));
    if (t.split) out.push(this.i18n.t('castles.target.split', { f: t.castle.faction, n: t.split.length }));
    return out;
  }

  protected pct(c: Castle): string {
    return pct(c.strength);
  }

  protected edit(): void {
    this.draft.set(this.svc.account());
    this.editing.set(true);
  }

  protected save(): void {
    const v = this.draft().trim();
    if (v && !ACCOUNT_RE.test(v)) return;
    this.svc.setAccount(v);
    this.editing.set(false);
  }
}
