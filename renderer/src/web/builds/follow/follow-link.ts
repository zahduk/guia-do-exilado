const enc = String.raw`[^/?#]+`;

// Same rule as canRefresh in main/src/follow/import-input.cjs (scripts/test-follow-import.mjs keeps them together): a poe.ninja character
// and the guides and planners of the build sites change over time; a PoB code kept on a site never does.
const LIVE_LINK = new RegExp(
  '^https://(?:' +
    [
      `poe\\.ninja/poe2/(?:profile/${enc}/${enc}/character|builds/${enc}/character/${enc})/${enc}`,
      `maxroll\\.gg/poe2/(?:planner/${enc}|build-guides/.+)`,
      `mobalytics\\.gg/poe-2/(?:builds/${enc}|profile/${enc}/builds/${enc})`,
      `www\\.poe-vault\\.com/poe2/(?:tools/build-planner\\?uid=.+|${enc}/${enc}/${enc})`,
    ].join('|') +
    ')$',
);

export const isLiveLink = (url: string): boolean => LIVE_LINK.test(url);
