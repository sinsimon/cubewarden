import { describe, expect, it } from "vitest";
import { parseFilter, SCRYFALL_QUERY_MAX, scryfallCards, scryfallCardsLinks, toScryfall, type Mechanic } from "../src/index.ts";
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
  it("searches each card by its exact name (the front face of a two-part card), as one flat OR", () => {
    const [r, ...more] = scryfallCards([card("a", { name: "Brute Force", set: "fdn" }), card("b", { name: "Bonecrusher Giant // Stomp", set: "eld" }), card("c", { name: "No Set", set: null })]);
    expect(more).toEqual([]);
    expect(r.query).toBe('!"Brute Force" or !"Bonecrusher Giant" or !"No Set"');
    expect(qOf(r.url)).toBe(r.query);
    expect(new URL(r.url).searchParams.get("unique")).toBe("cards");
    expect(scryfallCards([card("a", { name: "Brute Force", set: "fdn" })])[0].query).toBe('!"Brute Force"');
    expect(scryfallCards([])).toEqual([]);
    expect(scryfallCardsLinks([])).toBe("");
  });
  it("puts a name with a double quote in single quotes", () => {
    expect(scryfallCards([card("a", { name: '"Ach! Hans, Run!"' })])[0].query).toBe(`!'"Ach! Hans, Run!"'`);
  });
  it("keeps a list flat, with no group Scryfall would count as nesting: 40 short names in one link", () => {
    const cards = Array.from({ length: 40 }, (_, i) => card(`x${i}`, { name: `Card ${i}`, set: "fdn" }));
    const [r, ...more] = scryfallCards(cards);
    expect(more).toEqual([]);
    expect(r.query.split(" or ")).toHaveLength(40);
    expect(r.query).not.toMatch(/[()]/);
    expect(r.query).not.toContain("s:");
    expect(qOf(r.url)).toBe(r.query);
    expect(scryfallCardsLinks(cards)).toMatch(/^\[Scryfall\]\(https:\/\/scryfall\.com\/search\?q=[^)]+\)$/);
  });
  it("splits a list Scryfall would cut (it reads about 1,024 characters) into several links, every card once, in order", () => {
    const cards = Array.from({ length: 40 }, (_, i) => card(`x${i}`, { name: `Card With A Fairly Long Name Number ${i}` }));
    const qs = scryfallCards(cards);
    expect(qs.length).toBe(2);
    for (const q of qs) {
      expect(q.query.length).toBeLessThanOrEqual(SCRYFALL_QUERY_MAX);
      expect(q.query).not.toMatch(/[()]/);
      expect(qOf(q.url)).toBe(q.query);
    }
    expect(qs.flatMap((q) => q.query.split(" or "))).toEqual(cards.map((c) => `!"${c.name}"`));
    const links = scryfallCardsLinks(cards);
    expect(links).toMatch(/^\[Scryfall 1\/2\]\([^)]+\) · \[Scryfall 2\/2\]\([^)]+\)$/);
  });
});
