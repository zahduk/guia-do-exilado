import { Injectable, computed, signal, untracked } from '@angular/core';
import type { ServiceItem, ServiceKind } from '../background/bridge';
import type { ServicesState } from './services.state';
import { type ListFilter, NO_FILTER, type SortBy, filterItems, listRows, playersNamed, sortItems, tierCounts } from './services-view';

const choice = () => ({ filter: signal<ListFilter>(NO_FILTER), sort: signal<SortBy>('best') });

// Kept while the app is open: leaving the screen does not undo the filters.
@Injectable({ providedIn: 'root' })
export class ServicesChoices {
  readonly service = choice();
  readonly sell = choice();
}

export type ListingsTable = ReturnType<typeof listingsTable>;

// Filter, order and rows of a list; Serviços and Mercado work the same way.
export function listingsTable(state: ServicesState, choices: ServicesChoices, kind: ServiceKind) {
  const { filter, sort } = choices[kind];
  const listed = computed(() => state.lists()[kind] ?? []);
  const grouped = computed(() => sort() === 'best');
  // Stands still until a new list, sort or filter: a row that moves by itself takes the click meant for another.
  const orderAt = computed(() => {
    listed();
    sort();
    filter();
    return untracked(state.now);
  });
  // The ones still up.
  const all = computed(() => listed().filter((s) => s.expiresAt > orderAt()));
  const now = computed(() => (grouped() ? orderAt() : state.now()));
  const shown = computed(() => sortItems(filterItems(all(), filter(), now(), state.rates(), state.typeName), sort(), state.rates(), now()));
  // The count is what picking the player will show.
  const players = computed(() => playersNamed(filterItems(all(), { ...filter(), query: '', player: null }, now(), state.rates()), filter().query));
  const patch = (change: Partial<ListFilter>): void => filter.update((f) => ({ ...f, ...change }));
  return {
    kind,
    all,
    filter: filter.asReadonly(),
    sort,
    grouped,
    rows: computed(() => listRows(shown(), now(), grouped())),
    tiers: computed(() => tierCounts(all(), filter(), now(), state.rates(), state.typeName)),
    players,
    patch,
    clear: (): void => filter.set(NO_FILTER),
    pickPlayer: (s: ServiceItem): void => patch({ player: { id: s.owner.id, name: s.character }, query: '' }),
  };
}
