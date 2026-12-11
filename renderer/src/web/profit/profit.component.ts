import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent } from '../ui/page-head.component';
import {
  grossProfit,
  netProfit,
  parseProfitState,
  perHour,
  snapshotDelta,
  snapshotTotal,
  strategySummaries,
  type FarmSession,
  type ProfitState,
  type Snapshot,
} from './profit-logic';

const KEY = 'gde-profit';
const uid = () => Math.random().toString(36).slice(2, 10);

@Component({
  selector: 'app-profit',
  imports: [TPipe, FormsModule, IconComponent, PageHeadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profit.component.html',
  styleUrl: './profit.component.scss',
})
export class ProfitComponent {
  private readonly i18n = inject(I18n);

  protected readonly state = signal<ProfitState>(parseProfitState(localStorage.getItem(KEY)));

  // Snapshot form
  protected readonly league = signal('Conquerors of Wraeclast');
  protected readonly character = signal('');
  protected readonly stashDiv = signal<number | null>(null);
  protected readonly currencyDiv = signal<number | null>(null);
  protected readonly snapNote = signal('');

  // Session form
  protected readonly label = signal('');
  protected readonly minutes = signal<number | null>(60);
  protected readonly startDiv = signal<number | null>(null);
  protected readonly endDiv = signal<number | null>(null);
  protected readonly purchasesDiv = signal<number | null>(0);

  protected readonly snapshots = computed(() => this.state().snapshots);
  protected readonly sessions = computed(() => this.state().sessions);
  protected readonly strategies = computed(() => strategySummaries(this.state().sessions));
  protected readonly currentTotal = computed(() => {
    const list = this.snapshots().filter((s) => s.league === this.league().trim());
    return list.length ? snapshotTotal(list[list.length - 1]) : null;
  });
  // Bar heights for the evolution chart, relative to the richest snapshot.
  protected readonly chart = computed(() => {
    const list = this.snapshots().filter((s) => s.league === this.league().trim());
    const max = Math.max(1, ...list.map(snapshotTotal));
    return list.map((s, i) => ({ s, pct: Math.max(3, (snapshotTotal(s) / max) * 100), delta: snapshotDelta(this.snapshots(), this.snapshots().indexOf(s)) , i }));
  });

  private save(next: ProfitState): void {
    this.state.set(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Full/blocked storage: the screen still works for this session.
    }
  }

  protected addSnapshot(): void {
    const snap: Snapshot = {
      id: uid(),
      at: Date.now(),
      league: this.league().trim() || 'Conquerors of Wraeclast',
      character: this.character().trim(),
      stashDiv: Math.max(0, this.stashDiv() ?? 0),
      currencyDiv: Math.max(0, this.currencyDiv() ?? 0),
      note: this.snapNote().trim(),
    };
    this.save({ ...this.state(), snapshots: [...this.state().snapshots, snap] });
    this.snapNote.set('');
  }

  protected removeSnapshot(id: string): void {
    this.save({ ...this.state(), snapshots: this.state().snapshots.filter((s) => s.id !== id) });
  }

  protected addSession(): void {
    const session: FarmSession = {
      id: uid(),
      at: Date.now(),
      label: this.label().trim(),
      minutes: Math.max(0, this.minutes() ?? 0),
      startDiv: Math.max(0, this.startDiv() ?? 0),
      endDiv: Math.max(0, this.endDiv() ?? 0),
      purchasesDiv: Math.max(0, this.purchasesDiv() ?? 0),
    };
    this.save({ ...this.state(), sessions: [session, ...this.state().sessions] });
  }

  protected removeSession(id: string): void {
    this.save({ ...this.state(), sessions: this.state().sessions.filter((s) => s.id !== id) });
  }

  protected exportJson(): void {
    const blob = new Blob([JSON.stringify(this.state(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'guia-do-exilado-patrimonio.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  protected fmt(v: number | null): string {
    if (v === null || !Number.isFinite(v)) return '—';
    return v.toLocaleString(this.i18n.lang() === 'en' ? 'en-US' : 'pt-BR', { maximumFractionDigits: 2 });
  }

  protected signed(v: number | null): string {
    if (v === null) return '';
    return (v > 0 ? '+' : '') + this.fmt(v);
  }

  protected date(at: number): string {
    return new Date(at).toLocaleDateString(this.i18n.lang() === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit' });
  }

  protected total(s: Snapshot): number {
    return snapshotTotal(s);
  }

  protected grossPerHour(s: FarmSession): number | null {
    return perHour(grossProfit(s), s.minutes);
  }

  protected netPerHour(s: FarmSession): number | null {
    return perHour(netProfit(s), s.minutes);
  }
}
