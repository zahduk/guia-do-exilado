// My character only refreshes from a poe.ninja character; the followed build accepts more sites (follow-link.ts).
const NINJA_CHARACTER = /^https:\/\/poe\.ninja\/poe2\/(?:profile\/[^/]+\/[^/]+\/character|builds\/[^/]+\/character\/[^/]+)\/[^/]+$/;

export const isNinjaCharacter = (url: string): boolean => NINJA_CHARACTER.test(url);
