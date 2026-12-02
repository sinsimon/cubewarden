import { describe, expect, it } from "vitest";
import { parseFilter, scryfallCards, toScryfall, type Mechanic } from "../src/index.ts";
import { card } from "./fixtures/cards.ts";

const mech = (id: string, filter: string, priority?: "primary" | "secondary"): Mechanic =>
  ({ id, name: id, priority, filter: parseFilter(filter) });
const MECHS = [mech("tricks", "t:instant"), mech("fliers", "kw:flying t:creature", "secondary"), mech("ramp", "otag:ramp", "primary")];
const q = (f: string, mechanics?: Mechanic[]) => toScryfall(parseFilter(f), { mechanics });

describe("opening a filter with member: on Scryfall", () => {
  it("replaces member:<id> with that mechanic's filter", () => {
    expect(q("member:tricks mv<=2", MECHS)).toMatchObject({ query: "((t:instant) mv<=2)", skipped: [] });
    expect(q("member:fliers", MECHS).query).toBe("(kw:flying t:creature)");
  });
  it("replaces member:any with every mechanic, and primary/secondary with those of that priority", () => {
    expect(q("member:any", MECHS).query).toBe("(t:instant or (kw:flying t:creature) or otag:ramp)");
    expect(q("member:primary", MECHS).query).toBe("(t:instant or otag:ramp)");
    expect(q("member:secondary", MECHS).query).toBe("(kw:flying t:creature)");
  });
  it("negates a member condition as -( … )", () => {
    expect(q("-member:tricks t:creature", MECHS).query).toBe("(-(t:instant) t:creature)");
    expect(q("-member:fliers", MECHS).query).toBe("-(kw:flying t:creature)");
  });
  it("still skips a member: it cannot resolve", () => {
    const none = q("member:tricks t:creature");
    expect(none.query).toBe("t:creature");
    expect(none.skipped).toHaveLength(1);
    const unknown = q("member:nope t:creature", MECHS);
    expect(unknown.query).toBe("t:creature");
    expect(unknown.skipped).toHaveLength(1);
  });
  it("does not loop on a mechanic that names itself", () => {
    const self = [mech("loop", "member:loop t:instant")];
    expect(q("member:loop", self).query).toBe("(t:instant)");
  });
});

describe("opening exactly the counted cards on Scryfall", () => {
  const qOf = (url: string) => new URL(url).searchParams.get("q");
  it("searches each card by its exact name (the front face of a two-part card) in the set of its printing", () => {
    const r = scryfallCards([card("a", { name: "Brute Force", set: "fdn" }), card("b", { name: "Bonecrusher Giant // Stomp", set: "eld" }), card("c", { name: "No Set", set: null })])!;
    expect(r.query).toBe('(!"Brute Force" s:fdn) or (!"Bonecrusher Giant" s:eld) or !"No Set"');
    expect(qOf(r.url)).toBe(r.query);
    expect(scryfallCards([card("a", { name: "Brute Force", set: "fdn" })])!.query).toBe('!"Brute Force" s:fdn');
    expect(scryfallCards([])).toBeNull();
  });
  it("keeps every card of a long list: 40 names in one link", () => {
    const cards = Array.from({ length: 40 }, (_, i) => card(`x${i}`, { name: `Card With A Fairly Long Name Number ${i}`, set: "fdn" }));
    const r = scryfallCards(cards)!;
    expect(r.query.match(/!"/g)).toHaveLength(40);
    expect(qOf(r.url)).toBe(r.query);
    expect(r.query).toContain('(!"Card With A Fairly Long Name Number 39" s:fdn)');
  });
});
