'use strict';
// Test-only stand-in for PoB2's lua51.dll, preloaded in the engine's process: the app's own code around it is the real one.
// It answers what the two Lua bridges answer, with simple numbers taken from the item text. GDE_FAKE_LUA_LOG = file with each call.
const fs = require('node:fs');

const note = (...entry) => fs.appendFileSync(process.env.GDE_FAKE_LUA_LOG, `${JSON.stringify(entry)}\n`);
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
const each = (names, value) => Object.fromEntries(names.map((name) => [name, value]));
const ELEMENTS = ['Fire', 'Cold', 'Lightning', 'Chaos'];
const metrics = (dps, over = {}) => ({
  ...each(['CombinedDPS', 'TotalDPS'], dps),
  ...each(['Physical', ...ELEMENTS].map((e) => `${e}MaximumHitTaken`), 8000),
  ...each(ELEMENTS.flatMap((e) => [`${e}Resist`, `${e}ResistMax`]), 75),
  ...{ TotalEHP: 10000, Life: 2000, EnergyShield: 0, MovementSpeedMod: 1, SpiritUnreserved: 10 },
  ...over,
});
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const dpsOf = (raw) => 1000 + Number(/Adds (\d+) Damage/.exec(raw)?.[1] ?? 0);

let build = null;
const bridge = {
  unload_build: () => ((build = null), {}),
  load_build({ path, revision }) {
    const reloaded = build?.revision !== revision;
    if (reloaded) {
      note('build loaded');
      const sets = [...fs.readFileSync(path, 'utf8').matchAll(/<ItemSet id="(\w+)"/g)].map(([, id]) => id);
      build = { path, revision, itemSet: 'default', sets: ['default', ...sets] };
    }
    return { reloaded, ...bridge.get_build_info() };
  },
  get_build_info: () => ({ metrics: metrics(1000), build: { ...build, main_skill_identity: { skill_id: 'Spark', skill_name: 'Spark' }, full_dps_skills: [] } }),
  set_active_item_set({ item_set_id }) {
    if (!build.sets.includes(item_set_id)) fail('ITEM_SET_NOT_FOUND', `unknown item set: ${item_set_id}`);
    build.itemSet = item_set_id;
    return {};
  },
  set_active_loadout: ({ name }) => fail('LOADOUT_NOT_FOUND', `no loadout ${name}`),
  list_item_sets: () => build.sets.map((id) => ({ id })),
  list_tree_sets: () => [],
  list_loadouts: () => [],
  parse_item: () => ({ item: { name: 'Ring', base_name: 'Ruby Ring', rarity: 'RARE', type: 'Ring' }, compatible_slots: ['Ring 1'], category: 'Ring' }),
  evaluate_item_slots({ slots, item_raw }) {
    if (/Crash/.test(item_raw)) {
      process.stderr.write(`PANIC: ${/Crash.*/.exec(item_raw)[0]}\n`);
      // The app reads it before it hears of the exit.
      wait(50);
      process.exit(3);
    }
    // Stuck for longer than the test waits, but not for ever: where the kill waits for the call, nothing stays behind.
    if (/Stuck/.test(item_raw)) wait(1500);
    return { baseline: { metrics: metrics(1000) }, slots: slots.map((slot) => ({ slot, slot_item: {}, candidate: { metrics: metrics(dpsOf(item_raw)) } })) };
  },
};
const trader = {
  compare_lines: () => ({ lines: [] }),
  generate_query({ slot_name }) {
    if (slot_name === 'Belt') fail('TYPE_MODS_FAILED', 'mods of Belt: broken');
    const mods = Array.from({ length: 20 }, (_, i) => ({ id: `explicit.stat_${i}`, weight: i + 1, mean_stat_diff: i + 1 }));
    const query = (type) => ({ query: { stats: [{ type, filters: mods.map(({ id }) => ({ id })) }, { type: 'not', filters: [{ id: 'explicit.stat_blocked' }] }] } });
    return { slot_name, post_body: query('weight'), anonymous_post_body: query('weight'), is_weapon: false, min_weight: 5, mod_weights: mods };
  },
  parse_url: ({ url }) => ({ league: decodeURIComponent(url).split('/').at(-2).replace(/%(?!\d)/, '%25'), post_body: { query: { stats: [] } } }),
  evaluate_results: ({ listings, is_anonymous }) => ({
    metrics: metrics(1000),
    equipped_label: `Ring do conjunto ${build.itemSet}`,
    evaluated_count: listings.length,
    is_anonymous,
    items: listings.map(({ id, spirit = 10 }) => ({ id, metrics: metrics(1100, { SpiritUnreserved: spirit }), requirements: {} })),
  }),
};

const stack = [];
const run = (name, text) => {
  const { method, params } = JSON.parse(text);
  note(method, params.item_raw ?? params.path ?? params.item_set_id ?? params.slot_name);
  const answer = (name === 'poe2value_dispatch' ? bridge : trader)[method];
  if (!answer) return '';
  try {
    return JSON.stringify({ ok: true, result: answer(params) });
  } catch (err) {
    return JSON.stringify({ ok: false, error: { code: err.code, message: err.message } });
  }
};
const lua = {
  luaL_newstate: () => 1,
  luaL_loadbuffer: (_L, buf, _size, name) => (stack.push([name, buf]), 0),
  lua_getfield: (_L, _idx, name) => stack.push(name),
  lua_pushstring: (_L, text) => stack.push(text),
  lua_pcall(_L, nargs) {
    if (!nargs) return stack.pop()[0] === '=prelude' && note('boot'), 0;
    const [name, text] = stack.splice(-2);
    return stack.push(run(name, text)), 0;
  },
  lua_tolstring: () => stack.at(-1),
  lua_settop: () => (stack.length = 0),
  lua_close: () => note('close'),
};
const koffi = {
  load: () => ({ func: (sig) => lua[/(\w+)\(/.exec(sig)[1]] ?? (() => 0) }),
  proto: () => 'LuaCFunction',
  pointer: (type) => type,
  register: () => 1,
  unregister() {},
};
const id = require.resolve('koffi');
require.cache[id] = { id, filename: id, loaded: true, exports: koffi };
