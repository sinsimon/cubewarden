/** Filter fields, the operators each one accepts, and the metrics rules can average. */
import type { FieldId, Metric, Op } from "./model.ts";

export type DataSource = "cards" | "tags" | "wrDelta" | "wrRaw" | "wrArch" | "ata" | "cubecobra" | "cube" | "config";

export interface FieldInfo {
  id: FieldId;
  label: string;
  type: "text" | "tag" | "keyword" | "number" | "colors" | "bool" | "set" | "rarity" | "percent" | "member" | "query";
  ops: Op[];
  source: DataSource;
  hint?: string;
}

const NUM_OPS: Op[] = ["=", "<", "<=", ">", ">="];

export const FIELDS: FieldInfo[] = [
  { id: "name", label: "Name", type: "text", ops: ["is", "contains"], source: "cards" },
  { id: "tag", label: "Oracle tag", type: "tag", ops: ["is"], source: "tags", hint: "Scryfall Tagger functional tag, e.g. removal-creature" },
  { id: "type", label: "Type line", type: "text", ops: ["contains"], source: "cards" },
  { id: "text", label: "Rules text", type: "text", ops: ["contains"], source: "cards" },
  { id: "keyword", label: "Keyword", type: "keyword", ops: ["is"], source: "cards" },
  { id: "manaCost", label: "Mana cost", type: "text", ops: ["contains"], source: "cards" },
  { id: "mv", label: "Mana value", type: "number", ops: NUM_OPS, source: "cards", hint: "{2/X} counts 1.5, rounded down; each {X} in the mana cost counts the cube's \"X counts as\" value (0 by default)" },
  { id: "spellMv", label: "Spell mana value", type: "number", ops: NUM_OPS, source: "cards", hint: "every mana value the card can be cast for as a noncreature spell: its own, its adventure/omen/spell side, kicker, flashback and other recasts; an X spell goes up from its value with X = the cube's \"X counts as\" (0 by default); creatures and lands have none" },
  { id: "power", label: "Power", type: "number", ops: NUM_OPS, source: "cards" },
  { id: "toughness", label: "Toughness", type: "number", ops: NUM_OPS, source: "cards" },
  { id: "colors", label: "Colours", type: "colors", ops: ["is", "includes", "within"], source: "cards", hint: "value '@scope' = the colours of the colour/archetype being checked" },
  { id: "colorCount", label: "Number of colours", type: "number", ops: NUM_OPS, source: "cards" },
  { id: "hybrid", label: "Hybrid", type: "bool", ops: ["is"], source: "cards" },
  { id: "set", label: "Printed in set", type: "set", ops: ["is", "in"], source: "cards" },
  { id: "rarity", label: "Rarity", type: "rarity", ops: ["is", "in"], source: "cards" },
  { id: "wrDelta", label: "WR Δ", type: "number", ops: NUM_OPS, source: "wrDelta", hint: "points above (+) or below (−) the average common or uncommon of the card's set, e.g. 1.5 or -1" },
  { id: "wrRaw", label: "Raw WR (GIH)", type: "percent", ops: NUM_OPS, source: "wrRaw" },
  { id: "wrArch", label: "WR in archetype", type: "number", ops: NUM_OPS, source: "wrArch", hint: "points above (+) or below (−) the 17Lands decks of the archetype's colours, e.g. 2 or -1; only inside an archetype" },
  { id: "games", label: "17Lands games", type: "number", ops: NUM_OPS, source: "wrRaw" },
  { id: "ata", label: "ATA (average pick)", type: "number", ops: NUM_OPS, source: "ata", hint: "17Lands average pick when taken, 1 = first pick of a pack; lower = picked earlier, e.g. ata<=3" },
  { id: "ccElo", label: "CubeCobra ELO", type: "number", ops: NUM_OPS, source: "cubecobra" },
  { id: "ccCubes", label: "CubeCobra cubes", type: "number", ops: NUM_OPS, source: "cubecobra", hint: "number of CubeCobra cubes that include the card" },
  { id: "ccPicks", label: "CubeCobra picks", type: "number", ops: NUM_OPS, source: "cubecobra" },
  { id: "ccTag", label: "CubeCobra tag", type: "text", ops: ["is"], source: "cube", hint: "a tag the card has in the imported CubeCobra cube" },
  { id: "member", label: "Mechanic member", type: "member", ops: ["is"], source: "config", hint: "a mechanic id = matches that mechanic of this colour or archetype; 'any' = at least one of its mechanics; 'primary' / 'secondary' = one of its primary / secondary mechanics" },
  { id: "scryfall", label: "Scryfall query", type: "query", ops: ["matches"], source: "cards", hint: "Subset of Scryfall syntax: t: o: otag: keyword: m: mv pow tou c: id: r: s: is:hybrid, 'or', '-'" },
];
export const FIELD = Object.fromEntries(FIELDS.map((f) => [f.id, f])) as Record<FieldId, FieldInfo>;

export const pct = (v: number | null | undefined) => (v == null ? "n/a" : (v * 100).toFixed(1) + "%");

/** A WR Δ in points, signed with one decimal: "+3.0", "−1.2", "0.0". */
export const points = (v: number | null | undefined) => {
  if (v == null) return "n/a";
  const t = Math.abs(v).toFixed(1);
  return t === "0.0" ? t : (v > 0 ? "+" : "\u2212") + t;
};

/** Fields and metrics that no longer exist, with what to write instead (rules saved before the change name them). */
export const RETIRED: Record<string, string> = {
  wrAdj: "The adjusted WR (wrAdj) was replaced by wr, the WR Δ in points above the average common or uncommon of the card's set: rewrite this rule with wr (e.g. avg(wr) in 1..3.5) or wrraw for the raw GIH WR in percent",
};

/**
 * unit: "points" (signed, near = within 1 point) or "percent" (a fraction shown in %, near = within 1%).
 * wrWarnings: a win rate the page marks with ⚠ (wrWarnings in wr-warnings.ts, read by metricSample in filter.ts):
 * averages leave out the cards with a warning on it and say how many and why (Result.excluded).
 * lowData: "every" rules leave out the values that rest on a small sample (WR in archetype), the same way.
 */
export const METRICS: Record<Metric, { label: string; format: (v: number) => string; source: DataSource; unit?: "points" | "percent"; wrWarnings?: true; lowData?: true }> = {
  wrDelta: { label: "WR Δ", format: points, source: "wrDelta", unit: "points", wrWarnings: true },
  wrRaw: { label: "Raw WR (GIH)", format: pct, source: "wrRaw", unit: "percent", wrWarnings: true },
  wrArch: { label: "WR in archetype", format: points, source: "wrArch", unit: "points", wrWarnings: true, lowData: true },
  ata: { label: "ATA", format: (v) => v.toFixed(2), source: "ata" },
  mv: { label: "Mana value", format: (v) => v.toFixed(2), source: "cards" },
  power: { label: "Power", format: (v) => v.toFixed(1), source: "cards" },
  ccElo: { label: "CubeCobra ELO", format: (v) => v.toFixed(0), source: "cubecobra" },
  ccCubes: { label: "CubeCobra cubes", format: (v) => v.toFixed(0), source: "cubecobra" },
  ccPicks: { label: "CubeCobra picks", format: (v) => v.toFixed(0), source: "cubecobra" },
  colorCount: { label: "Number of colours", format: (v) => v.toFixed(0), source: "cards" },
};
