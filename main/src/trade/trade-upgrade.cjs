'use strict';
// Upgrader search for TradeClient: paged, with the minimum weight/count adjusted to land near 100 listings.
const tradeAuth = require('./trade-auth.cjs');
const { tr } = require('../app/lang.cjs');

const UPGRADE_WAIT_MS = 15_000;
const UPGRADE_MAX_PAGES = 10;
const UPGRADE_WEIGHT_STEPS = 5;
const UPGRADE_LOWER_BY = 16;
const UPGRADE_TOO_MANY = 10000;
const UPGRADE_MAX_ATTEMPTS = 8;

function addUpgradeSearch(TradeClient, TradeError) {
  class UpgradeSearch {
    _entryWeight(entry) {
      const pm = entry?.item?.pseudoMods?.[0];
      const line = typeof pm === 'string' ? pm : pm?.description || '';
      const m = /Sum:\s*([+-]?\d+(?:\.\d+)?)/.exec(String(line));
      return m ? Number(m[1]) : 0;
    }

    // The "Sum" of a listing comes from these weights: pages read with other ones would bring the old number.
    _weightsOf(body) {
      const groups = (body?.query?.stats || []).filter((g) => g?.type === 'weight').map((g) => g.filters);
      return groups.length ? JSON.stringify(groups) : '';
    }

    _isComplexityError(err) {
      return !!err && err.status === 400 && /too complex|complexity|exceeds|too many/i.test(String(err.message || ''));
    }

    _isUnknownSortKeyError(err) {
      return !!err && err.status === 400 && /unknown sort key/i.test(String(err.message || ''));
    }

    // "Query is too complex ... Logging in will increase this limit" is about size, not an expired login.
    _isLoginError(err) {
      if (!err || this._isComplexityError(err)) return false;
      return err.status === 401 || err.status === 403 || /logging in|log in|logged in/i.test(String(err.message || ''));
    }

    _pickCountSort(filters) {
      const list = Array.isArray(filters) ? filters : [];
      const exp = list.find((f) => typeof f?.id === 'string' && f.id.startsWith('explicit.'));
      const topId = exp?.id || (typeof list[0]?.id === 'string' ? list[0].id : '');
      return topId ? { [`stat.${topId}`]: 'desc' } : { price: 'asc' };
    }

    _reduceStatFilters(body, minFilters = 6) {
      const next = structuredClone(body);
      const stats = next?.query?.stats;
      const g0 = Array.isArray(stats) ? stats[0] : null;
      if (!g0 || (g0.type !== 'weight' && g0.type !== 'count') || !Array.isArray(g0.filters)) return null;
      const prevCount = g0.filters.length;
      if (prevCount <= minFilters) return null;
      const nextCount = Math.max(minFilters, Math.floor(prevCount / 2));
      g0.filters = g0.filters.slice(0, nextCount);
      if (g0.type === 'weight' && Number(g0.value?.min) > 0) g0.value = { ...g0.value, min: Number(g0.value.min) * (nextCount / prevCount) };
      else if (g0.type === 'count' && Number(g0.value?.min) > nextCount) g0.value = { ...g0.value, min: nextCount };
      next.query.stats = [g0, ...stats.slice(1).filter((grp) => grp && Array.isArray(grp.filters) && grp.filters.length > 0)];
      if (next.sort && typeof next.sort === 'object') {
        const kept = new Set(g0.filters.map((f) => String(f?.id || '')));
        if (Object.keys(next.sort).some((k) => k.startsWith('stat.') && !kept.has(k.slice(5)))) next.sort = this._pickCountSort(g0.filters);
      }
      return next;
    }

    // Without login a weighted sum is often too complex: "at least N of the 12 heaviest mods" instead.
    _weightToCount(body, maxFilters = 12) {
      const next = structuredClone(body);
      const stats = next?.query?.stats;
      if (!Array.isArray(stats) || stats[0]?.type !== 'weight' || !Array.isArray(stats[0].filters)) return null;
      const ranked = stats[0].filters
        .filter((f) => f?.id && Math.abs(Number(f?.value?.weight) || 0) > 1e-4)
        .sort((a, b) => Math.abs(Number(b?.value?.weight) || 0) - Math.abs(Number(a?.value?.weight) || 0));
      const top = [];
      const seen = new Set();
      for (const f of ranked) {
        if (top.length >= maxFilters) break;
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        top.push({ id: f.id });
      }
      if (!top.length) return null;
      next.query.stats = [
        { type: 'count', value: { min: Math.max(1, Math.min(3, top.length)) }, filters: top },
        ...stats.slice(1).filter((grp) => grp && Array.isArray(grp.filters) && grp.filters.length > 0),
      ];
      next.sort = this._pickCountSort(top);
      return next;
    }

    // Sign in again or pass the site's check: showing half of a list would hide that.
    _needsPlayer(err) {
      return !!err?.blocked || this._isLoginError(err);
    }

    async _fetchBatches(ids, queryId, maxFetch, anon, onProgress, body) {
      const slice = ids.slice(0, maxFetch);
      const pages = Math.max(1, Math.ceil(slice.length / 10));
      const items = [];
      for (let i = 0; i < slice.length; i += 10) {
        onProgress?.({ stage: 'fetching', page: Math.floor(i / 10) + 1, pages, fetched: items.length, total: slice.length });
        try {
          items.push(...(await this.fetchListings(slice.slice(i, i + 10), queryId, { maxWaitMs: UPGRADE_WAIT_MS, forceAnonymous: anon, weights: this._weightsOf(body) })));
        } catch (err) {
          // What already came is still worth showing.
          if (!items.length || this._needsPlayer(err)) throw err;
          return Object.assign(items, { cut: true });
        }
      }
      return items;
    }

    async _upgradeSearch(league, body, anon, isWeapon) {
      let cur = structuredClone(body);
      let converted = false;
      for (let attempt = 0; attempt < UPGRADE_MAX_ATTEMPTS; attempt++) {
        try {
          const res = await this.search(league, cur, { maxWaitMs: UPGRADE_WAIT_MS, forceAnonymous: anon, anonRetry: false });
          return { res, body: cur, converted };
        } catch (err) {
          // Only a rejected query (400) is adjusted and sent again; limits, login and network errors stop here.
          if (err?.status !== 400) throw err;
          if (anon && isWeapon && cur?.sort?.['total.dps']) {
            cur = { ...structuredClone(cur), sort: { dps: 'desc' } };
            continue;
          }
          if (this._isUnknownSortKeyError(err) && cur?.sort && Object.keys(cur.sort).some((k) => k.startsWith('stat.'))) {
            cur = { ...structuredClone(cur), sort: { price: 'asc' } };
            continue;
          }
          if (this._isComplexityError(err)) {
            if (anon && !converted && cur?.query?.stats?.[0]?.type === 'weight') {
              const next = this._weightToCount(cur, 12);
              if (next) {
                converted = true;
                this.log('upgrade: soma ponderada virou contagem', { mods: next.query.stats[0].filters.length });
                cur = next;
                continue;
              }
            }
            const reduced = this._reduceStatFilters(cur, 6);
            if (reduced) {
              this.log('upgrade: busca complexa, menos mods', { antes: cur?.query?.stats?.[0]?.filters?.length || 0, depois: reduced.query.stats[0].filters.length });
              converted = true;
              cur = reduced;
              continue;
            }
          }
          throw err;
        }
      }
      throw new TradeError(tr('A busca ficou complexa demais para o site de trade.', 'The search is too complex for the trade site.'), { status: 400 });
    }

    _withMin(body, min) {
      const next = structuredClone(body);
      next.query.stats[0].value = { ...next.query.stats[0].value, min };
      return next;
    }

    async _firstUpgradeSearch(league, postBody, anonymousPostBody, isWeapon) {
      const signedIn = (await tradeAuth.status().catch(() => ({ loggedIn: false }))).loggedIn;
      // While the site does not say who is signed in, the saved login is used, as in the price check.
      const useAuth = !!postBody && (signedIn || (await this.hasLogin()));
      const startBody = structuredClone(useAuth ? postBody : anonymousPostBody || postBody);
      // A search whose pages cannot be downloaded would be spent for nothing; one still in memory spends nothing.
      if (!this.cachedSearch(league, startBody, { forceAnonymous: !useAuth })) await this.precheck(['search', 'fetch'], UPGRADE_WAIT_MS);
      try {
        const first = await this._upgradeSearch(league, startBody, !useAuth, isWeapon);
        const usedAnonymousFallback = !useAuth && !!anonymousPostBody && !!postBody && postBody !== anonymousPostBody;
        return { ...first, useAuth, usedAnonymousFallback, sessionExpired: false };
      } catch (err) {
        if (!useAuth || !anonymousPostBody || err?.blocked || !(this._isLoginError(err) || this._isComplexityError(err))) throw err;
        // Refused before the site ever confirmed the login: it may be a visitor's cookie, with nothing to expire.
        const sessionExpired = signedIn && this._isLoginError(err);
        if (sessionExpired) tradeAuth.markMaybeExpired();
        const first = await this._upgradeSearch(league, structuredClone(anonymousPostBody), true, isWeapon);
        return { ...first, useAuth: false, usedAnonymousFallback: true, sessionExpired };
      }
    }

    // Lowers the minimum weight once when there are too few listings (the best ones come first either way), or raises it halfway to the best one at 10000+.
    // `keepMinimum`: the player typed it, so it is never lowered.
    async _adjustUpgradeWeight(league, start, maxFetch, anon, isWeapon, keepMinimum = false) {
      let { res, body } = start;
      let broad = null;
      let lowered = false;
      let cut = false;
      let refused = false;
      // The site stopped answering: what the search before found is still worth showing.
      const again = async (min) => {
        try {
          ({ res, body } = await this._upgradeSearch(league, this._withMin(body, min), anon, isWeapon));
        } catch (err) {
          if (err?.blocked || !res.result?.length) throw err;
          cut = true;
          refused = this._isLoginError(err);
        }
      };
      for (let step = 1; step < UPGRADE_WEIGHT_STEPS && !cut; step++) {
        const total = Number(res.total) || 0;
        const curMin = Number(body.query.stats[0].value?.min) || 0;
        if (total >= maxFetch && total < UPGRADE_TOO_MANY) break;
        if (total < maxFetch) {
          if (curMin <= 0.5 || broad || lowered || keepMinimum) break;
          lowered = true;
          await again(curMin / UPGRADE_LOWER_BY);
          continue;
        }
        if (!Array.isArray(res.result) || !res.result.length) break;
        let items;
        try {
          items = await this.fetchListings(res.result.slice(0, 10), res.id, { maxWaitMs: UPGRADE_WAIT_MS, forceAnonymous: anon, weights: this._weightsOf(body) });
        } catch (err) {
          if (!broad || this._needsPlayer(err)) throw err;
          // This page is asked for once more with the others; if it fails again, the wider search is shown.
          break;
        }
        broad = { id: res.id, ids: res.result, items, total, body };
        const highest = this._entryWeight(items[0]);
        if (!(highest > curMin)) break;
        await again((highest + curMin) / 2);
      }
      return { res, body, broad, cut, refused };
    }

    async _adjustUpgradeCount(league, start, maxFetch, anon, isWeapon) {
      let { res, body } = start;
      const target = Math.min(20, maxFetch);
      const stricter = [];
      for (let step = 0; step < 3; step++) {
        const curMin = Number(body.query.stats[0].value?.min) || 1;
        if ((Number(res.total) || 0) >= target || curMin <= 1) break;
        const before = res;
        try {
          ({ res, body } = await this._upgradeSearch(league, this._withMin(body, curMin - 1), anon, isWeapon));
        } catch (err) {
          if (err?.blocked || !res.result?.length) throw err;
          return { res, body, broad: null, stricter, cut: true };
        }
        if (before.result?.length) stricter.push({ id: before.id, ids: before.result, items: [] });
      }
      return { res, body, broad: null, stricter, cut: false };
    }

    async _backfillUpgrades(items, broad, maxFetch, anon, onProgress) {
      const out = [...items];
      const seen = new Set(out.map((x) => x.id));
      for (const it of broad.items) {
        if (out.length >= maxFetch) break;
        if (it?.id && !seen.has(it.id)) {
          seen.add(it.id);
          out.push(it);
        }
      }
      const need = maxFetch - out.length;
      const rest = need > 0 && !items.cut ? broad.ids.filter((id) => !seen.has(id)).slice(0, need) : [];
      if (!rest.length) return Object.assign(out, { cut: !!items.cut });
      try {
        const more = await this._fetchBatches(rest, broad.id, need, anon, onProgress, broad.body);
        return Object.assign([...out, ...more], { cut: !!more.cut });
      } catch (err) {
        if (!out.length || this._needsPlayer(err)) throw err;
        return Object.assign(out, { cut: true });
      }
    }

    async searchUpgradesPaginated({ league, postBody, anonymousPostBody, isWeapon = false, fetchPages = UPGRADE_MAX_PAGES, adjustWeight = true, keepMinimum = false, onProgress } = {}) {
      if (!postBody && !anonymousPostBody) throw new TradeError(tr('A busca veio vazia.', 'The search came out empty.'), { status: 400 });
      const maxFetch = Math.max(1, Math.min(UPGRADE_MAX_PAGES, Number(fetchPages) || UPGRADE_MAX_PAGES)) * 10;
      const first = await this._firstUpgradeSearch(league, postBody, anonymousPostBody, isWeapon);
      const type0 = first.body?.query?.stats?.[0]?.type;
      let adjusted = { res: first.res, body: first.body, broad: null, cut: false };
      if (adjustWeight && type0 === 'weight') adjusted = await this._adjustUpgradeWeight(league, first, maxFetch, !first.useAuth, isWeapon, keepMinimum);
      else if (adjustWeight && type0 === 'count') adjusted = await this._adjustUpgradeCount(league, first, maxFetch, !first.useAuth, isWeapon);
      const { res, body, broad, stricter = [], cut, refused } = adjusted;
      const sessionExpired = first.sessionExpired || (first.useAuth && !!refused);
      const authenticated = first.useAuth && !sessionExpired;
      const anon = !authenticated;

      const ids = Array.isArray(res.result) ? res.result : [];
      let items = [];
      let queryId = res.id;
      let total = Number(res.total) || 0;
      if (stricter.length) {
        // A count search comes in the order of a single mod: the listings with more of the mods may be far down the wider list.
        for (const search of [...stricter, { id: res.id, ids, items: [] }]) items = await this._backfillUpgrades(items, search, maxFetch, anon, onProgress);
      } else if (!(broad && broad.id === res.id)) {
        // Otherwise the first page of this search came with it already.
        try {
          if (ids.length) items = await this._fetchBatches(ids, res.id, maxFetch, anon, onProgress, body);
        } catch (err) {
          if (!broad?.items.length || this._needsPlayer(err)) throw err;
          items = Object.assign([], { cut: true });
          queryId = broad.id;
        }
      }
      if (broad && items.length < maxFetch) {
        const own = items.length;
        items = await this._backfillUpgrades(items, broad, maxFetch, anon, onProgress);
        // The wider search has all of them.
        if (items.length > own) total = broad.total;
      }

      return {
        queryId,
        total: total || items.length,
        fetchedCount: items.length,
        partial: cut || !!items.cut,
        items,
        finalQuery: body,
        converted: first.converted,
        usedAnonymousFallback: first.usedAnonymousFallback,
        sessionExpired,
        authenticated,
        league,
      };
    }
  }
  for (const name of Object.getOwnPropertyNames(UpgradeSearch.prototype)) {
    if (name !== 'constructor') Object.defineProperty(TradeClient.prototype, name, Object.getOwnPropertyDescriptor(UpgradeSearch.prototype, name));
  }
}

module.exports = { addUpgradeSearch };
