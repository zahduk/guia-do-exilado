import { Injectable, computed, inject, signal } from '@angular/core';
import type { PatrimonyProgress, PatrimonyResult, PatrimonyState, StashSetupAction, StashSetupCard } from '../../../../ipc/types';
import { bridge } from '../background/bridge';
import { I18n } from '../i18n/i18n';
import { waitText } from '../ui/wait-text';

// Lives while the app is open: a reading, its error and the open tab survive leaving the screen.
@Injectable({ providedIn: 'root' })
export class PatrimonyService {
  private i18n = inject(I18n);

  readonly state = signal<PatrimonyState | null>(null);
  readonly progress = signal<PatrimonyProgress | null>(null);
  readonly reading = signal(false);
  private readonly failure = signal<Extract<PatrimonyResult, { ok: false }> | 'failed' | null>(null);
  // Built when shown, so it follows the interface language.
  readonly error = computed(() => this.errorText(this.failure()));
  // The trade site wants the player to pass its check: the screen offers the button that opens it.
  readonly needsCheck = computed(() => {
    const f = this.failure();
    return !!f && f !== 'failed' && f.code === 'blocked';
  });

  // The setup under way, the same one as the card over the game; null = none.
  readonly setup = signal<StashSetupCard | null>(null);
  // Why the setup card did not open over the game.
  readonly setupProblem = signal('');

  readonly query = signal('');
  readonly showUnpriced = signal(false);
  readonly kind = signal('');
  readonly tab = signal('');
  private tabSeq = 0;

  constructor() {
    bridge.patrimony.onProgress((p) => {
      if (p.stage === 'done') {
        this.reading.set(false);
        this.progress.set(null);
        this.failure.set(p.failure ?? null);
        void this.load();
        return;
      }
      this.failure.set(null);
      this.progress.set(p);
      this.reading.set(true);
    });
    void this.followSetup();
  }

  private async followSetup(): Promise<void> {
    let heard = false;
    bridge.stashSetup.onState((card) => {
      heard = true;
      this.setup.set(card);
      if (!card) this.setupProblem.set('');
    });
    const card = await bridge.stashSetup.state().catch(() => null);
    // A step that came meanwhile is newer than this answer.
    if (!heard) this.setup.set(card);
  }

  async load(): Promise<void> {
    try {
      const s = await bridge.patrimony.state();
      // A notice about another account says nothing about this one.
      if (s.account !== (this.state()?.account ?? s.account)) this.failure.set(null);
      this.state.set(s);
      this.reading.set(s.reading);
      this.progress.set(s.reading ? s.progress : null);
    } catch {
      this.failure.set('failed');
    }
  }

  // The same button cancels a reading under way.
  async update(): Promise<void> {
    if (this.reading()) {
      bridge.patrimony.cancel();
      return;
    }
    this.failure.set(null);
    this.reading.set(true);
    const account = this.state()?.account;
    try {
      const r = await bridge.patrimony.refresh();
      // The account changed meanwhile: how this one ended is not about it.
      if (r.data.account !== account) return;
      this.state.set(r.data);
      if (!r.ok) this.failure.set(r);
    } catch {
      this.failure.set('failed');
    }
    this.reading.set(false);
    this.progress.set(null);
  }

  async toggleTab(name: string): Promise<void> {
    const s = this.state();
    if (!s?.saved) return;
    const off = s.saved.off.includes(name) ? s.saved.off.filter((t) => t !== name) : [...s.saved.off, name];
    // Shown at once, so a quick second click starts from this list and not from the reply still on its way.
    this.state.set({ ...s, saved: { ...s.saved, off } });
    const seq = ++this.tabSeq;
    try {
      const next = await bridge.patrimony.setTabs(off);
      if (seq === this.tabSeq) this.state.set(next);
    } catch {
      this.failure.set('failed');
      if (seq === this.tabSeq) await this.load();
    }
  }

  async setUp(): Promise<void> {
    this.setupProblem.set('');
    try {
      const r = await bridge.stashSetup.open();
      if (!r.ok) this.setupProblem.set(r.error === 'account' ? 'pat.err.account' : 'pat.setup.noGame');
    } catch {
      this.setupProblem.set('pat.err.failed');
    }
  }

  actSetup(action: StashSetupAction): void {
    this.setupProblem.set('');
    bridge.stashSetup.act(action);
  }

  openCheck(): void {
    bridge.price.openCheck();
  }

  fail(): void {
    this.failure.set('failed');
  }

  clearError(): void {
    this.setupProblem.set('');
    this.failure.set(null);
  }

  private errorText(r: Extract<PatrimonyResult, { ok: false }> | 'failed' | null): string {
    if (!r) return '';
    if (r === 'failed') return this.i18n.t('pat.err.failed');
    if (r.code === 'wait') return this.i18n.t('pat.err.wait', { t: waitText(r.retry ?? 0) });
    if (r.code === 'cancelled') return this.i18n.t('pat.err.cancelled');
    if (r.code === 'account') return this.i18n.t('pat.err.account');
    if (r.code === 'busy') return this.i18n.t('pat.err.busy');
    if (r.code === 'cooldown') return this.i18n.t('pat.err.cooldown', { n: Math.max(1, Math.ceil((r.retry ?? 0) / 60)) });
    if (r.code === 'prices') return this.i18n.t('pat.err.prices');
    return r.error;
  }
}
