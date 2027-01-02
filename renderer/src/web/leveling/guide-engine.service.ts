import { Injectable, computed, inject, signal } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { CAMPAIGN_ACTS, ENDGAME_ACT } from './campaign-acts';
import { ENDGAME_LEVEL, leveledInMap } from './campaign-fit';
import { guideStyleOf } from './guide-style';
import { PersistedStateService } from './persisted-state.service';
import type { FlatStep, GuideProgress } from '../background/models';

const MANUAL_GRACE_MS = 2000;
const SYNC_LOOKAHEAD = 8;
// Steps removed from the guide, mapped to where a saved run should resume (1.0: Una is summoned in The Grim Tangle).
const REMOVED_STEPS: Record<string, string> = { 'a1-10': 'a1-11' };
// The road after this boss starts inside its own area, so coming back from town is not a sign that it is still alive.
const CROSSED_AGAIN = 'a1-16';

@Injectable({ providedIn: 'root' })
export class GuideEngine {
  private data = inject(DataService);
  private cfg = inject(ConfigService);
  private log = inject(LogWatcherService);
  private state = inject(PersistedStateService);

  private readonly currentId = signal<string | null>(null);
  private lastManual = 0;
  private readonly ended = signal(false);
  // Only after opening the app or switching characters.
  private allowBackward = true;
  private respawnPending = 0;
  // The game regenerates the same area on "Respawn at checkpoint" and on reload.
  private lastAreaId: string | null = null;
  // The step just left by a town portal or a look at an area ahead: coming straight back means it is not over.
  private justLeft: string | null = null;
  // A character with no saved campaign: the next campaign area says where it is.
  private unplaced = false;
  // The campaign on screen is not the one being played.
  frozen = false;

  readonly steps = computed<FlatStep[]>(() => {
    // Optional-tagged steps carry no style tag, so they follow the "Complete only" rule.
    const complete = guideStyleOf(this.cfg.config().guide.style) === 'complete';
    return this.data.allSteps().filter((s) => complete || !(s.tags ?? []).includes('optional'));
  });

  readonly index = computed(() => {
    const steps = this.steps();
    if (!steps.length) return -1;
    const id = this.currentId();
    if (!id) return 0;
    const i = steps.findIndex((s) => s.id === id);
    if (i >= 0) return i;
    // The current step was hidden by a filter: uses the next visible one in the original order.
    const all = this.data.allSteps();
    const pos = all.findIndex((s) => s.id === id);
    // A step that no longer exists (guide update): resume at the start of its act, not of the campaign.
    if (pos < 0) {
      const act = Number(/^a(\d+)-/.exec(id)?.[1]);
      const first = steps.findIndex((s) => s.act === act);
      return Math.max(0, first);
    }
    const visible = new Set(steps.map((s) => s.id));
    for (let k = pos + 1; k < all.length; k++) {
      if (visible.has(all[k].id)) return steps.findIndex((s) => s.id === all[k].id);
    }
    return steps.length - 1;
  });

  readonly current = computed<FlatStep | null>(() => this.steps()[this.index()] ?? null);
  readonly currentAct = computed(() => this.current()?.act ?? 1);
  readonly hasPrev = computed(() => this.index() > 0);
  readonly hasNext = computed(() => this.index() < this.steps().length - 1);
  readonly isLast = computed(() => this.index() === this.steps().length - 1);

  readonly acts = computed(() => [...new Set(this.data.allSteps().map((s) => s.act))].sort((a, b) => a - b));

  readonly finished = computed(() => this.ended() && this.isLast());

  stepsOfAct(act: number): FlatStep[] {
    return this.steps().filter((s) => s.act === act);
  }

  init(): void {
    const saved = this.state.get().guide.stepId;
    this.currentId.set((saved && REMOVED_STEPS[saved]) || saved);
    this.ended.set(!!this.state.get().guide.finished);
    this.log.area$.subscribe((ev) => this.onArea(ev.areaId, ev.initial));
    this.log.levelUp$.subscribe((ev) => {
      // Whoever levels up there is playing that area, not taking a look.
      this.justLeft = null;
      this.onLevel(ev.level);
    });
    this.log.login$.subscribe(() => {
      // Went back to character selection: the next one may be at another point of the campaign.
      this.allowBackward = true;
      this.respawnPending = 0;
      this.lastAreaId = null;
      this.justLeft = null;
    });
    this.log.death$.subscribe(() => (this.respawnPending = Date.now()));
  }

  snapshot(): GuideProgress {
    return { stepId: this.currentId(), finished: this.ended() };
  }

  movedByHandSince(ms: number): boolean {
    return this.lastManual > ms;
  }

  isBehind(saved: GuideProgress): boolean {
    const at = this.steps().findIndex((s) => s.id === saved.stepId);
    return at >= 0 && (this.index() < at || (!!saved.finished && !this.ended()));
  }

  // Another character took over: its saved point, or the point of the campaign it is at.
  // No level = chosen by hand: the area on screen may still be the other one's.
  takeOver(saved: GuideProgress | null, level: number | null): void {
    const areaId = this.lastAreaId;
    this.unplaced = !saved?.stepId;
    this.lastManual = 0;
    this.justLeft = null;
    const stepId = saved?.stepId ?? null;
    this.currentId.set((stepId && REMOVED_STEPS[stepId]) || stepId);
    this.ended.set(!!stepId && !!saved?.finished);
    this.state.update((s) => (s.guide = this.snapshot()), true);
    if (!areaId || level == null) return;
    if (this.unplaced) {
      if (!this.place(areaId) && level >= ENDGAME_LEVEL) this.finishAll();
    } else if (this.cfg.config().guide.autoAdvance) this.sync(areaId, false, false);
  }

  // The step of this area, or the first one of its act. False when the area is in no act.
  private place(areaId: string): boolean {
    const act = this.data.actOf(areaId);
    const steps = this.steps();
    if (!act || !steps.length) return false;
    this.unplaced = false;
    if (act >= ENDGAME_ACT) this.finishAll();
    else {
      const k = steps.findIndex((s) => s.act === act && s.area === areaId);
      this.setEnded(false);
      this.setIndex(Math.max(0, k >= 0 ? k : steps.findIndex((s) => s.act === act)), false);
    }
    return true;
  }

  private finishAll(): void {
    this.unplaced = false;
    this.setIndex(this.steps().length - 1, false);
    this.setEnded(true);
  }

  next(manual = true): void {
    if (this.hasNext()) this.setIndex(this.index() + 1, manual);
    else if (this.current()) this.setEnded(true);
  }

  private setEnded(ended: boolean): void {
    if (this.ended() === ended && !!this.state.get().guide.finished === ended) return;
    this.ended.set(ended);
    this.state.update((s) => (s.guide.finished = ended), true);
  }

  prev(): void {
    if (!this.hasPrev()) return;
    this.setIndex(this.index() - 1, true);
  }

  goTo(id: string): void {
    const i = this.steps().findIndex((s) => s.id === id);
    if (i >= 0) this.setIndex(i, true);
  }

  goToAct(act: number): void {
    const first = this.steps().find((s) => s.act === act);
    if (first) this.goTo(first.id);
  }

  reset(): void {
    this.setIndex(0, true);
  }

  private setIndex(i: number, manual: boolean): void {
    const step = this.steps()[i];
    if (!step) return;
    if (manual) this.lastManual = Date.now();
    this.unplaced = false;
    this.justLeft = null;
    if (step.id !== this.current()?.id) this.setEnded(false);
    this.currentId.set(step.id);
    this.state.update((s) => (s.guide.stepId = step.id), true);
  }

  private onLevel(level: number): void {
    if (this.frozen || this.lastManual || !this.cfg.config().guide.autoAdvance) return;
    if (!this.finished() && leveledInMap(level, this.log)) this.finishAll();
  }

  private onArea(areaId: string, initial: boolean): void {
    const prevArea = this.lastAreaId;
    this.lastAreaId = areaId;
    // Respawn after death (up to 5 min later): does not count as entering the destination.
    if (!initial && this.respawnPending && Date.now() - this.respawnPending < 5 * 60 * 1000) {
      this.respawnPending = 0;
      return;
    }
    this.respawnPending = 0;
    // The log is also read again when a setting changes: only the first read may go back.
    const backward = this.allowBackward || (initial && !prevArea);
    // Kept through the hideout (no act) right after login: the first campaign area decides.
    if (this.data.actOf(areaId)) this.allowBackward = false;
    // Same area again (Respawn at checkpoint, reload): the player did not go anywhere.
    if (!initial && prevArea === areaId) return;
    if (this.frozen) return;
    if (this.unplaced && this.place(areaId)) return;
    if (!this.cfg.config().guide.autoAdvance) return;
    if (!initial && Date.now() - this.lastManual < MANUAL_GRACE_MS) return;
    this.sync(areaId, initial, backward);
  }

  private sync(areaId: string, initial: boolean, backward: boolean): void {
    const cur = this.current();
    if (!cur) return;
    // A finished campaign only starts over for a new character: towns, Trials and old acts are visits from the endgame.
    if (this.finished()) {
      if (backward && areaId === this.steps()[0]?.area) this.setIndex(0, false);
      return;
    }

    // At the last step's destination or past its act (no guide yet, or endgame town): campaign over.
    const reached = this.data.actOf(areaId);
    if (this.isLast() && (cur.target === areaId || (!!reached && reached > cur.act))) {
      this.setEnded(true);
      return;
    }
    // Endgame town with the guide in its last act: the rest was done without it. In an earlier act it is likely another character.
    const steps = this.steps();
    if (reached && reached >= ENDGAME_ACT && cur.act === steps[steps.length - 1].act) {
      this.finishAll();
      return;
    }

    if (this.justLeft && reached && !this.data.isTown(areaId)) {
      const left = steps.findIndex((s) => s.id === this.justLeft);
      this.justLeft = null;
      if (steps[left]?.area === areaId) return this.setIndex(left, false);
    }

    // The app opened inside a side area: its step is the one being played.
    if (cur.target && cur.target === areaId && (!initial || steps[this.index() + 1]?.side)) {
      // Optional steps in other areas are passed over: the player went straight on with the main route.
      let k = this.index() + 1;
      while (k < steps.length - 1 && steps[k].tags?.includes('optional') && steps[k].area !== areaId) k++;
      this.setIndex(k, false);
      if (reached === cur.act && this.data.isTown(areaId) && cur.id !== CROSSED_AGAIN) this.justLeft = cur.id;
      return;
    }

    // Backwards only on app open or after login, so a waypoint back to an earlier act does not undo progress.
    const act = this.data.actOf(areaId);
    if (act && act <= CAMPAIGN_ACTS && act !== cur.act && (act > cur.act || backward)) {
      let k = steps.findIndex((s) => s.act === act && s.area === areaId);
      if (k < 0) k = steps.findIndex((s) => s.act === act);
      if (k >= 0) this.setIndex(k, false);
      return;
    }
    // Another character in the same act: if the area is unrelated to the current step, goes to its step.
    // The area a side one opens from is related: it is the way back.
    const wayBack = !!cur.side && steps[this.index() - 1]?.area === areaId;
    if (act && act === cur.act && backward && !wayBack && !this.data.isTown(areaId) && cur.area !== areaId && cur.target !== areaId) {
      const k = this.steps().findIndex((s) => s.act === act && s.area === areaId);
      if (k >= 0) {
        this.setIndex(k, false);
        return;
      }
    }
    if (initial) return;

    // Skipped stages: look ahead for a step in this area (towns are ignored, the player returns to them all the time).
    if (this.data.isTown(areaId) || cur.area === areaId) return;
    const start = this.index();
    for (let k = start + 1; k < Math.min(steps.length, start + 1 + SYNC_LOOKAHEAD); k++) {
      if (steps[k].area === areaId) {
        // Only towns and side areas in between, or an area that leads back here: the current step is over.
        const over = steps[k].target === cur.area || steps.slice(start + 1, k).every((s) => s.side || s.tags?.includes('optional') || this.data.isTown(s.area));
        this.setIndex(k, false);
        if (!over) this.justLeft = cur.id;
        return;
      }
    }
  }
}
