// "My League (PL12345)": never in the site's list, so it must not count as an ended one.
export const isPrivateLeague = (league: string): boolean => /\(PL\d+\)\s*$/.test(league);
