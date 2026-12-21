export interface ClassName {
  readonly en: string;
  readonly pt: string;
}

export interface ClassData extends ClassName {
  readonly ascendancies: readonly ClassName[];
}

export interface WheelEntry {
  readonly id: string;
  readonly name: ClassName;
  // Index of the class in the data: slices of one class share its colour.
  readonly classIndex: number;
  readonly className: ClassName;
}

export type WheelMode = 'class' | 'ascendancy';

export interface Landing {
  readonly index: number;
  // Where inside the slice the pointer stops, 0..1 from the slice's first border.
  readonly offset: number;
}

export const FULL_TURNS = 5;
// About a third of the spins stop right next to a border, for suspense.
const NEAR_BORDER_CHANCE = 1 / 3;
const NEAR_MIN = 0.02;
const NEAR_SPAN = 0.06;
const MIDDLE_MIN = 0.12;
const MIDDLE_SPAN = 0.76;

const isClassName = (v: unknown): v is ClassName =>
  !!v && typeof (v as ClassName).en === 'string' && !!(v as ClassName).en && typeof (v as ClassName).pt === 'string';

/** Keeps only well-formed classes from data/classes.json. */
export function parseClasses(raw: unknown): ClassData[] {
  const list = (raw as { classes?: unknown })?.classes;
  if (!Array.isArray(list)) return [];
  return list.filter(isClassName).map((c) => ({
    en: c.en,
    pt: c.pt || c.en,
    ascendancies: (Array.isArray((c as ClassData).ascendancies) ? (c as ClassData).ascendancies : []).filter(isClassName).map((a) => ({ en: a.en, pt: a.pt || a.en })),
  }));
}

export function buildEntries(classes: readonly ClassData[], mode: WheelMode): WheelEntry[] {
  if (mode === 'class') return classes.map((c, i) => ({ id: c.en, name: c, classIndex: i, className: c }));
  return classes.flatMap((c, i) => c.ascendancies.map((a) => ({ id: `${c.en}/${a.en}`, name: a, classIndex: i, className: c })));
}

export function withoutEliminated(entries: readonly WheelEntry[], eliminated: ReadonlySet<string>): WheelEntry[] {
  return entries.filter((e) => !eliminated.has(e.id));
}

export function eliminate(eliminated: ReadonlySet<string>, id: string): Set<string> {
  return new Set([...eliminated, id]);
}

/** Any slice with the same chance; the stop point is random inside it. */
export function pickLanding(count: number, rand: () => number = Math.random): Landing {
  if (count < 1) throw new Error('empty wheel');
  const index = Math.min(count - 1, Math.floor(rand() * count));
  let offset: number;
  if (rand() < NEAR_BORDER_CHANCE) {
    const near = NEAR_MIN + rand() * NEAR_SPAN;
    offset = rand() < 0.5 ? near : 1 - near;
  } else offset = MIDDLE_MIN + rand() * MIDDLE_SPAN;
  return { index, offset };
}

/** Clockwise rotation (degrees) that brings the landing point under the top pointer, always moving forward. */
export function targetRotation(current: number, landing: Landing, count: number, turns = FULL_TURNS): number {
  const slice = 360 / count;
  const wanted = (((360 - (landing.index + landing.offset) * slice) % 360) + 360) % 360;
  const now = ((current % 360) + 360) % 360;
  return current + turns * 360 + ((wanted - now + 360) % 360);
}

/** Slice under the top pointer for a given rotation (slice 0 starts at the top and they go clockwise). */
export function sliceAt(rotation: number, count: number): number {
  const angle = (((-rotation % 360) + 360) % 360) / (360 / count);
  return Math.min(count - 1, Math.floor(angle));
}

export interface SlicePath {
  readonly d: string;
  readonly labelX: number;
  readonly labelY: number;
  readonly labelAngle: number;
}

/** SVG geometry of each slice in a circle of radius `r` centred on 0,0; labels run along the radius. */
export function slicePaths(count: number, r: number, labelRadius: number): SlicePath[] {
  const out: SlicePath[] = [];
  const round = (n: number) => Math.round(n * 100) / 100;
  for (let i = 0; i < count; i++) {
    const a0 = (i / count) * 2 * Math.PI - Math.PI / 2;
    const a1 = ((i + 1) / count) * 2 * Math.PI - Math.PI / 2;
    const mid = (a0 + a1) / 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    // One slice alone is the whole circle: two half arcs.
    const d =
      count === 1
        ? `M${-r} 0A${r} ${r} 0 1 1 ${r} 0A${r} ${r} 0 1 1 ${-r} 0Z`
        : `M0 0L${round(r * Math.cos(a0))} ${round(r * Math.sin(a0))}A${r} ${r} 0 ${large} 1 ${round(r * Math.cos(a1))} ${round(r * Math.sin(a1))}Z`;
    out.push({ d, labelX: round(labelRadius * Math.cos(mid)), labelY: round(labelRadius * Math.sin(mid)), labelAngle: round((mid * 180) / Math.PI) });
  }
  return out;
}
