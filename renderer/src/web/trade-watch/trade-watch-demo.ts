import type { TradeWatchState } from '../../../../ipc/types';

const staff = (name: string, typeLine: string, ilvl: number, explicitMods: string[]) => ({
  name,
  typeLine,
  baseType: typeLine,
  rarity: 'Rare',
  frameType: 2,
  ilvl,
  identified: true,
  properties: [{ name: 'Staff', values: [], displayMode: 0 }],
  requirements: [
    { name: 'Level', values: [['52', 0]], displayMode: 0 },
    { name: '[Intelligence|Int]', values: [['121', 0]], displayMode: 1 },
  ],
  implicitMods: ['Grants Skill: Level 15 [Firebolt|Firebolt]'],
  explicitMods,
});

// Sample data for `ng serve`, where the trade site cannot be reached.
export function tradeWatchDemo(): TradeWatchState {
  const now = Date.now();
  const url = 'https://www.pathofexile.com/trade2/search/poe2/Standard/demo';
  return {
    watches: [
      { id: 'w1', name: 'Staff +3', league: 'Standard', searchId: 'demo', status: 'live', error: '', found: 2, expiresAt: now + 24 * 60 * 1000, editable: true, query: null, limit: { max: 9, currency: 'divine' }, preview: { icon: '', title: ['Roaring Staff'], rarity: 'rare', sections: [[{ kind: 'explicit', text: '+3 to Level of all Spell Skills', tier: '≥ 3' }, { kind: 'explicit', text: '89% increased Spell Damage', tier: '≥ 80' }]] } },
      { id: 'w2', name: '', league: 'Standard', searchId: 'demo2', status: 'expired', error: 'Watch paused after 30 min. Renew to continue.', found: 0, expiresAt: now - 1000, editable: false, preview: null, limit: { max: 2, currency: 'divine' }, query: { stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1', value: { min: 30 } }] }], filters: { type_filters: { filters: { category: { option: 'weapon.staff' } } }, trade_filters: { filters: { price: { option: 'divine', max: 2 } } } } } },
    ],
    found: [
      { key: 'a', watchId: 'w1', watchName: 'Staff +3', at: now - 20_000, name: 'Rapture Mast', typeLine: 'Roaring Staff', icon: '', rarity: 'Rare', ilvl: 56, price: { amount: 1, currency: 'exalted', type: '~b/o' }, fee: 9383, instant: true, online: false, account: 'seller#0001', whisper: '', canWhisper: false, tokenExp: now + 4 * 60 * 1000, searchUrl: url,
        item: staff('Rapture Mast', 'Roaring Staff', 56, ['+3 to Level of all [Spell|Spell] Skills', '62% increased [Fire|Fire] [Damage|Damage]', '+38 to maximum Mana', '18% increased [Cast|Cast] Speed']) },
      { key: 'b', watchId: 'w1', watchName: 'Staff +3', at: now - 7 * 60_000, name: 'Corpse Mast', typeLine: 'Voltaic Staff', icon: '', rarity: 'Rare', ilvl: 59, price: { amount: 2, currency: 'divine', type: '~price' }, fee: null, instant: false, online: true, account: 'seller#0002', whisper: '@Seller Hi, I would like to buy your Corpse Mast Voltaic Staff listed for 2 divine in Standard', canWhisper: true, tokenExp: now - 60_000, searchUrl: url,
        item: staff('Corpse Mast', 'Voltaic Staff', 59, ['+3 to Level of all [Lightning|Lightning] [Spell|Spell] Skills', '+92 to maximum Mana', '24% increased [Critical|Critical Hit] Chance for [Spell|Spells]']) },
    ],
  };
}
