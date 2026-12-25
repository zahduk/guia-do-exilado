'use strict';
// Same rule as the price check. Offline, or for a private league "(PL12345)" the public list never shows, the chosen one still counts.
function leagueEnded(league, leagues) {
  return !!league && !!leagues?.list.length && !/\(PL\d+\)$/.test(league) && !leagues.list.some((l) => l.id === league);
}

module.exports = { leagueEnded };
