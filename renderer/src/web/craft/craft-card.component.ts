import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import { CraftDataService } from './craft-data.service';
import { apply, applyForgemark, clearMarks, essenceType, firstUnrevealed, isBound, modText, reforge, revealOptions } from './craft-engine';
import type { CraftMod, CraftSocket, Material, Rarity } from './craft-types';
import { CraftState, MAX_HISTORY } from './craft.state';

@Component({
  selector: 'app-craft-card',
  host: { style: 'display: contents' },
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-card.component.html',
  styleUrls: ['./shared.scss', './craft-card.component.scss'],
})
export class CraftCardComponent {
  protected readonly cd = inject(CraftDataService);
  protected readonly i18n = inject(I18n);
  private readonly game = inject(DataService);
  protected readonly state = inject(CraftState);

  protected readonly hoverModUid = signal<number | null>(null);

  protected readonly forgemarkHover = computed<{ uid: number; ok: boolean; why: string } | null>(() => {
    const uid = this.hoverModUid();
    const m = this.state.sel();
    const it = this.state.item();
    const d = this.state.data();
    if (uid === null || !m || m.action !== 'forgemark' || !it || !d) return null;
    const idx = it.mods.findIndex((x) => x.uid === uid);
    if (idx < 0) return null;
    const res = applyForgemark(it, d, m, idx);
    return res.ok ? { uid, ok: true, why: '' } : { uid, ok: false, why: this.i18n.t(res.key, res.params) };
  });

  protected onModLeave(uid: number): void {
    if (this.hoverModUid() === uid) this.hoverModUid.set(null);
  }

  // Keys on a socket or another button of the card already become a click there.
  protected onKey(ev: KeyboardEvent): void {
    if (ev.target !== ev.currentTarget) return;
    ev.preventDefault();
    this.applyOnItem(ev);
  }

  protected applyOnItem(ev: MouseEvent | KeyboardEvent): void {
    const m = this.state.sel();
    const it = this.state.item();
    const d = this.state.data();
    if (!m || !it || !d) return;
    const os = this.state.omens();
    const keep = this.state.keepOmens();
    const n = Math.max(1, this.state.repeat());
    let cur = it;
    let live = os;
    let done = 0;
    let res = apply(it, d, m, live, Math.random);
    let err: Extract<ReturnType<typeof apply>, { ok: false }> | null = res.ok ? null : res;
    let allAdded: CraftMod[] = [];
    let lastRemoved: CraftMod[] = [];
    let lastRerolled = false;
    const skippedCount = new Map<string, number>();
    const lastSkipped = new Set<string>();
    while (res.ok) {
      done++;
      cur = res.item;
      allAdded = res.added;
      lastRemoved = res.removed;
      lastRerolled = res.rerolled;
      lastSkipped.clear();
      if (res.skippedOmens?.length) {
        for (const id of res.skippedOmens) {
          skippedCount.set(id, (skippedCount.get(id) ?? 0) + 1);
          lastSkipped.add(id);
        }
      }
      if (done >= n) break;
      if (!keep) live = os.filter((o) => lastSkipped.has(o.id));
      res = apply(cur, d, m, live, Math.random);
      if (!res.ok) err = res;
    }
    if (!done && err) {
      this.state.say(this.i18n.t('craft.blocked', { why: this.i18n.t(err.key, err.params) }), 'err');
      this.state.shake.set(true);
      setTimeout(() => this.state.shake.set(false), 450);
      return;
    }
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), label: m.name + (done > 1 ? ` ×${done}` : '') }]);
    this.state.item.set(cur);
    this.state.used.update((u) => {
      const out = { ...u, [m.id]: (u[m.id] ?? 0) + done };
      for (const o of os) {
        const appliedCount = keep ? Math.max(0, done - (skippedCount.get(o.id) ?? 0)) : lastSkipped.has(o.id) ? 0 : 1;
        if (appliedCount > 0) out[o.id] = (out[o.id] ?? 0) + appliedCount;
      }
      return out;
    });
    if (os.length && !keep) this.state.omens.set(os.filter((o) => lastSkipped.has(o.id)));
    const ids = new Set(allAdded.map((x) => x.uid));
    if (lastRerolled) for (const x of cur.mods) ids.add(x.uid);
    this.state.flashUids(ids);
    const stopped = done < n && err ? ' · ' + this.i18n.t('craft.stoppedAt', { n: done, why: this.i18n.t(err.key, err.params) }) : '';
    this.state.say((done > 1 ? this.i18n.t('craft.appliedN', { name: this.state.shown(m.name), n: done }) + ' · ' : '') + this.resultText(m, allAdded, lastRemoved, lastRerolled) + stopped, 'ok');
    if (!ev.shiftKey) this.state.sel.set(null);
  }

  private resultText(m: Material, added: CraftMod[], removed: CraftMod[], rerolled: boolean): string {
    const lang = this.state.lang();
    const parts: string[] = [this.i18n.t('craft.applied', { name: this.state.shown(m.name) })];
    for (const x of removed) parts.push(this.i18n.t('craft.removed', { mod: modText(x, lang) }));
    for (const x of added) parts.push(x.unrevealed ? this.i18n.t('craft.addedUnrevealed') : this.i18n.t('craft.added', { mod: modText(x, lang) }));
    if (rerolled) parts.push(this.i18n.t('craft.rerolled'));
    if (m.action === 'fracture') parts.push(this.i18n.t('craft.fracturedMsg'));
    if (m.action === 'socket' && m.socket) parts.push(lang === 'pt' && m.socket.pt ? m.socket.pt : m.socket.en);
    return parts.join(' · ');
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
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), label: 'unsocket' }]);
    this.state.item.set({ ...it, socketed: it.socketed.filter((_, k) => k !== i) });
  }

  protected socketText(s: CraftSocket): string {
    return this.state.lang() === 'pt' && s.pt ? s.pt : s.en;
  }

  protected socketName(s: CraftSocket): string {
    return this.state.shown(s.name.en);
  }

  protected socketIcon(s: CraftSocket): string {
    this.cd.info();
    return this.cd.iconAny([s.name.en, essenceType(s.name.en)]);
  }

  protected markMod(uid: number, ev: Event): void {
    const m = this.state.sel();
    const it = this.state.item();
    const d = this.state.data();
    if (!m || m.action !== 'forgemark' || !it || !d) return;
    ev.stopPropagation();
    const idx = it.mods.findIndex((x) => x.uid === uid);
    if (idx < 0) return;
    const res = applyForgemark(it, d, m, idx);
    if (!res.ok) {
      this.state.say(this.i18n.t('craft.blocked', { why: this.i18n.t(res.key, res.params) }), 'err');
      this.state.shake.set(true);
      setTimeout(() => this.state.shake.set(false), 450);
      return;
    }
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), label: m.name }]);
    this.state.item.set(res.item);
    this.state.used.update((u) => ({ ...u, [m.id]: (u[m.id] ?? 0) + 1 }));
    this.state.flashUids(new Set([uid]));
    this.hoverModUid.set(null);
    this.state.say(this.i18n.t('craft.forgemarkApplied', { name: this.state.shown(m.name) }), 'ok');
    if (!(ev as MouseEvent).shiftKey) this.state.sel.set(null);
  }

  protected runReforge(ev: Event): void {
    ev.stopPropagation();
    const it = this.state.item();
    const d = this.state.data();
    if (!it || !d) return;
    const res = reforge(it, d, Math.random);
    if (!res.ok) {
      this.state.say(this.i18n.t('craft.blocked', { why: this.i18n.t(res.key, res.params) }), 'err');
      this.state.shake.set(true);
      setTimeout(() => this.state.shake.set(false), 450);
      return;
    }
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), label: 'Reforge' }]);
    this.state.item.set(res.item);
    this.state.flashUids(new Set(res.added.map((x) => x.uid)));
    this.state.say(this.i18n.t('craft.reforgeDone', { n: res.added.length }), 'ok');
  }

  protected clearAllMarks(ev: Event): void {
    ev.stopPropagation();
    const it = this.state.item();
    if (!it) return;
    this.state.history.update((h) => [...h.slice(-(MAX_HISTORY - 1)), { item: it, used: this.state.used(), label: 'Clear marks' }]);
    this.state.item.set(clearMarks(it));
  }

  protected openReveal(): void {
    const it = this.state.item();
    const d = this.state.data();
    if (!it || !d || !firstUnrevealed(it)) return;
    this.state.showReveal(it, () => revealOptions(it, d));
  }

  protected range(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i);
  }

  protected rarityName(r: Rarity): string {
    return this.game.term('rarity.' + r);
  }
}
