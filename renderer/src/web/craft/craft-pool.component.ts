import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18n, TPipe } from '../i18n/i18n';
import { addManual, chaosPoolItem, essenceType, genericText, modText, poolGroups, sideOf, tierOf } from './craft-engine';
import type { CraftMod, CraftRow, Material, Rarity } from './craft-types';
import { CraftState, MAX_HISTORY } from './craft.state';
import { CraftDataService } from './craft-data.service';
import { attemptStats, chanceWithin, costStats, craftVerdict } from './craft-odds';

@Component({
  selector: 'app-craft-pool',
  host: { style: 'display: contents' },
  imports: [TPipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-pool.component.html',
  styleUrls: ['./shared.scss', './craft-pool.component.scss'],
})
export class CraftPoolComponent {
  protected readonly i18n = inject(I18n);
  protected readonly state = inject(CraftState);
  private readonly cd = inject(CraftDataService);

  // Mod family the player wants to hit, for the odds/cost panel.
  protected readonly targetKey = signal('');
  protected readonly budgetDiv = signal<number | null>(null);
  protected readonly buyDiv = signal<number | null>(null);

  protected readonly pool = computed(() => {
    const it = this.state.item();
    const d = this.state.data();
    if (!it || !d) return { groups: [], totalWeight: 0 };
    const m = this.state.sel();
    const os = this.state.omens();
    const adds = !m || ['transmute', 'augment', 'regal', 'alchemy', 'chaos', 'exalt'].includes(m.action);
    let rarity: Rarity = it.rarity;
    if (rarity === 'normal') rarity = m?.action === 'alchemy' ? 'rare' : 'magic';
    else if (rarity === 'magic' && m?.action === 'regal') rarity = 'rare';
    const side = adds && m && os.length && os.every((o) => o.actions.includes(m.action)) ? sideOf(os) : undefined;
    // Chaos: the omen picks the side that loses a modifier; the new one can land on either side.
    if (m?.action === 'chaos') return poolGroups(chaosPoolItem(it, side), d, { minLvl: m.minLvl ?? 0, rarity });
    return poolGroups(it, d, { minLvl: adds ? (m?.minLvl ?? 0) : 0, side, rarity });
  });

  protected readonly poolShown = computed(() => {
    const q = this.state.query().trim().toLowerCase();
    const s = this.state.side();
    return this.pool().groups.filter((g) => (s === 'all' || g.gen === s) && (!q || genericText(g.rows[0].row, this.state.lang()).toLowerCase().includes(q) || genericText(g.rows[0].row, 'en').toLowerCase().includes(q)));
  });

  protected readonly desecratedList = computed(() => {
    const d = this.state.data();
    if (!d) return [];
    const q = this.state.query().trim().toLowerCase();
    const m = new Map<string, { key: string; gen: number; text: string; lords: string[] }>();
    for (const r of d.desecrated) {
      const k = r.fam + '|' + r.gen;
      const g = m.get(k) ?? { key: k, gen: r.gen, text: genericText(r, this.state.lang()), lords: [] };
      if (r.lord && !g.lords.includes(r.lord)) g.lords.push(r.lord);
      m.set(k, g);
    }
    return [...m.values()].filter((g) => (this.state.side() === 'all' || g.gen === this.state.side()) && (!q || g.text.toLowerCase().includes(q))).sort((a, b) => a.gen - b.gen || a.text.localeCompare(b.text));
  });

  private originOf(mats: Material[]) {
    const q = this.state.query().trim().toLowerCase();
    return CraftState.group(mats, (m) => essenceType(m.name))
      .map((g) => ({
        type: g.key,
        name: this.state.shown(g.list[0].name),
        icons: g.list.map((m) => m.name),
        rows: g.list.map((m) => ({ id: m.id, row: m.row!, label: this.state.tierLabel(m) })),
      }))
      .filter((g) => (this.state.side() === 'all' || g.rows.some((r) => r.row.gen === this.state.side())) && (!q || g.name.toLowerCase().includes(q) || g.rows.some((r) => this.state.rowText(r.row).toLowerCase().includes(q))));
  }

  protected readonly essenceList = computed(() => this.originOf(this.state.essenceMats()));
  protected readonly alloyList = computed(() => this.originOf(this.state.alloyMats()));

  protected readonly otherList = computed(() => {
    const d = this.state.data();
    if (!d) return [];
    const q = this.state.query().trim().toLowerCase();
    return (d.sources ?? []).map((s) => {
      const fams = new Map<string, { key: string; gen: number; text: string }>();
      for (const r of s.rows) {
        const k = r.fam + '|' + r.gen;
        if (!fams.has(k)) fams.set(k, { key: k, gen: r.gen, text: genericText(r, this.state.lang()) });
      }
      const rows = [...fams.values()].filter((g) => !q || g.text.toLowerCase().includes(q)).sort((a, b) => a.gen - b.gen || a.text.localeCompare(b.text));
      return { id: s.id, title: s.title[this.state.lang()] || s.title.en, rows };
    }).filter((s) => s.rows.length);
  });

  protected readonly target = computed(() => this.pool().groups.find((g) => this.groupKey(g) === this.targetKey()) ?? null);

  // Price of one try: selected material + omens, in divines (poe.ninja via Economia).
  protected readonly costPerTryDiv = computed(() => {
    const m = this.state.sel();
    const rate = this.cd.exPerDivine();
    if (!m || !rate) return null;
    let ex = this.cd.info1(m.name)?.ex ?? null;
    if (ex === null) return null;
    for (const o of this.state.omens()) ex += this.cd.info1(o.name)?.ex ?? 0;
    return ex / rate;
  });

  protected readonly odds = computed(() => {
    const g = this.target();
    if (!g || !g.chance) return null;
    const attempts = attemptStats(g.chance);
    const cost = this.costPerTryDiv();
    const costs = cost === null ? null : costStats(g.chance, cost);
    const budget = this.budgetDiv();
    const triesInBudget = cost && budget ? Math.floor(budget / cost) : null;
    return {
      chance: g.chance,
      attempts,
      costPerTry: cost,
      costs,
      triesInBudget,
      chanceInBudget: triesInBudget === null ? null : chanceWithin(g.chance, triesInBudget),
      verdict: costs && this.buyDiv() ? craftVerdict(costs, this.buyDiv()!) : null,
    };
  });

  protected toggleTarget(key: string): void {
    this.targetKey.set(this.targetKey() === key ? '' : key);
  }

  protected fmtDiv(v: number | null | undefined): string {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return v.toLocaleString(this.i18n.locale(), { maximumFractionDigits: 2 });
  }

  protected toggleGroup(key: string): void {
    this.state.open.update((s) => {
      const n = new Set(s);
      if (!n.delete(key)) n.add(key);
      return n;
    });
  }

  protected addToItem(row: CraftRow): void {
    const it = this.state.item();
    if (!it) return;
    const res = addManual(it, row);
    if (!res.ok) {
      this.state.say(this.i18n.t('craft.blocked', { why: this.i18n.t(res.key, res.params) }), 'err');
      return;
    }
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), label: 'manual' }]);
    this.state.item.set(res.item);
    this.state.flashUids(new Set(res.added.map((m) => m.uid)));
    this.state.say(this.i18n.t('craft.manualAdded', { mod: modText(res.added[0], this.state.lang()) }), 'ok');
  }

  protected unknown(g: { rows: { row: CraftMod['row'] }[] }): boolean {
    return g.rows.some((r) => r.row.unk);
  }

  protected groupKey(g: { fam: string; gen: number }): string {
    return g.fam + '|' + g.gen;
  }

  protected pct(x: number): string {
    return (x * 100).toLocaleString(this.i18n.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  }

  protected tierNo(row: { fam: string; gen: 1 | 2; lvl: number }): number {
    return tierOf(this.state.tm(), row as never);
  }

  protected groupText(g: { rows: { row: CraftMod['row'] }[] }): string {
    return genericText(g.rows[0].row, this.state.lang());
  }
}
