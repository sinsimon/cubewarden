/**
 * The cubewarden model. The engine ships no rules of its own: every rule comes from the user's config.
 *
 *   Filter     = { op: "and" | "or", not?, items: (Condition | Filter)[] }
 *   Condition  = { field, op, value, not? }
 *   Constraint = min | max | exact | range, with unit "percent" on counts = share of the scope.
 *   Rule       = scope + measure (count | avg of a metric | every card | curve) + optional filter + constraint + priority.
 *   Curve      = a target per mana value bucket ("2" = mana value 2, "1-3" = 1 to 3, "6+" = 6 and above) over the
 *                filtered cards. Buckets do not overlap and only the highest can be "+".
 *   Archetype  = 2 to 5 colours + name + mechanics; a mechanic is a filter with an optional constraint. It draws from
 *                nonland cards castable with its colours: cards in its colours, colourless cards, and hybrid cards
 *                that can be paid with them ({B/R} in UR, twobrid {2/R} everywhere).
 */

export type Color = "W" | "U" | "B" | "R" | "G";
export type ScopeCode = Color | "C" | "L";

export type FieldId =
  | "name" | "tag" | "type" | "text" | "keyword" | "manaCost" | "mv" | "spellMv" | "power" | "toughness"
  | "colors" | "colorCount" | "hybrid" | "set" | "rarity" | "wrDelta" | "wrRaw" | "wrArch" | "games" | "ata"
  | "ccElo" | "ccCubes" | "ccPicks" | "ccTag" | "member" | "scryfall";

export type Op = "is" | "contains" | "in" | "includes" | "within" | "matches" | "=" | "<" | "<=" | ">" | ">=";

export interface Condition {
  field: FieldId;
  op: Op;
  value: string | number | boolean | string[];
  not?: boolean;
}

export interface Filter {
  op: "and" | "or";
  not?: boolean;
  items: (Condition | Filter)[];
}

export type Constraint = (
  | { kind: "min"; min: number }
  | { kind: "max"; max: number }
  | { kind: "exact"; value: number }
  | { kind: "range"; min: number; max: number }
) & { unit?: "percent" };

/** wrArch: the WR in archetype (see archetype-wr.ts), a value only inside an archetype. */
export type Metric = "wrDelta" | "wrRaw" | "wrArch" | "ata" | "mv" | "power" | "ccElo" | "ccCubes" | "ccPicks" | "colorCount";

/**
 * One bucket of a curve: cards whose mana value (rounded down) is `mv`, from `mv` to `mvMax` when set, or `mv` and
 * above when `plus`. `mvMax` (> mv) and `plus` never go together.
 */
export interface CurveBucket {
  mv: number;
  mvMax?: number;
  plus?: boolean;
  /** Cards, or with unit "percent" a share of the cards matching the curve's filter. */
  constraint: Constraint;
}

export type Measure =
  | { kind: "count"; absolute?: boolean }
  | { kind: "avg"; metric: Metric }
  | { kind: "every"; metric?: Metric }
  | { kind: "curve"; buckets: CurveBucket[]; absolute?: boolean };

/** What a line of rule text holds: the measure, an optional filter and an optional target. */
export interface RuleBody {
  measure: Measure;
  filter: Filter | null;
  constraint: Constraint | null;
}

export type Priority = "primary" | "secondary";

export type Scope =
  | { kind: "cube" }
  | { kind: "color"; color: ScopeCode }
  | { kind: "archetype"; id: string }
  | { kind: "allColors" }
  | { kind: "allArchetypes" };

export interface Rule {
  id: string;
  name: string;
  description?: string;
  priority?: Priority;
  scope: Scope;
  measure: Measure;
  filter?: Filter | null;
  constraint?: Constraint | null;
}

export interface Mechanic {
  id: string;
  name: string;
  priority?: Priority;
  filter: Filter | null;
  constraint?: Constraint | null;
}

export interface Archetype {
  id: string;
  name: string;
  colors: string;
  description?: string;
  mechanics: Mechanic[];
}

export interface ColorConfig {
  code: ScopeCode;
  description?: string;
  mechanics: Mechanic[];
}

/**
 * A section of the About showing cube cards as images, such as the sweepers or the combat tricks. Its cards are the
 * cube cards a filter matches (read over the whole cube), the cards of mechanics and rules already in the project
 * (refs: their ids, any scope, each read in its own scope as it counts them), or both, merged. It has no target and
 * is never checked. hidden: kept but left out of the About. csvTag: its cards also get a CubeCobra tag with its name
 * in the CSV export.
 */
export interface ShowcaseEntry {
  id: string;
  name: string;
  filter?: Filter | null;
  refs?: string[];
  hidden?: boolean;
  csvTag?: boolean;
}

export interface Config {
  version: 1;
  /** xValue: what each {X} in a mana cost counts in mana value ("X counts as"); absent = 0, the official rule.
   *  description: the cube's intro, first in the About for CubeCobra. starImage: the http(s) address where the
   *  archetype star image is hosted, for the About (CubeCobra shows no other kind of image). starLink: use the
   *  cubewarden star link instead (/star.svg drawn from the archetypes in its query, always current). cubeCobraId: the
   *  cube on CubeCobra (set on import or in Cube settings), for the About's "see on CubeCobra" links. */
  cube: { name: string; targetSize?: number | null; description?: string; xValue?: number; starImage?: string; starLink?: boolean; cubeCobraId?: string };
  colors: ColorConfig[];
  archetypes: Archetype[];
  rules: Rule[];
  references?: { id: string; name: string }[];
  /** The About's showcase sections, in order (see ShowcaseEntry). */
  showcase?: ShowcaseEntry[];
}

export interface Card {
  id: string;
  name: string;
  colors: string;
  identity: string;
  manaCost: string;
  hybrid: boolean;
  type: string;
  mv: number;
  power: string | null;
  toughness: string | null;
  text: string;
  keywords: string[];
  tags: string[];
  /** The printing shown and exported: set, collector number, image, Scryfall id (see Printing). */
  set: string | null;
  number: string | null;
  rarity: string | null;
  printSets: string[];
  image: string | null;
  scryfallId?: string | null;
  /** Printings the card data has for this card, newest set first (one per set file, plus the CubeCobra list's). */
  printings?: Printing[];
  /**
   * WR Δ, in percentage points: the 17Lands adjusted WR minus the mean adjusted WR of the commons and uncommons of
   * the set the win rate comes from (wrSet). Comparable across sets; 0 = an average common or uncommon of its set.
   */
  wrDelta?: number | null;
  /** 17Lands GIH WR, a fraction (0.55). */
  wrRaw?: number | null;
  games?: number | null;
  wrSet?: string | null;
  /**
   * The card's GIH WR in the 17Lands decks of each main colours ("WB" = WB decks, splash or not), from the same set as
   * wrRaw: every combination seen, however few games (readers apply their own floor). Absent when the set's source
   * has no per-game data.
   */
  wrByDeck?: Record<string, DeckWr>;
  /** 17Lands average taken at: the mean pick number (1 = first pick of a pack) when the card was taken, from the
   *  public draft data of one set; lower = picked earlier. ataPicks = how many times it was taken there. */
  ata?: number | null;
  ataPicks?: number | null;
  /** GIH WR minus the WR the set's pick order predicts at the card's ATA, in points (see src/data/ata.ts). */
  ataResidual?: number | null;
  ccElo?: number | null;
  ccCubes?: number | null;
  ccPicks?: number | null;
  ccTags?: string[];
}

/** A card's GIH WR in decks of one main-colour combination, and delta = that WR minus those decks' own WR, in points. */
export interface DeckWr { gihWr: number; games: number; delta: number }

/**
 * One printing of a card: what a cube entry is shown and exported in. The card (oracle id) drives rules, filters
 * and win rates; the printing is only the set, collector number, image and Scryfall id.
 */
export interface Printing {
  set: string;
  number: string | null;
  scryfallId?: string | null;
  image?: string | null;
}
