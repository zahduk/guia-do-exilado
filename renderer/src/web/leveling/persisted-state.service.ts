import { Injectable } from '@angular/core';
import { bridge } from '../background/bridge';
import type { PersistedState, SavedCampaign, TimerRun } from '../background/models';

const EMPTY: PersistedState = {
  guide: { stepId: null },
  timer: { run: null, currentAct: 1, manualPause: false },
  history: [],
  owner: '',
  unsure: false,
  characters: {},
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// A file edited by hand must not leave the window blank: a run without its acts is dropped.
const isRun = (v: unknown): v is TimerRun => isRecord(v) && Array.isArray(v['acts']);
const readRun = <T extends { run: TimerRun | null }>(timer: T): T => (isRun(timer.run) ? timer : { ...timer, run: null });

function readCharacters(raw: unknown): Record<string, SavedCampaign> {
  if (!isRecord(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, SavedCampaign>).filter(([name, c]) => name && isRecord(c) && isRecord(c.guide) && isRecord(c.timer) && Number.isFinite(c.at)).map(([name, c]) => [name, { ...c, timer: readRun(c.timer) }]),
  );
}

@Injectable({ providedIn: 'root' })
export class PersistedStateService {
  private data: PersistedState = structuredClone(EMPTY);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  async load(): Promise<PersistedState> {
    const s = await bridge.state.get();
    this.data = {
      guide: { ...EMPTY.guide, ...(s?.guide ?? {}) },
      timer: readRun({ ...EMPTY.timer, ...(s?.timer ?? {}) }),
      history: Array.isArray(s?.history) ? s.history.filter(isRun) : [],
      owner: typeof s?.owner === 'string' ? s.owner : '',
      unsure: !!s?.unsure,
      characters: readCharacters(s?.characters),
    };
    // Only after the saved state is in memory: closing earlier must not overwrite it with the empty one.
    addEventListener('beforeunload', () => void bridge.state.set(this.data));
    return this.data;
  }

  get(): PersistedState {
    return this.data;
  }

  update(fn: (s: PersistedState) => void, immediate = false): void {
    fn(this.data);
    if (immediate) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = null;
      void bridge.state.set(this.data);
      return;
    }
    // Groups writes: at most one every ~5 s while the timer runs.
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void bridge.state.set(this.data);
    }, 5000);
  }
}
