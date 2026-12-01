/** Matching cards against filters. */
import type { Card, Condition, Filter, Metric } from "./model.ts";
import { colorSet } from "./colors.ts";
import { FIELD, METRICS, RETIRED } from "./fields.ts";
import { cmp, FilterError, num, scryMatches } from "./scryfall-subset.ts";
import { slug } from "./slug.ts";
import { wrInArchetype } from "./archetype-wr.ts";
import { spellMvMatches } from "./spell-costs.ts";
import { wrWarnings, type WrWarning } from "./wr-warnings.ts";

export { FilterError };

/** Where a filter is evaluated: the scope's colours (for "@scope"), its mechanics (for member:) and, in an archetype,
 *  the archetype's colours (for wrArch). */
export interface MatchContext {
  scopeColors?: string;
  archetypeColors?: string;
  member?: (cardId: string, mechanicId: string) => boolean;
}

export const isLand = (c: Card) => /\bLand\b/.test(c.type.split("//")[0]);
export const isCreature = (c: Card) => /\bCreature\b/.test(c.type.split("//")[0]);

/**
 * A card's value for a metric as rules aggregate it, with the warnings the page shows next to that value (⚠, see
 * wrWarnings): for wr and wrraw the card's own (games = its GIH games), for wrarch the same read on its games in hand
 * in the archetype's colours. Other metrics have none.
 */
export function metricSample(card: Card, metric: Metric, ctx?: MatchContext): { value: number | null; warnings: WrWarning[] } {
  if (metric === "wrArch") {
    const w = wrInArchetype(card, ctx?.archetypeColors);
    return { value: w?.delta ?? null, warnings: w ? wrWarnings(card, w.games) : [] };
  }
  const value = metricOf(card, metric, ctx);
  return { value, warnings: value != null && METRICS[metric]?.wrWarnings ? wrWarnings(card) : [] };
}

/** A card's number for a metric or numeric field; wrArch has one only in an archetype (ctx.archetypeColors). */
export function metricOf(card: Card, metric: Metric | Condition["field"], ctx?: MatchContext): number | null {
  if (metric === "colorCount") return card.colors.length;
  if (metric === "wrArch") return wrInArchetype(card, ctx?.archetypeColors)?.delta ?? null;
  return num((card as unknown as Record<string, unknown>)[metric]);
}

function conditionMatches(card: Card, cond: Condition, ctx?: MatchContext): boolean {
  if (!FIELD[cond.field]) throw new FilterError(RETIRED[cond.field] ?? "Unknown field " + cond.field);
  const v = cond.value;
  const s = String(v).toLowerCase();
  let r: boolean;
  switch (cond.field) {
    case "name": r = cond.op === "is" ? card.name.toLowerCase() === s : card.name.toLowerCase().includes(s); break;
    case "tag": r = card.tags.includes(slug(String(v))); break;
    case "keyword": r = card.keywords.includes(s); break;
    case "type": r = card.type.toLowerCase().includes(s); break;
    case "text": r = card.text.toLowerCase().includes(s); break;
    case "manaCost": r = (card.manaCost || "").toLowerCase().includes(s); break;
    case "colors": {
      if (v === "@scope" && ctx?.scopeColors == null) throw new FilterError("'Colours of this scope' only works in a colour or archetype");
      const want = v === "@scope" ? ctx!.scopeColors! : colorSet(String(v));
      const own = card.colors;
      r = cond.op === "is" ? own === want
        : cond.op === "includes" ? [...want].every((x) => own.includes(x))
        : own !== "" && [...own].every((x) => want.includes(x));
      break;
    }
    case "hybrid": r = !!card.hybrid === !!v; break;
    case "set": {
      const want = ([] as unknown[]).concat(v).map((x) => String(x).toLowerCase());
      r = (card.printSets?.length ? card.printSets : [card.set]).some((x) => want.includes(String(x).toLowerCase()));
      break;
    }
    case "rarity": r = cond.op === "in" ? ([] as unknown[]).concat(v).includes(card.rarity) : card.rarity === v; break;
    case "ccTag": r = (card.ccTags || []).some((t) => t.toLowerCase() === s); break;
    case "member":
      if (!ctx?.member) throw new FilterError("'Mechanic member' only works inside a colour or an archetype");
      r = ctx.member(card.id, String(v));
      break;
    case "spellMv": r = spellMvMatches(card, cond.op, Number(v)); break;
    case "scryfall": r = scryMatches(card, String(v)); break;
    default: r = cmp(metricOf(card, cond.field, ctx), cond.op, Number(v));
  }
  return cond.not ? !r : r;
}

/** True when the card matches. A null filter matches every card. Throws FilterError when the filter cannot run here. */
export function matches(card: Card, filter: Filter | Condition | null | undefined, ctx?: MatchContext): boolean {
  if (!filter) return true;
  if ("field" in filter) return conditionMatches(card, filter, ctx);
  let r: boolean;
  if (filter.items.length === 0) r = true;
  else if (filter.op === "or") r = filter.items.some((x) => matches(card, x, ctx));
  else r = filter.items.every((x) => matches(card, x, ctx));
  return filter.not ? !r : r;
}

/** Problems in a filter, in plain words; empty when it can run. Scryfall terms are tried on an empty card. */
export function validateFilter(filter: Filter | Condition | null | undefined): string[] {
  const errors: string[] = [];
  const probe: Card = { id: "", name: "", colors: "", identity: "", manaCost: "", hybrid: false, type: "", mv: 0, power: null, toughness: null,
    text: "", keywords: [], tags: [], set: null, number: null, rarity: null, printSets: [], image: null };
  (function walk(f: Filter | Condition | null | undefined) {
    if (!f) return;
    if ("field" in f) {
      const info = FIELD[f.field];
      if (!info) errors.push(RETIRED[f.field] ?? "Unknown field " + f.field);
      else if (!info.ops.includes(f.op)) errors.push(`Operator "${f.op}" not valid for ${info.label}`);
      if (f.field === "scryfall") {
        try { scryMatches(probe, String(f.value)); } catch (e) { errors.push((e as Error).message); }
      }
      return;
    }
    f.items.forEach(walk);
  })(filter);
  return errors;
}
