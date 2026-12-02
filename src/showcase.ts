/**
 * The About's showcase: sections of cube cards shown as images, such as the sweepers or the combat tricks (see
 * ShowcaseEntry). An entry's cards come from a filter read over the whole cube, from mechanics and rules already in
 * the project (each read in its own scope, as it counts), or both. Nothing here is checked: an entry has no target.
 */
import type { Card, Condition, Config, Filter, Mechanic, Scope, ShowcaseEntry } from "./model.ts";
import { WUBRG } from "./colors.ts";
import { measureMechanic, memberOf, scopeCards } from "./evaluate.ts";
import { matches, type MatchContext } from "./filter.ts";
import { toScryfall, type ScryfallScope } from "./scryfall.ts";
import { slug } from "./slug.ts";
import { filterToText, parseFilter } from "./syntax.ts";

/** An entry as plain data: filter as text ("" = none), show = not hidden, cards = the ids of its cube cards. */
export interface ShowcaseLine { id: string; name: string; filter: string; refs: string[]; show: boolean; csvTag: boolean; cards: string[] }
/** A change to an entry: only the fields given. filter is text ("" or null clears it), refs mechanic or rule ids
 *  (null or [] clears them), position the 0-based place in the list. */
export interface ShowcaseInput { id: string; name?: string; filter?: string | null; refs?: string[] | null; show?: boolean; csvTag?: boolean; position?: number }

/** One place a reference reads cards: a scope, the filter, and the scope's mechanics (for member:). */
interface Source { scope: Scope; filter: Filter | null; mechanics: Mechanic[] }

/** Where a mechanic or rule id reads its cards: every mechanic and every rule with that id, a shared rule in each
 *  colour (WUBRG) or archetype it applies to. */
function sourcesOf(config: Config, id: string): Source[] {
  const out: Source[] = [];
  for (const c of config.colors) for (const m of c.mechanics || []) if (m.id === id) out.push({ scope: { kind: "color", color: c.code }, filter: m.filter, mechanics: c.mechanics });
  for (const a of config.archetypes) for (const m of a.mechanics || []) if (m.id === id) out.push({ scope: { kind: "archetype", id: a.id }, filter: m.filter, mechanics: a.mechanics });
  const own = (s: Scope): Mechanic[] => s.kind === "color" ? config.colors.find((c) => c.code === s.color)?.mechanics || []
    : s.kind === "archetype" ? config.archetypes.find((a) => a.id === s.id)?.mechanics || [] : [];
  for (const r of config.rules) {
    if (r.id !== id) continue;
    const scopes: Scope[] = r.scope.kind === "allColors" ? config.colors.filter((c) => WUBRG.includes(c.code)).map((c) => ({ kind: "color", color: c.code }))
      : r.scope.kind === "allArchetypes" ? config.archetypes.map((a) => ({ kind: "archetype", id: a.id })) : [r.scope];
    for (const s of scopes) out.push({ scope: s, filter: r.filter ?? null, mechanics: own(s) });
  }
  return out;
}

function scopeColors(config: Config, s: Scope): { scopeColors?: string; archetypeColors?: string } {
  if (s.kind === "archetype") { const c = config.archetypes.find((a) => a.id === s.id)?.colors; return { scopeColors: c, archetypeColors: c }; }
  if (s.kind === "color") return { scopeColors: WUBRG.includes(s.color) ? s.color : "" };
  return {};
}

/** The cube cards of an entry: its filter's matches in the whole cube, plus each reference's in its scope. Cheapest
 *  first, then by name. A reference that no longer exists, or a filter that cannot be read, adds nothing. */
export function showcaseCards(entry: ShowcaseEntry, config: Config, ids: string[], cardsById: Record<string, Card>): Card[] {
  const cards = [...new Set(ids)].map((id) => cardsById[id]).filter((c): c is Card => !!c);
  const hit = new Set<string>();
  const take = (pool: Card[], filter: Filter | null, ctx?: MatchContext) => {
    try { for (const c of pool) if (matches(c, filter, ctx)) hit.add(c.id); } catch { /* unreadable here: nothing */ }
  };
  if (entry.filter) take(cards, entry.filter);
  for (const ref of entry.refs || []) {
    for (const src of sourcesOf(config, ref)) {
      const pool = scopeCards(src.scope, cards, config);
      const colors = scopeColors(config, src.scope);
      const member = src.mechanics.length ? memberOf(src.mechanics.map((m) => measureMechanic(m, pool, colors, 1))) : undefined;
      take(pool, src.filter, { ...colors, ...(member ? { member } : {}) });
    }
  }
  return cards.filter((c) => hit.has(c.id)).sort((a, b) => a.mv - b.mv || a.name.localeCompare(b.name));
}

/** The entry's Scryfall search (its filter, and each reference in its scope's colours, OR-ed) in these sets, or null
 *  when Scryfall cannot narrow it down at all. */
export function showcaseScryfall(entry: ShowcaseEntry, config: Config, sets?: string[]): { query: string; url: string } | null {
  const scry = (s: Scope): ScryfallScope => s.kind === "color" ? { kind: "color", color: s.color }
    : s.kind === "archetype" ? { kind: "archetype", colors: config.archetypes.find((a) => a.id === s.id)?.colors || "" } : { kind: "cube" };
  const parts: { filter: Filter | null; scope?: ScryfallScope; mechanics?: Mechanic[] }[] = [];
  if (entry.filter) parts.push({ filter: entry.filter });
  for (const ref of entry.refs || []) for (const s of sourcesOf(config, ref)) parts.push({ filter: s.filter, scope: scry(s.scope), mechanics: s.mechanics });
  if (!parts.length) return null;
  if (parts.length === 1) {
    const one = toScryfall(parts[0].filter, { scope: parts[0].scope, mechanics: parts[0].mechanics, sets });
    return toScryfall(parts[0].filter, { scope: parts[0].scope, mechanics: parts[0].mechanics }).query ? one : null;
  }
  const qs = [...new Set(parts.map((p) => toScryfall(p.filter, { scope: p.scope, mechanics: p.mechanics }).query))];
  if (qs.some((q) => !q)) return null;
  const query = [qs.length > 1 ? "(" + qs.map((q) => `(${q})`).join(" or ") + ")" : qs[0], sets?.length ? "(" + sets.map((x) => "s:" + x).join(" or ") + ")" : ""]
    .filter(Boolean).join(" ");
  return { query, url: "https://scryfall.com/search?" + new URLSearchParams({ q: query, unique: "cards", as: "grid", order: "cmc" }) };
}

/** The entries an About shows: true (the default) = those not hidden, false = none, a list = these ids. */
export function shownShowcase(config: Config, pick: boolean | string[] = true): ShowcaseEntry[] {
  const all = config.showcase || [];
  if (pick === false) return [];
  if (Array.isArray(pick)) return all.filter((e) => pick.includes(e.id));
  return all.filter((e) => !e.hidden);
}

/** One CubeCobra tag per entry marked csvTag, with its plain name: { cardId: ["Sweepers"] }. */
export function showcaseTags(config: Config, ids: string[], cardsById: Record<string, Card>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const e of config.showcase || []) if (e.csvTag) for (const c of showcaseCards(e, config, ids, cardsById)) (out[c.id] ||= []).push(e.name);
  return out;
}

export function showcaseLine(e: ShowcaseEntry, config: Config, ids: string[], cardsById: Record<string, Card>): ShowcaseLine {
  return { id: e.id, name: e.name, filter: e.filter ? filterToText(e.filter) : "", refs: [...(e.refs || [])], show: !e.hidden, csvTag: !!e.csvTag,
    cards: showcaseCards(e, config, ids, cardsById).map((c) => c.id) };
}

function uses(f: Filter | Condition, test: (c: Condition) => boolean): boolean {
  return "field" in f ? test(f) : f.items.some((x) => uses(x, test));
}

/**
 * Creates or changes an entry in config.showcase (in place) and returns it. A new id needs a filter or refs; refs
 * must name mechanics or rules of the project; a filter reads the whole cube, so it cannot use member: or c=scope.
 */
export function setShowcaseEntry(config: Config, input: ShowcaseInput): ShowcaseEntry {
  const list = config.showcase || [];
  const at = list.findIndex((e) => e.id === input.id);
  const old = at >= 0 ? list[at] : null;
  if (!old && (!input.id || slug(input.id) !== input.id)) throw new Error(`Showcase id "${input.id}": use lower-case letters, digits and dashes (e.g. sweepers)`);
  let filter = old?.filter ?? null;
  if (input.filter !== undefined) {
    const text = (input.filter ?? "").trim();
    filter = text ? parseFilter(text) : null;
    if (filter && uses(filter, (c) => c.field === "member" || (c.field === "colors" && c.value === "@scope")))
      throw new Error("A showcase filter reads the whole cube: member: and c=scope need a colour or an archetype. Name the mechanics or rules in refs instead.");
  }
  let refs = old?.refs ?? [];
  if (input.refs !== undefined) {
    refs = [...new Set((input.refs ?? []).map((r) => String(r).trim()).filter(Boolean))];
    for (const r of refs) if (!sourcesOf(config, r).length) throw new Error(`Unknown mechanic or rule "${r}" (see mechanics() and rules())`);
  }
  if (!filter && !refs.length) throw new Error(`Showcase "${input.id}" needs a filter or refs (mechanic or rule ids) to take its cards from`);
  const name = input.name != null ? String(input.name).trim() : old?.name ?? "";
  const hidden = input.show !== undefined ? !input.show : !!old?.hidden;
  const csvTag = input.csvTag !== undefined ? !!input.csvTag : !!old?.csvTag;
  const entry: ShowcaseEntry = { id: input.id, name: name || input.id, ...(filter ? { filter } : {}), ...(refs.length ? { refs } : {}),
    ...(hidden ? { hidden: true } : {}), ...(csvTag ? { csvTag: true } : {}) };
  const next = list.filter((e) => e.id !== input.id);
  const pos = input.position != null ? Math.max(0, Math.min(next.length, Math.trunc(Number(input.position)) || 0)) : at >= 0 ? at : next.length;
  next.splice(pos, 0, entry);
  config.showcase = next;
  return entry;
}

/** Removes an entry; the list goes when it is empty, so a project without entries keeps its old shape. */
export function removeShowcaseEntry(config: Config, id: string): void {
  const list = config.showcase || [];
  if (!list.some((e) => e.id === id)) throw new Error(`Unknown showcase "${id}"`);
  const next = list.filter((e) => e.id !== id);
  if (next.length) config.showcase = next; else delete config.showcase;
}
