import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import { CraftDataService } from './craft-data.service';
import { apply, firstUnrevealed, isBound, markTargets, revealOptions } from './craft-engine';
import type { CraftSocket, Rarity } from './craft-types';
import { CraftSlotsComponent } from './craft-slots.component';
import { CraftState, MAX_HISTORY } from './craft.state';
import { RuneSocketComponent } from '../ui/rune-socket.component';

@Component({
  selector: 'app-craft-card',
  host: { style: 'display: contents' },
  imports: [TPipe, NgTemplateOutlet, CraftSlotsComponent, RuneSocketComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-card.component.html',
  styleUrls: ['./shared.scss', './craft-card.component.scss'],
})
export class CraftCardComponent {
  protected readonly cd = inject(CraftDataService);
  protected readonly i18n = inject(I18n);
  private readonly game = inject(DataService);
  protected readonly state = inject(CraftState);

  // Keys on a socket or another button of the card already become a click there.
  protected onKey(ev: KeyboardEvent): void {
    if (ev.target !== ev.currentTarget) return;
    ev.preventDefault();
    this.applyOnItem(ev);
  }

  protected canMark(m: { uid: number }): boolean {
    const [mat, it] = [this.state.sel(), this.state.item()];
    return mat?.action === 'mark' && !!it && markTargets(it, mat).some((x) => x.uid === m.uid);
  }

  protected onModKey(m: { uid: number; unrevealed: boolean }, ev: KeyboardEvent): void {
    if (!this.canMark(m) && !m.unrevealed) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.onMod(m, ev);
  }

  protected onMod(m: { uid: number; unrevealed: boolean }, ev: MouseEvent | KeyboardEvent): void {
    if (this.state.sel()?.action === 'mark') {
      ev.stopPropagation();
      this.applyOnItem(ev, m.uid);
    } else if (m.unrevealed) {
      ev.stopPropagation();
      this.openReveal();
    }
  }

  protected applyOnItem(ev: MouseEvent | KeyboardEvent, target?: number): void {
    const m = this.state.sel();
    const it = this.state.item();
    const d = this.state.data();
    if (!m || !it || !d) return;
    const os = this.state.omens();
    const keep = this.state.keepOmens();
    const n = m.action === 'mark' ? 1 : Math.max(1, this.state.repeat());
    let cur = it;
    let live = os;
    let done = 0;
    let res = apply(it, d, m, live, Math.random, target);
    let err: Extract<ReturnType<typeof apply>, { ok: false }> | null = res.ok ? null : res;
    let last: Extract<ReturnType<typeof apply>, { ok: true }> | null = null;
    const unspent = (res.ok && res.unspent) || [];
    while (res.ok) {
      done++;
      cur = res.item;
      last = res;
      if (done >= n) break;
      if (!keep) live = [];
      res = apply(cur, d, m, live, Math.random);
      if (!res.ok) err = res;
    }
    if (!last) {
      if (err) this.state.say(this.i18n.t('craft.blocked', { why: this.i18n.t(err.key, err.params) }), 'err');
      this.state.shake.set(true);
      setTimeout(() => this.state.shake.set(false), 450);
      return;
    }
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), omens: os, label: m.name + (done > 1 ? ` ×${done}` : '') }]);
    this.state.item.set(cur);
    const spent = os.filter((o) => !unspent.includes(o.id));
    this.state.used.update((u) => {
      const out = { ...u, [m.id]: (u[m.id] ?? 0) + done };
      for (const o of spent) out[o.id] = (out[o.id] ?? 0) + (keep ? done : 1);
      return out;
    });
    if (os.length && !keep) this.state.omens.set(os.filter((o) => !spent.includes(o)));
    const ids = new Set(last.added.map((x) => x.uid));
    if (last.rerolled) for (const x of cur.mods) ids.add(x.uid);
    this.state.flashUids(ids);
    const stopped = done < n && err ? ' · ' + this.i18n.t('craft.stoppedAt', { n: done, why: this.i18n.t(err.key, err.params) }) : '';
    this.state.say([this.i18n.t('craft.applied', { name: done > 1 ? this.i18n.t('craft.appliedN', { name: this.state.shown(m.name), n: done }) : this.state.shown(m.name) }), this.state.resultText(m, last)].filter(Boolean).join(' · ') + stopped, 'ok');
    if (!ev.shiftKey) this.state.sel.set(null);
  }

  protected onSocketClick(i: number, ev: MouseEvent): void {
    if (this.state.sel()) return; // lets the click bubble up to the item card
    ev.stopPropagation();
    this.removeSocketed(i);
  }

  protected removeSocketed(i: number): void {
    const it = this.state.item();
    if (!it || this.state.sel() || !it.socketed[i]) return;
    if (isBound(it.socketed[i])) {
      this.state.say(this.i18n.t('craft.err.bound'), 'err');
      return;
    }
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), omens: this.state.omens(), label: 'unsocket' }]);
    this.state.item.set({ ...it, socketed: it.socketed.filter((_, k) => k !== i) });
  }

  protected socketText(s: CraftSocket): string {
    return this.state.lang() === 'pt' && s.pt ? s.pt : s.en;
  }

  protected socketName(s: CraftSocket): string {
    return this.state.shown(s.name.en);
  }

  protected openReveal(): void {
    const it = this.state.item();
    const d = this.state.data();
    if (!it || !d || !firstUnrevealed(it)) return;
    this.state.showReveal(it, () => revealOptions(it, d));
  }

  // "Armour: 100" in two tones, as in the game.
  protected pair(line: string): { label: string; value: string } {
    const at = line.indexOf(':') + 1;
    return at ? { label: line.slice(0, at), value: line.slice(at).trim() } : { label: line, value: '' };
  }

  protected rarityName(r: Rarity): string {
    return this.game.term('rarity.' + r);
  }
}
