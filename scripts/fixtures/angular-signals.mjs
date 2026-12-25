// Test-only: Angular's own signals inside installTsHarness, with effects that run again only when what they read changed.
import { DOCUMENT, Injector, NgZone, computed, createEnvironmentInjector, linkedSignal, resource, signal, untracked, ɵChangeDetectionScheduler, ɵEffectScheduler, ɵINJECTOR_SCOPE, ɵNoopNgZone } from '@angular/core';
import { createWatch } from '@angular/core/primitives/signals';

const MAX_TURNS = 50;

/** Call after installTsHarness and before importing app files. `flush()` runs the pending effects, as a turn of the page does. */
export function useAngularSignals() {
  const pending = new Set();
  const effect = (fn) => {
    const watch = createWatch(fn, (w) => pending.add(w), true);
    pending.add(watch);
    return { destroy: () => (pending.delete(watch), watch.destroy()) };
  };
  const flush = () => {
    for (let turn = 0; pending.size; turn++) {
      if (turn > MAX_TURNS) throw new Error('effects keep changing what they read');
      const now = [...pending];
      pending.clear();
      now.forEach((w) => w.run());
    }
  };
  const input = Object.assign((value) => signal(value), { required: () => signal(undefined) });
  Object.assign(globalThis.__harnessModules['@angular/core'], { signal, computed, linkedSignal, untracked, effect, input });
  return { signal, flush };
}

/** Call after useAngularSignals: `resource` with Angular's own loading and reloading. Returns the turn that starts and ends the loads. */
export function useAngularResource() {
  const injector = createEnvironmentInjector(
    [
      { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
      { provide: ɵChangeDetectionScheduler, useValue: { notify() {} } },
      { provide: NgZone, useValue: new ɵNoopNgZone() },
      { provide: DOCUMENT, useValue: { getElementById: () => null } },
    ],
    Injector.NULL,
  );
  globalThis.__harnessModules['@angular/core'].resource = (options) => resource({ ...options, injector });
  return async () => {
    for (let turn = 0; turn < 3; turn++) {
      injector.get(ɵEffectScheduler).flush();
      await new Promise((r) => setImmediate(r));
    }
  };
}
