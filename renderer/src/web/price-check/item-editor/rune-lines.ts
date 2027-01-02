import type { ParsedItem } from '../../../parser/item-parser';
import { lineText } from '../filters/util';
import type { Augment } from '../trade/price-data.service';
import { normalizeStat, statCandidates, tradeKey } from '../trade/stat-match';

interface RuneLine {
  key: string;
  values: number[];
}

// One value per "#" of the text (an effect without "#" has a number too).
export const effectLine = (e: Augment['effects'][number]): RuneLine => ({ key: tradeKey(e.text), values: e.values.slice(0, (e.text.match(/#/g) ?? []).length) });

// The rune lines of the item, written like the effects of `pool` ("20% less" is "#% more" with -20). An effect the game writes in two lines counts as one.
export function runeLines(item: ParsedItem, pool: RuneLine[]): RuneLine[] {
  const keys = new Set(pool.map((e) => e.key));
  const known = (text: string) => statCandidates(text).find((c) => keys.has(c.key));
  const texts = item.mods.filter((m) => m.kind === 'rune').flatMap((m) => m.lines.map(lineText));
  const out: RuneLine[] = [];
  for (let i = 0; i < texts.length; i++) {
    const two = i + 1 < texts.length ? known(`${texts[i]}\n${texts[i + 1]}`) : undefined;
    out.push(two ?? known(texts[i]) ?? normalizeStat(texts[i]));
    if (two) i++;
  }
  return out;
}
