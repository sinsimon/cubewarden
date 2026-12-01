import { describe, expect, it } from "vitest";
import { archetypePool, colorPool, evaluate, evaluateMaybeboard, formatConstraint, leftOutText, PROVISIONAL_SHARE, parseFilter, ruleToText, validateFilter, type Rule } from "../src/index.ts";
import { ALL, BY_ID, card, config, rule } from "./fixtures/cards.ts";

const cube = { kind: "cube" } as const;
const cubeRule = (text: string, over = {}) => {
  const r = evaluate(config({ rules: [rule("r", cube, text, over)] }), ALL, BY_ID);
  return r.cube.rules[0];
};

describe("whole-cube rules", () => {
  it("counts the cube and grades the result: ok inside, near within one card, fail beyond", () => {
    expect(cubeRule("count() <= 10")).toMatchObject({ value: 10, status: "ok" });
    expect(cubeRule("count() <= 9")).toMatchObject({ value: 10, status: "near", gap: 1 });
    expect(cubeRule("count() <= 8")).toMatchObject({ value: 10, status: "fail", gap: 2 });
    expect(cubeRule("count() = 12")).toMatchObject({ status: "fail", gap: -2 });
  });
  it("counts the cards matching a filter and lists them", () => {
    const r = cubeRule("count(t:creature) >= 1");
    expect(r.value).toBe(6);
    expect(r.cards.sort()).toEqual(["G1", "U1", "W1", "W2", "WU1", "WU2"]);
  });
  it("averages a metric over the cards that have it, and counts the ones without data", () => {
    const r = cubeRule("avg(wr) in -1..2");
    expect(r.value).toBeCloseTo(0.625, 5);
    expect(r.n).toBe(8);
    expect(r.noData).toBe(2);
    expect(r.status).toBe("ok");
  });
  it("is 'near' when an average misses by at most one win-rate point", () => {
    expect(cubeRule("avg(wr) >= 1.5").status).toBe("near");
    expect(cubeRule("avg(wr) >= 2").status).toBe("fail");
    expect(cubeRule("avg(wrraw) >= 58%").status).toBe("nodata");
  });
  it("reports a rule saved with the old adjusted WR (wrAdj) as an error that says how to rewrite it", () => {
    const legacy = { id: "old", name: "Old WR", scope: cube, measure: { kind: "avg", metric: "wrAdj" }, constraint: { kind: "min", min: 0.55 } } as unknown as Rule;
    const oldFilter = { id: "old2", name: "Old filter", scope: cube, measure: { kind: "count" }, filter: { op: "and", items: [{ field: "wrAdj", op: ">=", value: 0.55 }] } } as unknown as Rule;
    const r = evaluate(config({ rules: [legacy, oldFilter] }), ALL, BY_ID).cube.rules;
    expect(r.map((x) => x.status)).toEqual(["error", "error"]);
    for (const x of r) expect(x.error).toMatch(/wrAdj.*wr.*WR Δ/);
    expect(formatConstraint(legacy.constraint, (legacy.measure as unknown as { metric: never }).metric)).toBe("≥ 0.55");
    expect(ruleToText(legacy)).toBe("avg(wrAdj) >= 0.55");
  });
  it("has no status when there is no target", () => {
    expect(cubeRule("count(t:creature)").status).toBe("none");
  });
  it("lists the cards that break an 'every card' rule", () => {
    const r = cubeRule("every(s:fdn)");
    expect(r).toMatchObject({ value: 1, cards: ["W3"], status: "near" });
    const mv = cubeRule("every(mv, t:creature) <= 2");
    expect(mv.cards.sort()).toEqual(["G1", "W2", "WU1"]);
    expect(mv.status).toBe("fail");
  });
  it("uses any printing of a card for set conditions", () => {
    const r = evaluate(config({ rules: [rule("r", cube, "every(s:fdn)")] }), ["W3"], {
      W3: { ...BY_ID.W3, printSets: ["trk", "fdn"] },
    });
    expect(r.cube.rules[0].status).toBe("ok");
  });
  it("reports a rule that cannot run here as an error instead of a number", () => {
    const r = cubeRule("count(member:any) >= 1");
    expect(r.status).toBe("error");
    expect(r.error).toMatch(/inside a colour or an archetype/);
  });
});

describe("colour scopes", () => {
  it("puts mono-coloured nonland cards in their colour, colourless nonland cards in C and lands in L", () => {
    const r = evaluate(config(), ALL, BY_ID);
    expect(r.colors.W.cards.sort()).toEqual(["W1", "W2", "W3"]);
    expect(r.colors.U.cards.sort()).toEqual(["U1", "U2"]);
    expect(r.colors.C.cards).toEqual(["C1"]);
    expect(r.colors.L.cards).toEqual(["L1"]);
    expect(r.colors.B.cards).toEqual([]);
  });
  it("evaluates a colour's own rules and its mechanics", () => {
    const cfg = config({ rules: [rule("wc", { kind: "color", color: "W" }, "count(t:creature) = 2")] });
    cfg.colors[0].mechanics = [{ id: "rem", name: "Removal", filter: parseFilter("otag:removal"), constraint: { kind: "min", min: 2 } }];
    const w = evaluate(cfg, ALL, BY_ID).colors.W;
    expect(w.rules[0]).toMatchObject({ value: 2, status: "ok" });
    expect(w.mechanics[0]).toMatchObject({ kind: "mechanic", value: 1, cards: ["W3"], status: "near" });
    expect(w.status).toEqual({ primary: "near", all: "near" });
  });
  it("applies an 'all colours' rule to W U B R G but not to colourless or lands", () => {
    const cfg = config({ rules: [rule("cre", { kind: "allColors" }, "count(t:creature) >= 1")] });
    const r = evaluate(cfg, ALL, BY_ID);
    expect(r.colors.W.rules[0]).toMatchObject({ inherited: true, from: "allColors", value: 2, status: "ok" });
    expect(r.colors.B.rules[0]).toMatchObject({ value: 0, status: "near" });
    expect(r.colors.C.rules).toEqual([]);
    expect(r.colors.L.rules).toEqual([]);
    expect(r.allColors.rules[0].counts).toEqual({ ok: 3, near: 2, fail: 0, error: 0 });
    expect(Object.keys(r.allColors.rules[0].byScope).sort()).toEqual(["B", "G", "R", "U", "W"]);
  });
  it("reads member: in a colour as the cards matching that colour's mechanics: by id, any, primary or secondary", () => {
    const W = { kind: "color", color: "W" } as const;
    const cfg = config({ rules: ["rem", "any", "primary", "secondary", "nope"].map((v) => rule(v, W, `count(member:${v})`)) });
    cfg.colors[0].mechanics = [
      { id: "rem", name: "Removal", filter: parseFilter("otag:removal") },
      { id: "fly", name: "Flyers", filter: parseFilter("kw:flying"), priority: "secondary" },
    ];
    const w = evaluate(cfg, ALL, BY_ID).colors.W.rules;
    expect(w.map((x) => [x.id, x.cards.sort()])).toEqual([
      ["rem", ["W3"]], ["any", ["W2", "W3"]], ["primary", ["W3"]], ["secondary", ["W2"]], ["nope", []],
    ]);
  });
  it("resolves member:<id> in an 'all colours' rule against each colour's own mechanics", () => {
    const cfg = config({ rules: [rule("rem", { kind: "allColors" }, "count(member:rem) >= 1")] });
    cfg.colors[0].mechanics = [{ id: "rem", name: "Removal", filter: parseFilter("otag:removal") }];
    cfg.colors[1].mechanics = [{ id: "rem", name: "Counters", filter: parseFilter("otag:counterspell") }];
    const r = evaluate(cfg, ALL, BY_ID);
    expect(r.colors.W.rules[0]).toMatchObject({ cards: ["W3"], status: "ok" });
    expect(r.colors.U.rules[0]).toMatchObject({ cards: ["U2"], status: "ok" });
    expect(r.colors.B.rules[0]).toMatchObject({ value: 0, status: "near" });
    expect(r.allColors.rules[0].counts).toEqual({ ok: 2, near: 3, fail: 0, error: 0 });
  });
});

const WU = { id: "wu", name: "Azorius Flyers", colors: "WU", mechanics: [
  { id: "fly", name: "Flyers", filter: parseFilter("kw:flying") },
  { id: "rem", name: "Removal", filter: parseFilter("otag:removal") },
] };

describe("archetypes", () => {
  it("draws from nonland cards in the archetype's colours plus colourless ones, and counts as members the cards matching a mechanic", () => {
    const a = evaluate(config({ archetypes: [WU] }), ALL, BY_ID).archetypes.wu;
    expect(a.cards.sort()).toEqual(["C1", "U1", "U2", "W1", "W2", "W3", "WU1", "WU2"]);
    expect(a.members.sort()).toEqual(["W2", "W3"]);
  });
  it("reads 'c=scope' as the archetype's colours, so gold and hybrid slots can be one shared rule", () => {
    const cfg = config({ archetypes: [WU], rules: [
      rule("gold", { kind: "allArchetypes" }, "count(c=scope -is:hybrid) = 1 fixed"),
      rule("hyb", { kind: "allArchetypes" }, "count(c=scope is:hybrid) = 1 fixed"),
    ] });
    const a = evaluate(cfg, ALL, BY_ID).archetypes.wu;
    expect(a.rules.map((x) => [x.id, x.cards])).toEqual([["gold", ["WU1"]], ["hyb", ["WU2"]]]);
  });
  it("averages a metric over the archetype's members", () => {
    const cfg = config({ archetypes: [WU], rules: [rule("wr", { kind: "archetype", id: "wu" }, "avg(wr, member:any) >= 0.5")] });
    expect(evaluate(cfg, ALL, BY_ID).archetypes.wu.rules[0].value).toBeCloseTo(1, 5);
  });
  it("counts members of the primary mechanics apart from the secondary ones", () => {
    const arch = { ...WU, mechanics: [WU.mechanics[0], { ...WU.mechanics[1], priority: "secondary" as const }] };
    const cfg = config({ archetypes: [arch], rules: [
      rule("p", { kind: "archetype", id: "wu" }, "count(member:primary)"),
      rule("s", { kind: "archetype", id: "wu" }, "count(member:secondary)"),
    ] });
    const r = evaluate(cfg, ALL, BY_ID).archetypes.wu.rules;
    expect(r.map((x) => [x.id, x.cards])).toEqual([["p", ["W2"]], ["s", ["W3"]]]);
  });
  it("leaves unnamed archetypes out of the 'all archetypes' summary", () => {
    const cfg = config({ archetypes: [WU, { id: "ug", name: "", colors: "UG", mechanics: [] }],
      rules: [rule("any", { kind: "allArchetypes" }, "count() >= 1")] });
    expect(Object.keys(evaluate(cfg, ALL, BY_ID).allArchetypes.rules[0].byScope)).toEqual(["wu"]);
  });
});

describe("archetype pools: cards castable with the archetype's colours", () => {
  const PAIRS = ["WU", "WB", "WR", "WG", "UB", "UR", "UG", "BR", "BG", "RG"];
  const archetypes = PAIRS.map((colors) => ({ id: colors.toLowerCase(), name: colors, colors, mechanics: [] }));
  const cards = [
    card("BRhyb", { name: "Stingerquill Voxmancer // Vicious Verse", colors: "BR", manaCost: "{B/R} // {B/R}", hybrid: true, mv: 1,
      type: "Creature — Goblin Sorcerer // Sorcery" }),
    card("BRgold", { colors: "BR", manaCost: "{1}{B}{R}", mv: 3 }),
    card("RWhyb", { colors: "WR", manaCost: "{1}{R/W}", hybrid: true, mv: 2 }),
    card("Rtwo", { name: "Magmablood Archaic", colors: "R", manaCost: "{2/R}{2/R}{2/R}", hybrid: true, mv: 6 }),
    card("Wphy", { colors: "W", manaCost: "{1}{W/P}", mv: 2 }),
    card("GUphy", { colors: "UG", manaCost: "{1}{G/U/P}", hybrid: true, mv: 2 }),
    card("RWthenB", { colors: "WBR", manaCost: "{1}{R/W} // {1}{B}", hybrid: true, mv: 2, type: "Creature // Sorcery — Adventure" }),
    card("Lluwen", { colors: "BG", manaCost: "{2}{B}{G} // {B/G}", mv: 4, type: "Legendary Creature — Elf Druid // Sorcery" }),
    card("Unocost", { colors: "U", manaCost: "", mv: 0, type: "Sorcery" }),
    card("Courier", { colors: "WUBRG", manaCost: "{4}", mv: 4, type: "Artifact Creature — Shapeshifter" }),
    card("Devoid", { colors: "", manaCost: "{1}{R}", mv: 2 }),
    card("Art", { colors: "", manaCost: "{2}", mv: 2, type: "Artifact" }),
    card("Land", { colors: "", type: "Land", mv: 0, power: null, toughness: null }),
  ];
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  const ids = cards.map((c) => c.id);
  const report = (over = {}) => evaluate(config({ archetypes, ...over }), ids, byId);
  /** The archetypes whose pool holds the card. */
  const homes = (id: string, r = report()) => PAIRS.filter((p) => r.archetypes[p.toLowerCase()].cards.includes(id));

  it("counts a {B/R} hybrid in every archetype with black or red, and in none without", () => {
    expect(homes("BRhyb")).toEqual(["WB", "WR", "UB", "UR", "BR", "BG", "RG"]);
    expect(archetypePool(cards, "UR").map((c) => c.id)).toContain("BRhyb");
  });
  it("reads a hybrid symbol in either order", () => {
    expect(homes("RWhyb")).toEqual(["WU", "WB", "WR", "WG", "UR", "BR", "RG"]);
  });
  it("keeps a gold card with normal symbols in its own colours only", () => {
    expect(homes("BRgold")).toEqual(["BR"]);
  });
  it("counts a twobrid card everywhere: {2/R} can always be paid with two generic mana", () => {
    expect(homes("Rtwo")).toEqual(PAIRS);
  });
  it("treats a Phyrexian symbol as its colour, and a hybrid Phyrexian one as either colour", () => {
    expect(homes("Wphy")).toEqual(["WU", "WB", "WR", "WG"]);
    expect(homes("GUphy")).toEqual(["WU", "WG", "UB", "UR", "UG", "BG", "RG"]);
  });
  it("needs every face with a mana cost to be castable", () => {
    expect(homes("RWthenB")).toEqual(["WB", "BR"]);
    expect(homes("Lluwen")).toEqual(["BG"]);
  });
  it("keeps cards whose colours do not come from their cost on their colours", () => {
    expect(homes("Unocost")).toEqual(["WU", "UB", "UR", "UG"]);
    expect(homes("Courier")).toEqual([]);
  });
  it("keeps colourless nonland cards in every archetype and lands in none", () => {
    expect(homes("Art")).toEqual(PAIRS);
    expect(homes("Devoid")).toEqual(PAIRS);
    expect(homes("Land")).toEqual([]);
  });
  it("counts a hybrid that joins an archetype as a member of its mechanics", () => {
    const ur = { ...archetypes[5], mechanics: [{ id: "gob", name: "Goblins", filter: parseFilter("t:goblin") }] };
    expect(evaluate(config({ archetypes: [ur] }), ids, byId).archetypes.ur.members).toEqual(["BRhyb"]);
  });
  it("leaves c=scope as the archetype's exact colours, so gold and hybrid slots stay in their own pair", () => {
    const r = report({ rules: [
      rule("gold", { kind: "allArchetypes" }, "count(c=scope -is:hybrid)"),
      rule("hyb", { kind: "allArchetypes" }, "count(c=scope is:hybrid)"),
    ] });
    const counted = (id: string) => r.archetypes[id].rules.map((x) => [x.id, x.cards]);
    expect(counted("ur")).toEqual([["gold", []], ["hyb", []]]);
    expect(counted("br")).toEqual([["gold", ["BRgold"]], ["hyb", ["BRhyb"]]]);
    expect(counted("wr")).toEqual([["gold", []], ["hyb", ["RWhyb"]]]);
  });
  it("leaves colour scopes as they are: a hybrid is in neither of its colours", () => {
    const r = report();
    expect(r.colors.B.cards).toEqual([]);
    expect(r.colors.R.cards).toEqual(["Rtwo"]);
    expect(r.colors.W.cards).toEqual(["Wphy"]);
    expect(r.colors.C.cards.sort()).toEqual(["Art", "Devoid"]);
    expect(colorPool(cards, "B")).toEqual([]);
  });
});

describe("primary and secondary rules", () => {
  it("lets a failing secondary rule warn without failing the scope", () => {
    const cfg = config({ rules: [
      rule("a", cube, "count() <= 10"),
      rule("b", cube, "count() <= 5", { priority: "secondary" }),
    ] });
    expect(evaluate(cfg, ALL, BY_ID).cube.status).toEqual({ primary: "ok", all: "fail" });
  });
});

describe("scaling to a target cube size", () => {
  const W = { kind: "color", color: "W" } as const;
  const cfg = (text: string) => config({ cube: { name: "t", targetSize: 5 }, rules: [rule("r", W, text)] });
  it("scales colour and archetype counts by target size / cube size", () => {
    const r = evaluate(cfg("count(t:creature) = 1"), ALL, BY_ID);
    expect(r.factor).toBe(0.5);
    expect(r.colors.W.rules[0]).toMatchObject({ raw: 2, value: 1, status: "ok" });
  });
  it("never scales fixed counts, shares in percent or whole-cube counts", () => {
    expect(evaluate(cfg("count(t:creature) = 2 fixed"), ALL, BY_ID).colors.W.rules[0].value).toBe(2);
    expect(evaluate(cfg("count(t:creature) >= 50%"), ALL, BY_ID).colors.W.rules[0].value).toBe(66.7);
    const c = config({ cube: { name: "t", targetSize: 5 }, rules: [rule("r", cube, "count() <= 10")] });
    expect(evaluate(c, ALL, BY_ID).cube.rules[0].value).toBe(10);
  });
  it("can be turned off, and does nothing without a target size", () => {
    expect(evaluate(cfg("count(t:creature) = 2"), ALL, BY_ID, { scale: false }).colors.W.rules[0].value).toBe(2);
    expect(evaluate(config(), ALL, BY_ID).factor).toBe(1);
  });
});

describe("checking a filter built in the editor", () => {
  it("names unknown fields, wrong operators and Scryfall terms the engine cannot run", () => {
    expect(validateFilter(parseFilter("otag:removal mv>=2"))).toEqual([]);
    expect(validateFilter({ op: "and", items: [{ field: "tag", op: ">=", value: "x" }] })).toEqual(['Operator ">=" not valid for Oracle tag']);
    expect(validateFilter({ op: "and", items: [{ field: "scryfall", op: "matches", value: "is:commander" }] })[0]).toMatch(/not supported/);
  });
});

describe("curve rules", () => {
  // Creatures by mana value: 2 = W1 U1 WU2, 3 = W2 WU1, 4 = G1. Every card: 0 = L1, 1 = W3, 2 = W1 U1 U2 WU2 C1, 3 = W2 WU1, 4 = G1.
  const buckets = (r: { buckets?: { label: string; value: number | null; status: string }[] }) => r.buckets?.map((b) => [b.label, b.value, b.status]);
  it("counts the filtered cards by mana value and checks each bucket, N+ taking N and above", () => {
    const r = cubeRule("curve(t:creature) 2:3 3:1..2 4+:0..1");
    expect(r).toMatchObject({ status: "ok", value: 0 });
    expect(buckets(r)).toEqual([["2", 3, "ok"], ["3", 2, "ok"], ["4+", 1, "ok"]]);
    expect(r.cards.sort()).toEqual(["G1", "U1", "W1", "W2", "WU1", "WU2"]);
    expect(r.perCard).toEqual({ W1: 2, W2: 3, U1: 2, WU1: 3, WU2: 2, G1: 4 });
    expect(buckets(cubeRule("curve() 0:1 1:1 2+:8"))).toEqual([["0", 1, "ok"], ["1", 1, "ok"], ["2+", 8, "ok"]]);
  });
  it("counts a range bucket as every mana value from its lowest to its highest, labelled 1–3", () => {
    const r = cubeRule("curve(t:creature) 1-3:4..5 4:1");
    expect(r).toMatchObject({ status: "ok", value: 0 });
    expect(buckets(r)).toEqual([["1–3", 5, "ok"], ["4", 1, "ok"]]);
    expect(r.buckets?.[0]).toMatchObject({ mv: 1, mvMax: 3 });
    expect(buckets(cubeRule("curve() 0-1:2 2-3:6 4+:1"))).toEqual([["0–1", 2, "ok"], ["2–3", 7, "near"], ["4+", 1, "ok"]]);
    expect(cubeRule("curve() 0-1:2 2-3:4..5 4+:1")).toMatchObject({ value: 1, status: "fail" });
  });
  it("gives a range bucket in percent its share of the filtered cards", () => {
    // 6 creatures: one card is 16.7 points, so 4+ at 16.7% against 10% is one card off.
    expect(buckets(cubeRule("curve(t:creature) 2-3:80%..90% 4+:10%"))).toEqual([["2–3", 83.3, "ok"], ["4+", 16.7, "near"]]);
  });
  it("counts the buckets out of range: near when every miss is within one card, fail beyond", () => {
    expect(cubeRule("curve(t:creature) 2:4..5 3:2")).toMatchObject({ value: 1, status: "near" });
    const r = cubeRule("curve(t:creature) 2:5..6 3:0 4:1");
    expect(r).toMatchObject({ value: 2, status: "fail" });
    expect(buckets(r)).toEqual([["2", 3, "fail"], ["3", 2, "fail"], ["4", 1, "ok"]]);
  });
  it("reads percent targets as a share of the filtered cards, near when one card fixes the bucket", () => {
    expect(buckets(cubeRule("curve(t:creature) 2:50% 3:30%..40% 4:10%"))).toEqual([["2", 50, "ok"], ["3", 33.3, "ok"], ["4", 16.7, "near"]]);
    expect(cubeRule("curve(t:creature) 3:33% 4:16%")).toMatchObject({ value: 2, status: "near" });
    // 2 of 6 creatures at 3 is 33.3%: one card more is 50%, one card less 16.7%.
    expect(buckets(cubeRule("curve(t:creature) 3:>=60%"))).toEqual([["3", 33.3, "fail"]]);
    expect(buckets(cubeRule("curve(t:creature) 3:>=45%"))).toEqual([["3", 33.3, "near"]]);
    expect(buckets(cubeRule("curve(t:creature) 3:<=15%"))).toEqual([["3", 33.3, "fail"]]);
    expect(buckets(cubeRule("curve(t:creature) 3:<=20%"))).toEqual([["3", 33.3, "near"]]);
  });
  describe("a percent bucket is near when one card moved into or out of it would reach its range", () => {
    // 25 cards: 1 at MV 1, 7 at MV 2, 6 at MV 3, 10 at MV 4, 1 at MV 5. One card is 4 points.
    const pool: Record<string, ReturnType<typeof card>> = {};
    for (const [mv, n] of [[1, 1], [2, 7], [3, 6], [4, 10], [5, 1]]) for (let i = 0; i < n; i++) pool[`M${mv}-${i}`] = card(`M${mv}-${i}`, { mv });
    const run = (text: string, ids = Object.keys(pool)) => evaluate(config({ rules: [rule("r", cube, text)] }), ids, pool).cube.rules[0];
    it("below the range: 7 of 25 (28%) against 30%..36% is near, 6 of 25 (24%) is fail", () => {
      expect(buckets(run("curve() 2:30%..36%"))).toEqual([["2", 28, "near"]]);
      expect(buckets(run("curve() 3:30%..36%"))).toEqual([["3", 24, "fail"]]);
    });
    it("above the range: 10 of 25 (40%) against 30%..36% is near, 11 of 25 (44%) is fail", () => {
      expect(buckets(run("curve() 4:30%..36%"))).toEqual([["4", 40, "near"]]);
      // Swap the MV 1 card for an eleventh MV 4 card: still 25 cards, 11 of them at MV 4.
      const more = { ...pool, X4: card("X4", { mv: 4 }) };
      const ids = [...Object.keys(pool).filter((id) => id !== "M1-0"), "X4"];
      const r = evaluate(config({ rules: [rule("r", cube, "curve() 4:30%..36%")] }), ids, more).cube.rules[0];
      expect(buckets(r)).toEqual([["4", 44, "fail"]]);
    });
    it("one card is a share of the total, not a point: 28% against 29% is near, 24% against 29% is fail", () => {
      expect(buckets(run("curve() 2:>=29% 3:>=29%"))).toEqual([["2", 28, "near"], ["3", 24, "fail"]]);
    });
    it("a target narrower than one card is near from either side", () => {
      expect(buckets(run("curve() 2:30% 4:38%"))).toEqual([["2", 28, "near"], ["4", 40, "near"]]);
    });
    it("the rule is near when every miss is near, fail when one is not", () => {
      expect(run("curve() 1:4% 2:30%..36% 4:30%..36% 5:4%")).toMatchObject({ value: 2, status: "near" });
      expect(run("curve() 2:30%..36% 3:30%..36%")).toMatchObject({ value: 2, status: "fail" });
    });
    it("with no card matching the filter every bucket is 0%: ok when the range allows 0, fail otherwise", () => {
      const r = run("curve(t:instant) 1:0%..10% 2:30%..36%");
      expect(r).toMatchObject({ raw: 0, status: "fail" });
      expect(buckets(r)).toEqual([["1", 0, "ok"], ["2", 0, "fail"]]);
    });
    it("counts keep their tolerance of one card", () => {
      expect(buckets(run("curve() 2:8..9 3:8..9 4:8..9"))).toEqual([["2", 7, "near"], ["3", 6, "fail"], ["4", 10, "near"]]);
    });
  });
  it("rounds a fractional mana value down", () => {
    const cards = { X: card("X", { mv: 2.5 }) };
    const r = evaluate(config({ rules: [rule("r", cube, "curve() 2:1 3:0")] }), ["X"], cards).cube.rules[0];
    expect(buckets(r)).toEqual([["2", 1, "ok"], ["3", 0, "ok"]]);
    const range = evaluate(config({ rules: [rule("r", cube, "curve() 0-1:0 2-3:1")] }), ["X"], cards).cube.rules[0];
    expect(buckets(range)).toEqual([["0–1", 0, "ok"], ["2–3", 1, "ok"]]);
  });
  it("scales bucket counts in a colour like counts, unless fixed or in percent", () => {
    const W = { kind: "color", color: "W" } as const;
    const run = (text: string) => evaluate(config({ cube: { name: "t", targetSize: 20 }, rules: [rule("r", W, text)] }), ALL, BY_ID).colors.W.rules[0];
    expect(run("curve(t:creature) 2:2 3:2").buckets).toMatchObject([{ label: "2", value: 2, raw: 1 }, { label: "3", value: 2, raw: 1 }]);
    expect(buckets(run("curve(t:creature) 2:1 3:1 fixed"))).toEqual([["2", 1, "ok"], ["3", 1, "ok"]]);
    expect(buckets(run("curve(t:creature) 2:50%"))).toEqual([["2", 50, "ok"]]);
  });
  it("has no status without buckets, and reports a filter that cannot run as an error", () => {
    expect(cubeRule("curve(t:creature)")).toMatchObject({ status: "none", value: 0, buckets: [] });
    expect(cubeRule("curve(member:any) 2:1")).toMatchObject({ status: "error" });
  });
  it("runs as a shared rule in each colour", () => {
    const r = evaluate(config({ rules: [rule("c", { kind: "allColors" }, "curve(t:creature) 2:1")] }), ALL, BY_ID);
    expect(r.allColors.rules[0].counts).toEqual({ ok: 2, near: 3, fail: 0, error: 0 });
  });
});

describe("the maybeboard read with the cube's rules", () => {
  // The cube holds W1 U1 C1; the maybeboard keeps W2 W3 U2 WU1 L1 G1 aside, plus W1 (back in the cube) and a card
  // the data does not know.
  const cfg = () => config({
    archetypes: [WU],
    colors: config().colors.map((c) => (c.code === "W" ? { ...c, mechanics: [{ id: "wfly", name: "Flyers", filter: parseFilter("kw:flying") }] } : c)),
    rules: [rule("sets", cube, "every(s:fdn)"), rule("size", cube, "count() <= 3")],
  });
  const mb = ["W2", "W3", "U2", "WU1", "L1", "G1", "W1", "XX9"];
  const r = () => evaluateMaybeboard(cfg(), ["W1", "U1", "C1"], mb, BY_ID);

  it("gives each scope the maybeboard cards of its pool: mono-coloured nonland, archetype colours, lands", () => {
    const x = r();
    expect(x.cube.cards.sort()).toEqual(["G1", "L1", "U2", "W2", "W3", "WU1"]);
    expect(x.colors.W.cards.sort()).toEqual(["W2", "W3"]);
    expect(x.colors.U.cards).toEqual(["U2"]);
    expect(x.colors.L.cards).toEqual(["L1"]);
    expect(x.colors.C.cards).toEqual([]);
    expect(x.archetypes.wu.cards.sort()).toEqual(["U2", "W2", "W3", "WU1"]);
  });
  it("says per card what it would do in the cube: count for a mechanic, break an 'every card' rule", () => {
    const x = r();
    expect(x.colors.W.mechanics[0].perCard).toEqual({ W2: true, W3: false });
    expect(x.cube.rules[0].cards).toEqual(["W3"]);
    expect(x.cube.rules[0].perCard.W2).toBe(true);
    expect(x.archetypes.wu.members.sort()).toEqual(["W2", "W3"]);
  });
  it("is empty without a maybeboard", () => {
    expect(evaluateMaybeboard(cfg(), ["W1"], undefined, BY_ID).cube.cards).toEqual([]);
  });
});

describe("wrarch: the WR in archetype as a metric", () => {
  // Per-deck win rates (delta in points) for WU and WB decks. W1 has a small WU sample (50 games): filters see it,
  // aggregates leave it out like a card with no value.
  const deck = (delta: number, games = 900) => ({ gihWr: 0.55, games, delta });
  const cards = [
    card("W1", { colors: "W", wrByDeck: { WU: deck(4, 50), WB: deck(-1) } }),
    card("U1", { colors: "U", wrByDeck: { WU: deck(2) } }),
    card("WU1", { colors: "WU", wrByDeck: { WU: deck(-3) } }),
    card("B1", { colors: "B", wrByDeck: { WB: deck(5) } }),
    card("W2", { colors: "W" }), // no per-deck data: left out of averages
    card("B2", { colors: "B", wrByDeck: { WB: deck(1) } }),
    card("B3", { colors: "B", wrByDeck: { WB: deck(0) } }),
  ];
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  const ids = cards.map((c) => c.id);
  const archetypes = [{ id: "wu", name: "WU", colors: "WU", mechanics: [] }, { id: "wb", name: "WB", colors: "WB", mechanics: [] }];

  it("averages each card's WR in the archetype's colours, leaving out low-data values and cards without one", () => {
    const r = evaluate(config({ archetypes, rules: [rule("a", { kind: "archetype", id: "wu" }, "avg(wrarch) in -1..0")] }), ids, byId);
    const res = r.archetypes.wu.rules[0];
    expect(res).toMatchObject({ value: -0.5, n: 2, noData: 1, excluded: { lowData: 1, noData: 1 }, status: "ok" });
    expect(res.perCard).toMatchObject({ W1: 4, U1: 2, WU1: -3, W2: null }); // each card's own value, shown as is
    expect(res.warned).toEqual({ W1: ["lowData"] });
  });
  it("is provisional when the cards left out reach PROVISIONAL_SHARE of the cards it is over, and says how many and why", () => {
    expect(PROVISIONAL_SHARE).toBe(0.25);
    const r = evaluate(config({ archetypes, rules: [rule("a", { kind: "allArchetypes" }, "avg(wrarch) >= 0")] }), ids, byId);
    expect(r.archetypes.wu.rules[0]).toMatchObject({ provisional: true }); // 2 of 4 left out
    expect(leftOutText(r.archetypes.wu.rules[0])).toBe("2 cards; 2 left out: 1 low data, 1 no data");
    expect(r.archetypes.wb.rules[0]).toMatchObject({ provisional: false, excluded: { lowData: 0, noData: 1 } }); // 1 of 5
    expect(leftOutText(r.archetypes.wb.rules[0])).toBe("4 cards; 1 left out: 1 no data");
  });
  it("leaves low-data values out of every(wrarch …) too: they neither break it nor pass it", () => {
    const r = evaluate(config({ archetypes, rules: [rule("a", { kind: "archetype", id: "wu" }, "every(wrarch) <= 3")] }), ids, byId);
    expect(r.archetypes.wu.rules[0]).toMatchObject({ value: 0, status: "ok", excluded: { lowData: 1, noData: 1 } });
  });
  it("adds no left-out counts to metrics that are not win rates", () => {
    expect(cubeRule("avg(mv) in 1..3")).not.toHaveProperty("excluded");
    expect(leftOutText(cubeRule("avg(mv) in 1..3"))).toBe("");
  });
  it("reads each archetype's own colours in a rule for every archetype", () => {
    const r = evaluate(config({ archetypes, rules: [rule("a", { kind: "allArchetypes" }, "avg(wrarch) >= 0")] }), ids, byId);
    expect(r.archetypes.wu.rules[0].value).toBe(-0.5); // U1 2, WU1 -3; W1 low data, W2 none
    expect(r.archetypes.wb.rules[0].value).toBe(1.25); // W1 -1, B1 5, B2 1, B3 0; W2 has none
  });
  it("filters on it inside an archetype", () => {
    const r = evaluate(config({ archetypes, rules: [rule("a", { kind: "archetype", id: "wu" }, "count(wrarch>=2)")] }), ids, byId);
    expect(r.archetypes.wu.rules[0].cards.sort()).toEqual(["U1", "W1"]);
  });
  it("has no value outside an archetype", () => {
    const r = evaluate(config({ archetypes, rules: [rule("c", cube, "avg(wrarch) >= 0"), rule("w", { kind: "color", color: "W" }, "avg(wrarch) >= 0")] }), ids, byId);
    expect(r.cube.rules[0]).toMatchObject({ value: null, n: 0, noData: 7 });
    expect(r.colors.W.rules[0]).toMatchObject({ value: null, n: 0 });
  });
});

describe("averages leave out cards whose win rate carries a warning", () => {
  // A ⚠ on a win rate (wrWarnings): lowData under WR_LOW_GAMES games, pickLate / pickEarly when the GIH WR is far from
  // what the card's ATA predicts. Averages over wr, wrraw and wrarch leave those cards out like cards with no value.
  const ok = (id: string, wrDelta: number, over = {}) => card(id, { colors: "W", wrDelta, wrRaw: 0.55 + wrDelta / 100, games: 5000, ata: 5, ataResidual: 0, ...over });
  const cards = [
    ok("A", 2),
    ok("B", 10, { ata: 9, ataResidual: 5 }), // pickLate
    ok("C", -6, { games: 100 }), // lowData
    ok("D", 1, { games: 150, ata: 2.5, ataResidual: -5 }), // lowData and pickEarly: one card left out, counted once
    card("E", { colors: "W" }), // no data
  ];
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  const ids = cards.map((c) => c.id);
  const one = (text: string, extra: typeof cards = []) => {
    const all = cards.concat(extra);
    return evaluate(config({ rules: [rule("r", cube, text)] }), all.map((c) => c.id), Object.fromEntries(all.map((c) => [c.id, c]))).cube.rules[0];
  };

  it("avg(wr) averages only the cards without a warning, and counts each card left out once, by its first warning", () => {
    const res = evaluate(config({ rules: [rule("r", cube, "avg(wr) >= 0")] }), ids, byId).cube.rules[0];
    expect(res).toMatchObject({ value: 2, n: 1, noData: 1, excluded: { lowData: 2, pickLate: 1, pickEarly: 0, noData: 1 } });
    expect(res.warned).toEqual({ B: ["pickLate"], C: ["lowData"], D: ["lowData", "pickEarly"] });
    expect(res.perCard).toMatchObject({ A: 2, B: 10, C: -6, D: 1, E: null }); // each card's own value, shown as is
    const { lowData, pickLate, pickEarly, noData } = res.excluded!;
    expect(res.n! + lowData + pickLate + pickEarly + noData).toBe(cards.length);
  });
  it("avg(wrraw) leaves out the same cards", () => {
    const res = evaluate(config({ rules: [rule("r", cube, "avg(wrraw) >= 50%")] }), ids, byId).cube.rules[0];
    expect(res.value).toBeCloseTo(0.57, 5);
    expect(res).toMatchObject({ n: 1, excluded: { lowData: 2, pickLate: 1, pickEarly: 0, noData: 1 } });
  });
  it("says why in words, and is provisional when the cards left out reach PROVISIONAL_SHARE", () => {
    const res = one("avg(wr) >= 0");
    expect(leftOutText(res)).toBe("1 card; 4 left out: 2 low data, 1 picked late, 1 no data");
    expect(res.provisional).toBe(true); // 4 of 5
    // Eight clean cards and one picked late: 1 of 9 left out, under a quarter.
    const clean = ["F", "G", "H", "I", "J", "K", "L"].map((id) => ok(id, 1));
    const pool = Object.fromEntries([...cards, ...clean].map((c) => [c.id, c]));
    const over = (list: string[]) => evaluate(config({ rules: [rule("r", cube, "avg(wr) >= 0")] }), list, pool).cube.rules[0];
    const res2 = over(["A", "B", ...clean.map((c) => c.id)]);
    expect(res2).toMatchObject({ value: 1.125, n: 8, provisional: false, excluded: { lowData: 0, pickLate: 1, pickEarly: 0, noData: 0 } });
    expect(leftOutText(res2)).toBe("8 cards; 1 left out: 1 picked late");
    expect(leftOutText(over(["A", "F", "G"]))).toBe("3 cards; none left out");
  });
  it("avg(wrarch) leaves out low data in the archetype's colours and cards picked far from their WR", () => {
    const deck = (delta: number, games = 900) => ({ gihWr: 0.55, games, delta });
    const arch = [
      card("P", { colors: "W", games: 5000, wrByDeck: { WU: deck(3) } }),
      card("Q", { colors: "U", games: 5000, ata: 9, ataResidual: 6, wrByDeck: { WU: deck(8) } }), // pickLate
      card("R", { colors: "U", games: 5000, ataResidual: -4.5, wrByDeck: { WU: deck(-7) } }), // pickEarly
      card("S", { colors: "W", games: 5000, wrByDeck: { WU: deck(9, 40) } }), // lowData in WU decks
      card("T", { colors: "W", games: 5000, wrByDeck: { WU: deck(1) } }),
    ];
    const r = evaluate(config({ archetypes: [{ id: "wu", name: "WU", colors: "WU", mechanics: [] }], rules: [rule("a", { kind: "archetype", id: "wu" }, "avg(wrarch) >= 0")] }),
      arch.map((c) => c.id), Object.fromEntries(arch.map((c) => [c.id, c])));
    const res = r.archetypes.wu.rules[0];
    expect(res).toMatchObject({ value: 2, n: 2, excluded: { lowData: 1, pickLate: 1, pickEarly: 1, noData: 0 }, provisional: true });
    expect(res.warned).toEqual({ Q: ["pickLate"], R: ["pickEarly"], S: ["lowData"] });
    expect(leftOutText(res)).toBe("2 cards; 3 left out: 1 low data, 1 picked late, 1 picked early");
  });
  it("leaves counts, filters and every rules as they are", () => {
    expect(one("count(wr>=1)")).toMatchObject({ value: 3 }); // A, B, D: warnings do not change what a filter matches
    expect(one("count(wr>=1)")).not.toHaveProperty("excluded");
    const every = one("every(wr) <= 5");
    expect(every).toMatchObject({ value: 1, cards: ["B"] }); // B (picked late) still breaks it
    expect(every).not.toHaveProperty("excluded");
  });
  it("leaves metrics that are not win rates as they are", () => {
    expect(one("avg(ata) <= 9")).toMatchObject({ n: 4 });
    expect(one("avg(ata) <= 9")).not.toHaveProperty("excluded");
  });
});
