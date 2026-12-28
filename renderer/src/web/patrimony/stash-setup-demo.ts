// Browser test data for #/stash-setup-card?demo=1: the same steps, with Ritual never found at first.
// The Stash Tracker shows one step at a time: #/patrimonio?demo=1&setup=step (travel, check, result, all).
import type { StashSetupAction, StashSetupCard } from '../../../../ipc/types';

const NAMES = ['Abyss', 'Breach', 'Currency', 'Delirium', 'Essence', 'Expedition', 'Fragment', 'Ritual', 'Runes', 'Gems'];
const BAD = 7;
const CHECK_MS = 2500;

const STEP_INDEX = 2;

export function demoSetupState(kind: string): StashSetupCard | null {
  const phase = kind === 'all' ? 'result' : (['step', 'travel', 'check', 'result'] as const).find((p) => p === kind);
  if (!phase) return null;
  const checked = phase === 'check' || phase === 'result';
  const stashes = NAMES.map((name, i) => ({ name, code: `~price 99 waystone-${i + 1}`, status: checked && (i !== BAD || kind === 'all') ? ('found' as const) : ('' as const) }));
  return { phase, index: STEP_INDEX, copied: false, problem: null, stashes };
}

export function demoSetup(send: (card: StashSetupCard) => void): (action: StashSetupAction) => void {
  let card: StashSetupCard = { phase: 'step', index: 0, copied: false, problem: null, stashes: NAMES.map((name, i) => ({ name, code: `~price 99 waystone-${i + 1}`, status: '' })) };
  let fixed = false;
  const set = (patch: Partial<StashSetupCard>): void => send((card = { ...card, copied: false, ...patch }));
  const leave = (status: '' | 'skipped'): void => {
    const stashes = card.stashes.map((s, i) => (i === card.index ? { ...s, status } : s));
    set(card.index < NAMES.length - 1 ? { stashes, index: card.index + 1 } : { stashes, phase: 'travel' });
  };
  setTimeout(() => set({}), 0);
  return (action) => {
    if (action === 'copy') set({ copied: true });
    else if (action === 'next') leave('');
    else if (action === 'skip') leave('skipped');
    else if (action === 'prev') set(card.phase === 'step' ? { index: Math.max(0, card.index - 1) } : { phase: 'step' });
    else if (action === 'fix') set({ phase: 'step', index: BAD });
    else if (action === 'check') {
      set({ phase: 'check' });
      setTimeout(() => {
        if (card.phase === 'check') set({ phase: 'result', stashes: card.stashes.map((s, i) => (s.status === 'skipped' || (i === BAD && !fixed) ? s : { ...s, status: 'found' })) });
        fixed = true;
      }, CHECK_MS);
    } else set({ phase: 'step', index: 0 });
  };
}
