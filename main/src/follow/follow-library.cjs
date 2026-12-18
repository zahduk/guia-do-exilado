'use strict';
// Build library of the Minha build tab: each character has its own builds and one of them followed. Pure: config.follow in, config.follow out.
// follow.character = character on screen ('' = builds of no character); follow.activeId = its followed build.
// follow.characters = the player's characters, each with the build it goes back to.
const MAX_CHARACTERS = 60;
const MAX_NAME = 40;
const MAX_BUILD_NAME = 80;
const RE_ID = /^[a-z0-9-]{1,64}$/;

// Control characters and repeated spaces never reach the saved name.
const clean = (v, max) =>
  (typeof v === 'string' ? v : '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
const cleanName = (v) => clean(v, MAX_NAME);
const cleanBuildName = (v) => clean(v, MAX_BUILD_NAME);
// The game never has two characters whose names differ only by case.
const sameName = (a, b) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase();
const cleanId = (v) => (typeof v === 'string' && RE_ID.test(v) ? v : '');

// Config from an older version (no characters) or edited by hand comes out usable; the '' entry always exists.
function readLibrary(follow) {
  const characters = [];
  for (const c of Array.isArray(follow?.characters) ? follow.characters : []) {
    if (!c || typeof c !== 'object' || typeof c.name !== 'string') continue;
    const name = cleanName(c.name);
    if (characters.length > MAX_CHARACTERS || characters.some((x) => sameName(x.name, name))) continue;
    characters.push({ name, activeId: cleanId(c.activeId) });
  }
  if (!characters.some((c) => !c.name)) characters.unshift({ name: '', activeId: '' });
  const at = characters.find((c) => sameName(c.name, follow?.character)) ?? characters.find((c) => !c.name);
  // activeId is what the rest of the app reads: it wins over the copy kept for the character.
  at.activeId = cleanId(follow?.activeId);
  return { character: at.name, characters };
}

const toFollow = (follow, lib) => ({
  ...(follow || {}),
  character: lib.character,
  characters: lib.characters,
  activeId: lib.characters.find((c) => c.name === lib.character)?.activeId ?? '',
});

const find = (lib, name) => lib.characters.find((c) => sameName(c.name, name)) ?? null;

// null when the character does not exist.
function selectCharacter(follow, name) {
  const lib = readLibrary(follow);
  const hit = find(lib, name);
  return hit ? toFollow(follow, { ...lib, character: hit.name }) : null;
}

// Adds the character and shows it; one that exists is only shown. null = no name or no room.
function addCharacter(follow, name) {
  const wanted = cleanName(name);
  if (!wanted) return null;
  const lib = readLibrary(follow);
  if (find(lib, wanted)) return selectCharacter(follow, wanted);
  if (lib.characters.length > MAX_CHARACTERS) return null;
  return toFollow(follow, { character: wanted, characters: [...lib.characters, { name: wanted, activeId: '' }] });
}

// Its builds are moved to "no character" by the caller.
function removeCharacter(follow, name) {
  const lib = readLibrary(follow);
  const hit = find(lib, name);
  if (!hit || !hit.name) return null;
  return toFollow(follow, { character: lib.character === hit.name ? '' : lib.character, characters: lib.characters.filter((c) => c !== hit) });
}

// Build followed by a character ('' = none). A character that is gone falls back to "no character".
function setActive(follow, name, id) {
  const lib = readLibrary(follow);
  const hit = find(lib, name) ?? find(lib, '');
  return toFollow(follow, { ...lib, characters: lib.characters.map((c) => (c === hit ? { ...c, activeId: cleanId(id) } : c)) });
}

// The build left its character (moved or deleted): no character points at it any more.
function forgetBuild(follow, id) {
  const lib = readLibrary(follow);
  return toFollow(follow, { ...lib, characters: lib.characters.map((c) => (c.activeId === id ? { ...c, activeId: '' } : c)) });
}

// What the page lists. A build of a character that is not in the list shows under "no character".
function libraryView(follow, builds) {
  const lib = readLibrary(follow);
  return {
    character: lib.character,
    characters: lib.characters.map((c) => ({ ...c })),
    builds: builds
      .map((b) => ({
        id: b.id,
        character: find(lib, b.character)?.name ?? '',
        name: b.name,
        className: b.className,
        ascendancy: b.ascendancy,
        kind: b.source.kind,
        importedAt: b.importedAt,
        stages: b.stages.length,
        hasPob: Boolean(b.pob),
      }))
      .sort((a, b) => a.importedAt - b.importedAt || (a.id < b.id ? -1 : 1)),
  };
}

Object.assign(exports, {
  MAX_CHARACTERS,
  cleanName,
  cleanBuildName,
  sameName,
  readLibrary,
  selectCharacter,
  addCharacter,
  removeCharacter,
  setActive,
  forgetBuild,
  libraryView,
});
