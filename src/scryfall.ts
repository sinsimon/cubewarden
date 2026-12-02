/** Opening a filter on Scryfall. */
import type { Condition, Filter, FieldId, Mechanic } from "./model.ts";
import { WUBRG } from "./colors.ts";
import { describeFilter } from "./describe.ts";
import { conditionToText } from "./syntax.ts";

const SKIP: FieldId[] = ["spellMv", "wrDelta", "wrRaw", "wrArch", "ata", "games", "member", "ccElo", "ccCubes", "ccPicks", "ccTag", "colorCount"];

export type ScryfallScope = { kind: "cube" } | { kind: "color"; color: string } | { kind: "archetype"; colors: string };

const quote = (v: string) => (/[\s()"]/.test(v) || v === "" ? `"${v}"` : v);

/** True when the whole query is one parenthesised group, e.g. "(a b)" but not "(a) (b)". Quoted text is ignored. */
function isGroup(s: string): boolean {
  if (!s.startsWith("(")) return false;
  let depth = 0, inQuote = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') inQuote = !inQuote;
    else if (!inQuote && ch === "(") depth++;
    else if (!inQuote && ch === ")" && --depth === 0) return i === s.length - 1;
  }
  return false;
}
const group = (s: string) => (isGroup(s) ? s : `(${s})`);

/** The mechanics member:<v> stands for (any, primary, secondary or one id); a mechanic without priority is primary. */
function memberMechanics(mechanics: Mechanic[], v: string): Mechanic[] {
  if (v === "any") return mechanics;
  if (v === "primary" || v === "secondary") return mechanics.filter((m) => (m.priority || "primary") === v);
  return mechanics.filter((m) => m.id === v);
}

/**
 * Filter (+ scope and allowed sets) → a Scryfall search. Conditions Scryfall cannot express (win rates,
 * CubeCobra data, spell mana values) are left out and listed in `skipped`. With the scope's `mechanics`, member:<id> becomes that
 * mechanic's filter and member:any / primary / secondary the OR of those mechanics; a member: that cannot be
 * resolved is skipped too.
 */
export function toScryfall(
  filter: Filter | Condition | null | undefined,
  opts: { scope?: ScryfallScope; sets?: string[]; mechanics?: Mechanic[] } = {},
) {
  const skipped: string[] = [];
  const sc = opts.scope;
  const scopeColors = sc ? (sc.kind === "archetype" ? sc.colors : sc.kind === "color" && WUBRG.includes(sc.color) ? sc.color : "") : "";
  const resolving = new Set<string>();
  function member(f: Condition): string {
    const ms = memberMechanics(opts.mechanics || [], String(f.value ?? "any")).filter((m) => !resolving.has(m.id));
    const parts: string[] = [];
    for (const m of ms) {
      resolving.add(m.id);
      parts.push(conv(m.filter));
      resolving.delete(m.id);
    }
    // No mechanic, or one Scryfall cannot narrow down: the condition is left out.
    if (!parts.length || parts.some((p) => !p)) { skipped.push(describeFilter(f)); return ""; }
    return (f.not ? "-" : "") + group(parts.join(" or "));
  }
  function conv(f: Filter | Condition | null | undefined): string {
    if (!f) return "";
    if ("field" in f) {
      if (f.field === "member") return member(f);
      if (SKIP.includes(f.field)) { skipped.push(describeFilter(f)); return ""; }
      if (f.field === "colors" && f.value === "@scope") {
        if (!scopeColors) { skipped.push(describeFilter(f)); return ""; }
        return conditionToText({ ...f, value: scopeColors });
      }
      if (f.field === "set" && Array.isArray(f.value)) return (f.not ? "-" : "") + "(" + f.value.map((x) => "s:" + x).join(" or ") + ")";
      if (f.field === "keyword") return `${f.not ? "-" : ""}kw:${quote(String(f.value))}`;
      return conditionToText(f);
    }
    const items = f.items.map(conv).filter(Boolean);
    if (!items.length) return "";
    const s = items.join(f.op === "or" ? " or " : " ");
    return f.not ? `-(${s})` : items.length > 1 ? `(${s})` : s;
  }
  const parts = [conv(filter)];
  if (sc?.kind === "archetype") parts.push(`c<=${sc.colors.toLowerCase()} -c:c -t:land`);
  else if (sc?.kind === "color") parts.push(sc.color === "L" ? "t:land" : sc.color === "C" ? "c:c -t:land" : `c=${sc.color.toLowerCase()} -t:land`);
  if (opts.sets?.length) parts.push("(" + opts.sets.map((x) => "s:" + x).join(" or ") + ")");
  const query = parts.filter(Boolean).join(" ");
  return { query, skipped, url: "https://scryfall.com/search?" + new URLSearchParams({ q: query, unique: "cards", as: "grid", order: "cmc" }) };
}

/**
 * The longest query a link to exactly some cards uses. Scryfall cuts a query at about 1,024 characters without saying
 * so: the cards past the cut go missing, or a name cut in half matches the whole card pool.
 */
export const SCRYFALL_QUERY_MAX = 1000;

/**
 * Scryfall searches for exactly these cards, as a count in the About means them: a flat OR of exact names (the front
 * face of a two-part card, "A // B" → "A"), !"A" or !"B" or …. Flat on purpose: Scryfall refuses more than 20
 * nested conditions, so a group per card (or a set per card) breaks lists over 20 cards. A list longer than
 * SCRYFALL_QUERY_MAX characters is split into several searches, in order. A name with a double quote in it goes in
 * single quotes (!'"Ach! Hans, Run!"'). None without cards.
 */
export function scryfallCards(cards: { name: string }[]): { query: string; url: string }[] {
  const exact = (full: string) => {
    const n = full.split(" // ")[0].trim();
    if (!n.includes('"')) return `!"${n}"`;
    return n.includes("'") ? `!"${n.replace(/"/g, "")}"` : `!'${n}'`;
  };
  const queries: string[] = [];
  for (const term of new Set(cards.map((c) => exact(c.name)))) {
    const last = queries.length - 1;
    if (last >= 0 && queries[last].length + 4 + term.length <= SCRYFALL_QUERY_MAX) queries[last] += " or " + term;
    else queries.push(term);
  }
  return queries.map((query) => ({ query, url: "https://scryfall.com/search?" + new URLSearchParams({ q: query, unique: "cards", as: "grid", order: "cmc" }) }));
}

/** Markdown links to exactly these cards on Scryfall: [Scryfall](…), or [Scryfall 1/2](…) · [Scryfall 2/2](…) for a
 *  list Scryfall cannot take in one search. "" without cards. */
export function scryfallCardsLinks(cards: { name: string }[]): string {
  const qs = scryfallCards(cards);
  const md = (u: string) => u.replace(/\(/g, "%28").replace(/\)/g, "%29");
  return qs.map((q, i) => `[Scryfall${qs.length > 1 ? ` ${i + 1}/${qs.length}` : ""}](${md(q.url)})`).join(" · ");
}
