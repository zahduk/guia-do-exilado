'use strict';
// What the Stash Tracker and the session readings share: account, league, prices and the turn to read the public tabs.
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { leagueEnded } = require('../trade/league.cjs');
const { cleanAccount, pricesUsable } = require('./patrimony.cjs');

const CURRENCY_PAGES = ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks'];
const UNIQUE_PAGES = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueSanctumRelics', 'UniqueTablets'];
// poe.ninja pages asked at the same time.
const PRICE_PARALLEL = 4;

function account() {
  return cleanAccount(shared.config?.price?.accountName);
}

// The league chosen in Settings; one that ended gives way to the current one.
function chosenLeague(leagues) {
  const chosen = String(shared.config?.price?.league || '').trim();
  return leagueEnded(chosen, leagues) ? leagues.suggested : chosen;
}

async function currentLeague() {
  const leagues = await shared.trade.leagues().catch((err) => {
    if (chosenLeague()) return null;
    throw err;
  });
  // Only the site's own list says a league ended: the stand-in one may not have them all.
  return chosenLeague(shared.trade.leagueList?.value) || leagues.suggested;
}

async function loadPrices(league, signal, types) {
  const pages = {};
  const failed = [];
  let oldest = 0;
  const queue = [...types];
  const worker = async () => {
    while (queue.length && !signal.aborted) {
      const type = queue.shift();
      try {
        // watch: false = no background refresh of these pages after the reading.
        const page = await shared.trade.ninja(league, type, false, { watch: false });
        if (!page) continue;
        pages[type] = page;
        if (page.at && (!oldest || page.at < oldest)) oldest = page.at;
      } catch (err) {
        // poe.ninja has no such page (any more): its items have no price. Every league has the Currency one.
        if (err?.status === 404 && type !== 'Currency') pages[type] = { lines: {}, rates: {} };
        else failed.push(type);
        dlog('patrimônio: preços não vieram', { type, msg: String(err?.message || err).slice(0, 120) });
      }
    }
  };
  await Promise.all(Array.from({ length: PRICE_PARALLEL }, worker));
  return { pages, failed, at: oldest || Date.now(), ok: pricesUsable(pages, types.length) };
}

const SITE = 'https://web.poecdn.com';
// The site's item list: names and pictures of what poe.ninja has no price for. Never stops a reading.
async function siteItems() {
  try {
    const { static: groups } = await shared.trade.data();
    return groups.flatMap((g) => g.entries || []).map((e) => ({ id: e.id, name: e.text, image: e.image ? SITE + e.image : '' }));
  } catch (err) {
    dlog('patrimônio: lista de itens do site não veio', { msg: String(err?.message || err).slice(0, 120) });
    return [];
  }
}

// Why a reading stopped early.
function stopReason(err) {
  if (Number(err?.retry) > 0) return { code: 'wait', retry: Math.ceil(Number(err.retry)) };
  if (err?.code === 'login' || err?.authExpired) return { code: 'login', retry: 0 };
  if (err?.code === 'blocked') return { code: 'blocked', retry: 0 };
  return { code: 'error', retry: 0 };
}

// One reading of the public tabs at a time. `first` (the Stash Tracker's click) stops a session reading and goes ahead.
let turn = null;
function takeTurn(controller, { first = false } = {}) {
  if (turn && !first) return false;
  turn?.abort();
  turn = controller;
  return true;
}
function endTurn(controller) {
  if (turn === controller) turn = null;
}
const turnTaken = () => !!turn;

module.exports = { CURRENCY_PAGES, UNIQUE_PAGES, account, chosenLeague, currentLeague, loadPrices, siteItems, stopReason, takeTurn, endTurn, turnTaken };
