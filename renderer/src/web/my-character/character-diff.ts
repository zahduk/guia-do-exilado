import type { PobBuildData } from '../background/bridge';
import type { FollowSourceKind, FollowStage } from '../background/models';
import { stripTier, tierOf } from '../gems/gem-logic';

// Sites whose stages come from their own planner, not from a PoB: gems and tree may be incomplete there.
const PARTIAL_SOURCES: ReadonlySet<FollowSourceKind> = new Set(['maxroll', 'mobalytics', 'poevault']);
// Levels behind before the pasted code counts as old.
const STALE_LEVELS = 1;

export interface TreeNodeInfo {
  name: string;
  notable?: boolean;
  keystone?: boolean;
  classesStart?: readonly string[];
  ascendancyStart?: boolean;
}

interface SkillSupports {
  skill: string;
  supports: string[];
  // The character has the same support in a lower tier.
  lower: { name: string; have: string }[];
}

export interface CharacterDiff {
  partial: boolean;
  missingSkills: string[];
  missingSupports: SkillSupports[];
  hasTree: boolean;
  missingNotables: string[];
  extraNotables: string[];
  missingSmall: number;
  extraSmall: number;
}

interface GemLike {
  name: string;
  support: boolean;
  enabled?: boolean;
}

interface GroupLike {
  enabled: boolean;
  gems: GemLike[];
}

const key = (name: string) => name.trim().replace(/: \{0\}$/, '').toLowerCase();

// Supports per skill across every group (the same skill may sit in two groups); turned-off groups are alternatives.
function supportsBySkill(groups: GroupLike[]): Map<string, { skill: string; supports: Map<string, string> }> {
  const out = new Map<string, { skill: string; supports: Map<string, string> }>();
  for (const g of groups) {
    if (g.enabled === false) continue;
    const gems = g.gems.filter((x) => x.enabled !== false && x.name.trim());
    const sups = gems.filter((x) => x.support);
    for (const s of gems.filter((x) => !x.support)) {
      const entry = out.get(key(s.name)) ?? { skill: s.name, supports: new Map<string, string>() };
      for (const sup of sups) entry.supports.set(key(sup.name), sup.name);
      out.set(key(s.name), entry);
    }
  }
  return out;
}

// "Spectre" does not say the monster, so it is the same gem as any "Spectre: Rust Skeleton".
function supportsOf(skills: ReturnType<typeof supportsBySkill>, k: string): Map<string, string> | null {
  const [gem, monster] = k.split(': ');
  const same = [...skills].filter(([x]) => x === k || x === gem || (!monster && x.startsWith(gem + ': ')));
  return same.length ? new Map(same.flatMap(([, s]) => [...s.supports])) : null;
}

function activeOf<T extends { active: boolean }>(list: T[]): T | null {
  return list.find((x) => x.active) ?? list[0] ?? null;
}

function isPartialSource(kind: FollowSourceKind | null | undefined): boolean {
  return !!kind && PARTIAL_SOURCES.has(kind);
}

export function isStaleLevel(now: number | null | undefined, code: number | null | undefined): boolean {
  return typeof now === 'number' && typeof code === 'number' && code > 0 && now - code >= STALE_LEVELS;
}

// What the followed build's stage has that the character lacks (and tree points the character took elsewhere).
// nodeInfo = null while there is no tree to read (no PoB2).
export function characterDiff(
  character: PobBuildData,
  stage: FollowStage | null,
  sourceKind: FollowSourceKind | null,
  nodeInfo: ((id: number) => TreeNodeInfo | null) | null = null,
): CharacterDiff {
  const mine = supportsBySkill(activeOf(character.skillSets)?.groups ?? []);
  const wanted = supportsBySkill(stage?.groups ?? []);
  const missingSkills: string[] = [];
  const missingSupports: SkillSupports[] = [];
  for (const [k, want] of wanted) {
    const have = supportsOf(mine, k);
    if (!have) {
      missingSkills.push(want.skill);
      continue;
    }
    const row: SkillSupports = { skill: want.skill, supports: [], lower: [] };
    for (const [sk, name] of want.supports) {
      if (have.has(sk)) continue;
      const best = [...have.values()].filter((x) => key(stripTier(x)) === key(stripTier(name))).sort((x, y) => tierOf(y) - tierOf(x))[0];
      if (!best) row.supports.push(name);
      else if (tierOf(best) < tierOf(name)) row.lower.push({ name, have: best });
    }
    if (row.supports.length || row.lower.length) missingSupports.push(row);
  }

  const spec = activeOf(character.treeSpecs);
  const hasTree = !!spec && !!stage?.tree;
  const charNodes = new Set(spec?.nodes ?? []);
  const buildNodes = new Set(stage?.tree?.nodes ?? []);
  const missing = hasTree ? [...buildNodes].filter((n) => !charNodes.has(n)) : [];
  const extra = hasTree ? [...charNodes].filter((n) => !buildNodes.has(n)) : [];
  const split = (ids: number[]) => {
    const named: string[] = [];
    let small = 0;
    for (const id of ids) {
      const info = nodeInfo?.(id);
      // Not a passive point: PoB2 lists the quest rewards among them.
      if (nodeInfo && !info) continue;
      // PoB lists them among the points; the sites' planners do not.
      if (info?.classesStart?.length || info?.ascendancyStart) continue;
      if (info && (info.notable || info.keystone) && info.name) named.push(info.name);
      else small++;
    }
    return { named: [...new Set(named)].sort((a, b) => a.localeCompare(b)), small };
  };
  const m = split(missing);
  const e = split(extra);

  return {
    partial: isPartialSource(sourceKind),
    missingSkills,
    missingSupports,
    hasTree,
    missingNotables: m.named,
    extraNotables: e.named,
    missingSmall: m.small,
    extraSmall: e.small,
  };
}
