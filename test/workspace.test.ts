import { describe, expect, it } from "vitest";
import { createWorkspace, decodeRules, encodeRules, parseFilter, type Project } from "../src/index.ts";
import { BY_ID, CARDS, card, config, rule } from "./fixtures/cards.ts";

// The cube holds W1 W2 W3 U1 WU1 L1; the rest of CARDS plus two extra white cards are outside it.
const OUTSIDE = [
  card("W4", { name: "Dawn Skirmisher", colors: "W", mv: 2, wrDelta: 5, printSets: ["fdn"] }),
  card("W5", { name: "Old White Flyer", colors: "W", mv: 3, keywords: ["flying"], wrDelta: 7, printSets: ["m10"], set: "m10" }),
];
const cardsById = { ...BY_ID, ...Object.fromEntries(OUTSIDE.map((c) => [c.id, c])) };
const IN = ["W1", "W2", "W3", "U1", "WU1", "L1"];

function project(): Project {
  return {
    version: 1,
    original: [...IN],
    current: [...IN],
    config: config({
      archetypes: [{ id: "wu", name: "Azorius Flyers", colors: "WU", mechanics: [{ id: "fly", name: "Flyers", filter: parseFilter("kw:flying"), constraint: { kind: "min", min: 2 } }] }],
      rules: [
        rule("size", { kind: "cube" }, "count() <= 6"),
        rule("sets", { kind: "cube" }, "every(s:fdn,trk)"),
        rule("w-cre", { kind: "color", color: "W" }, "count(t:creature) >= 3", { name: "White creatures" }),
        rule("wr", { kind: "cube" }, "avg(wr) >= 8", { priority: "secondary", name: "High WR" }),
      ],
    }),
  };
}
const ws = () => createWorkspace(project(), cardsById);

describe("check", () => {
  it("passes only when every primary rule and mechanic is met, and lists misses and warnings in plain words", () => {
    const r = ws().check();
    expect(r.ok).toBe(false);
    expect(r.size).toBe(6);
    expect(r.failing.map((f) => f.id).sort()).toEqual(["fly", "w-cre"]);
    expect(r.failing.find((f) => f.id === "w-cre")).toMatchObject({
      scope: "White", name: "White creatures", status: "near", value: 2, target: "≥ 3", rule: "count(t:creature) >= 3",
    });
    expect(r.warnings.map((f) => f.id)).toEqual(["wr"]);
  });
});

describe("curve rules", () => {
  // White creatures in the cube: W1 (mv 2), W2 (mv 3).
  const curve = () => {
    const w = ws();
    w.setRule({ id: "w-curve", name: "White curve", scope: "color:W", text: "curve(t:creature) 2:2..3 3:1 4+:10%..20%" });
    return w;
  };
  it("check lists a curve with each bucket, its value, target and status", () => {
    const f = curve().check().failing.find((x) => x.id === "w-curve");
    expect(f).toMatchObject({ status: "near", value: 2, target: "MV2 2–3 · MV3 = 1 · MV4+ 10%–20%", rule: "curve(t:creature) 2:2..3 3:1 4+:10%..20%" });
    expect(f?.buckets).toEqual([
      { label: "2", value: 1, target: "2–3", status: "near" },
      { label: "3", value: 1, target: "= 1", status: "ok" },
      { label: "4+", value: 0, target: "10%–20%", status: "near" }, // 2 creatures: one card is 50 points
    ]);
  });
  it("explain lists the counted cards with their mana value", () => {
    const e = curve().explain("w-curve");
    expect(e.cards.map((c) => [c.name, c.value]).sort()).toEqual([["W1", 2], ["W2", 3]]);
    expect(e.buckets?.map((b) => b.label)).toEqual(["2", "3", "4+"]);
  });
  it("labels a range bucket 1–3 in the target and in the buckets", () => {
    const w = ws();
    w.setRule({ id: "w-range", name: "White range", scope: "color:W", text: "curve(t:creature) 1-3:2..4 4+:0" });
    const e = w.explain("w-range");
    expect(e.target).toBe("MV1–3 2–4 · MV4+ = 0");
    expect(e.buckets).toEqual([
      { label: "1–3", value: 2, target: "2–4", status: "ok" },
      { label: "4+", value: 0, target: "= 0", status: "ok" },
    ]);
  });
  it("cannot turn a mechanic into a curve", () => {
    expect(() => ws().setMechanic({ id: "fly", text: "curve(kw:flying) 2:1" })).toThrowError(/counts cards/);
  });
});

describe("explain", () => {
  it("shows a rule's value and the cards behind it", () => {
    const e = ws().explain("w-cre");
    expect(e).toMatchObject({ id: "w-cre", scope: "White", value: 2, status: "near", rule: "count(t:creature) >= 3" });
    expect(e.cards.map((c) => c.name).sort()).toEqual(["W1", "W2"]);
  });
  it("finds archetype mechanics too, and names the known ids when one is unknown", () => {
    expect(ws().explain("fly")).toMatchObject({ scope: "Azorius Flyers", value: 1 });
    expect(() => ws().explain("nope")).toThrowError(/Unknown rule "nope".*size.*fly/);
  });
});

describe("search", () => {
  it("finds cards outside the cube that match a filter and that the cube's 'every card' rules allow", () => {
    const names = ws().search("c=w").cards.map((c) => c.name);
    expect(names).toEqual(["Dawn Skirmisher"]);
    expect(ws().search("c=w", { respectCubeRules: false, sort: "wr" }).cards.map((c) => c.name)).toEqual(["Old White Flyer", "Dawn Skirmisher"]);
  });
  it("applies any 'every card' rule of the cube, letting through cards with no data for its metric", () => {
    const w = ws();
    w.setRule({ id: "sets", text: "every(r:common,uncommon)" });
    w.setRule({ id: "wr-floor", name: "WR floor", scope: "cube", text: "every(wr) >= 4" });
    const pool = { ...cardsById, R1: card("R1", { name: "Rare White", colors: "W", rarity: "rare", wrDelta: 10 }), N1: card("N1", { name: "No Data White", colors: "W" }) };
    const names = createWorkspace(w.project, pool).search("c=w", { sort: "name" }).cards.map((c) => c.name);
    expect(names).toEqual(["Dawn Skirmisher", "No Data White", "Old White Flyer"]);
  });
  it("sorts by CubeCobra popularity by default, or by any metric", () => {
    const pool = { ...cardsById, P1: card("P1", { name: "Popular", colors: "W", ccCubes: 900, wrDelta: -5 }), P2: card("P2", { name: "Niche", colors: "W", ccCubes: 10, wrDelta: 9 }) };
    const w = createWorkspace(project(), pool);
    expect(w.search("c=w").cards.map((c) => c.name)).toEqual(["Popular", "Niche", "Dawn Skirmisher"]);
    expect(w.search("c=w", { sort: "wr" }).cards.map((c) => c.name)).toEqual(["Niche", "Dawn Skirmisher", "Popular"]);
  });
  it("sorts the other way with reverse: the lowest WR Δ first, negatives included", () => {
    const pool = { ...cardsById, P1: card("P1", { name: "Popular", colors: "W", ccCubes: 900, wrDelta: -5 }), P2: card("P2", { name: "Niche", colors: "W", ccCubes: 10, wrDelta: 9 }) };
    const w = createWorkspace(project(), pool);
    expect(w.search("c=w", { sort: "wr", reverse: true }).cards.map((c) => c.name)).toEqual(["Popular", "Dawn Skirmisher", "Niche"]);
  });
  it("limits the search to a colour or archetype", () => {
    const names = ws().search("t:creature", { scope: "wu" }).cards.map((c) => c.id).sort();
    expect(names).toEqual(["U2", "W4", "WU2"].filter((id) => cardsById[id].type.includes("Creature")));
  });
  it("explains a filter it cannot read", () => {
    expect(() => ws().search("foo:bar")).toThrowError(/Unknown filter "foo"/);
  });
  it("returns each card's WR Δ in points", () => {
    expect(ws().search("c=w").cards[0]).toMatchObject({ name: "Dawn Skirmisher", wrDelta: 5 });
  });
});

describe("averages and win-rate warnings", () => {
  // W2 is picked later than its WR suggests, W3 rests on 50 games: the cube's avg(wr) rule leaves both out, like L1 (no data).
  const pool = { ...cardsById, W2: { ...cardsById.W2, games: 5000, ata: 9, ataResidual: 5 }, W3: { ...cardsById.W3, games: 50 } };
  const w = () => createWorkspace(project(), pool);
  it("explain and check say how many cards the average left out and why; explain marks each card left out", () => {
    const e = w().explain("wr");
    expect(e.value).toBeCloseTo((1.5 + 0.5 + 4.5) / 3, 5);
    expect(e).toMatchObject({ excluded: { lowData: 1, pickLate: 1, pickEarly: 0, noData: 1 }, provisional: true,
      leftOut: "3 cards; 3 left out: 1 low data, 1 picked late, 1 no data" });
    expect(e.cards.find((c) => c.id === "W2")).toMatchObject({ value: 3, leftOut: ["pickLate"] });
    expect(e.cards.find((c) => c.id === "W3")).toMatchObject({ leftOut: ["lowData"] });
    expect(e.cards.find((c) => c.id === "W1")).not.toHaveProperty("leftOut");
    expect(w().check().warnings.find((f) => f.id === "wr")).toMatchObject({ provisional: true, excluded: { pickLate: 1 } });
  });
});

describe("WR in archetype", () => {
  // W2 (in the cube, flying: the archetype's "fly" mechanic counts it) and W4 (outside) have per-deck win rates.
  const pool = {
    ...cardsById,
    W2: { ...cardsById.W2, wrByDeck: { WU: { gihWr: 0.6, games: 800, delta: 4.5 }, WB: { gihWr: 0.5, games: 900, delta: -1 } } },
    W4: { ...cardsById.W4, wrByDeck: { WU: { gihWr: 0.5, games: 300, delta: -2 } } },
    W5: { ...cardsById.W5, wrByDeck: { WU: { gihWr: 0.7, games: 12, delta: 15 } } },
  };
  const w = () => createWorkspace(project(), pool);

  it("search in an archetype gives each card its WR in the archetype's colours, null without one; every card keeps its raw wrByDeck", () => {
    const r = w().search("t:creature", { scope: "wu", respectCubeRules: false, sort: "name" });
    expect(r.cards.find((c) => c.id === "W4")).toMatchObject({ wrArchetype: { colors: "WU", gihWr: 0.5, games: 300, delta: -2, lowData: false }, wrByDeck: pool.W4.wrByDeck });
    // A small sample is still given, marked low data.
    expect(r.cards.find((c) => c.id === "W5")).toMatchObject({ wrArchetype: { delta: 15, games: 12, lowData: true } });
    expect(r.cards.find((c) => c.id === "WU2")).toMatchObject({ wrArchetype: null });
    expect(r.cards.find((c) => c.id === "WU2")).not.toHaveProperty("wrByDeck");
  });
  it("explain and check report the cards an archetype average left out, and whether it is provisional", () => {
    const ws2 = w();
    ws2.setRule({ id: "wra", name: "WR in archetype", scope: "archetype:wu", text: "avg(wrarch) >= 0" });
    // The WU cube cards: W1 W2 W3 U1 WU1 (+ L1, a land, outside the pool); only W2 has a WU value.
    expect(ws2.explain("wra")).toMatchObject({ value: 4.5, excluded: { lowData: 0, noData: 4 }, provisional: true, leftOut: "1 card; 4 left out: 4 no data" });
    expect(ws2.check().warnings.concat(ws2.check().failing).find((f) => f.id === "wra")).toBeUndefined(); // met
    ws2.setRule({ id: "wra", text: "avg(wrarch) >= 9" });
    expect(ws2.check().failing.find((f) => f.id === "wra")).toMatchObject({ provisional: true, excluded: { lowData: 0, noData: 4 } });
  });
  it("search filters on wrarch in an archetype; outside one it matches nothing", () => {
    expect(w().search("wrarch>=-5", { scope: "wu", respectCubeRules: false }).cards.map((c) => c.id).sort()).toEqual(["W4", "W5"]);
    expect(w().search("wrarch>=-5", { respectCubeRules: false }).total).toBe(0);
  });
  it("search outside an archetype has no WR in archetype", () => {
    expect(w().search("c=w", { scope: "W" }).cards[0]).not.toHaveProperty("wrArchetype");
    expect(w().search("c=w").cards[0]).not.toHaveProperty("wrArchetype");
  });
  it("explain of an archetype's mechanic gives its cards' WR in the archetype's colours; a colour rule does not", () => {
    expect(w().explain("fly").cards).toMatchObject([{ id: "W2", wrArchetype: { colors: "WU", delta: 4.5, games: 800, gihWr: 0.6 } }]);
    expect(w().explain("w-cre").cards[0]).not.toHaveProperty("wrArchetype");
  });
});

describe("ATA (17Lands average pick when taken)", () => {
  const pool = {
    ...cardsById,
    W4: { ...cardsById.W4, ata: 4.2, ataPicks: 900 },
    W5: { ...cardsById.W5, ata: 1.9, ataPicks: 1500 },
    P1: card("P1", { name: "Picked Late", colors: "W", ata: 9.5, ataPicks: 40 }),
  };
  const w = () => createWorkspace(project(), pool);
  it("search sorts by ATA, earliest pick first, cards without one last, and carries ata and ataPicks", () => {
    const r = w().search("c=w", { respectCubeRules: false, sort: "ata" });
    expect(r.cards.map((c) => c.id)).toEqual(["W5", "W4", "P1"]);
    expect(r.cards[0]).toMatchObject({ ata: 1.9, ataPicks: 1500 });
  });
  it("search cards carry ataResidual and their win-rate warnings", () => {
    const p = { ...pool, W4: { ...pool.W4, wrRaw: 0.5, games: 3000, ataResidual: -4.5 }, W5: { ...pool.W5, wrRaw: 0.66, games: 3000, ataResidual: 5 } };
    expect(createWorkspace(project(), p).search("c=w", { respectCubeRules: false, sort: "ata" }).cards.find((c) => c.id === "W4"))
      .toMatchObject({ ataResidual: -4.5, wrWarnings: ["pickEarly"] });
    // W5 is taken at pick 1.9: a gap above the line is no "picked later" for an early pick.
    expect(createWorkspace(project(), p).search("c=w", { respectCubeRules: false, sort: "ata" }).cards.find((c) => c.id === "W5")).toMatchObject({ wrWarnings: [] });
  });
  it("filters on ata", () => {
    expect(w().search("ata<=5", { respectCubeRules: false, sort: "name" }).cards.map((c) => c.id)).toEqual(["W4", "W5"]);
  });
});

describe("search with member:", () => {
  // Outside the cube in WU: U2 (mv 2), WU2 (mv 2, hybrid), C1 (mv 2), W4 (mv 2), W5 (mv 3, flying).
  function memberProject(): Project {
    const p = project();
    p.config.archetypes = [{ id: "wu", name: "Azorius Flyers", colors: "WU", mechanics: [
      { id: "fly", name: "Flyers", filter: parseFilter("kw:flying") },
      { id: "cheap", name: "Cheap", priority: "secondary", filter: parseFilter("mv<=2 -c:c") },
      { id: "gold", name: "Gold", priority: "secondary", filter: parseFilter("c=scope") },
    ] }];
    p.config.colors.find((c) => c.code === "W")!.mechanics = [{ id: "w-fly", name: "White flyers", filter: parseFilter("kw:flying") }];
    return p;
  }
  const find = (filter: string, scope?: string) =>
    createWorkspace(memberProject(), cardsById).search(filter, { scope, respectCubeRules: false, sort: "name" }).cards.map((c) => c.id);
  it("matches the cards of one mechanic of the archetype given as scope", () => {
    expect(find("member:fly", "wu")).toEqual(["W5"]);
    expect(find("member:gold", "archetype:wu")).toEqual(["WU2"]);
  });
  it("matches any, primary or secondary mechanics, as in the archetype's rules", () => {
    expect(find("member:primary", "wu")).toEqual(["W5"]);
    expect(find("member:secondary", "wu")).toEqual(["W4", "U2", "WU2"]);
    expect(find("member:any", "wu")).toEqual(["W4", "W5", "U2", "WU2"]);
    expect(find("member:nope", "wu")).toEqual([]);
    expect(find("t:creature -member:any", "wu")).toEqual([]);
  });
  it("matches the mechanics of a colour given as scope", () => {
    expect(find("member:w-fly", "W")).toEqual(["W5"]);
    expect(find("member:any", "color:W")).toEqual(["W5"]);
  });
  it("asks for a colour or an archetype when there is no scope", () => {
    expect(() => find("member:any")).toThrowError(/member:.*scope.*colour or an archetype/);
    expect(() => find("member:any", "cube")).toThrowError(/member:.*scope.*colour or an archetype/);
  });
});

describe("rules saved with the old adjusted WR", () => {
  it("check, rules and explain still answer, and the rule reads as an error to rewrite", () => {
    const p = project();
    p.config.rules.push({ id: "old", name: "Old WR", scope: { kind: "cube" }, measure: { kind: "avg", metric: "wrAdj" as never }, constraint: { kind: "min", min: 0.55 } });
    const w = createWorkspace(p, cardsById);
    expect(w.check().failing.find((f) => f.id === "old")).toMatchObject({ status: "error", target: "≥ 0.55" });
    expect(w.rules().find((r) => r.id === "old")?.text).toBe("avg(wrAdj) >= 0.55");
    expect(w.explain("old").error).toMatch(/wrAdj/);
  });
});

describe("WR Δ targets", () => {
  it("reads targets in signed points", () => {
    const w = ws();
    w.setRule({ id: "wr-band", name: "WR band", scope: "cube", text: "avg(wr) in -1..3" });
    w.setRule({ id: "wr", text: "avg(wr) >= 8" });
    expect(w.explain("wr-band").target).toBe("−1.0 to +3.0");
    expect(w.explain("wr").target).toBe("≥ +8.0");
  });
});

describe("trying and applying changes", () => {
  it("shows which rules change before touching the cube", () => {
    const w = ws();
    const t = w.tryChanges({ add: ["Dawn Skirmisher"], remove: ["U1"] });
    expect(t.size).toEqual({ before: 6, after: 6 });
    expect(t.changed.find((x) => x.id === "w-cre")).toMatchObject({ before: { value: 2, status: "near" }, after: { value: 3, status: "ok" } });
    expect(w.project.current).toEqual(IN);
  });
  it("applies changes, tracks them against the original list and writes the changelist", () => {
    const w = ws();
    w.applyChanges({ add: ["dawn skirmisher"], remove: ["W1"] });
    expect(w.project.current).toContain("W4");
    expect(w.project.current).not.toContain("W1");
    expect(w.changes().text).toBe("Changes: 1 in, 1 out\n\nRemove:\n- W1\n\nAdd:\n+ Dawn Skirmisher (FDN) 1");
  });
  it("refuses unknown names with suggestions, and cards already in or not in the cube", () => {
    expect(() => ws().tryChanges({ add: ["Dawn Skirmishr"] })).toThrowError(/No card named "Dawn Skirmishr".*Dawn Skirmisher/);
    expect(() => ws().tryChanges({ add: ["W1"] })).toThrowError(/already in the cube/);
    expect(() => ws().tryChanges({ remove: ["W4"] })).toThrowError(/not in the cube/);
  });
});

describe("maybeboard", () => {
  it("moves removed cards to the maybeboard and keeps candidates there", () => {
    const w = ws();
    w.applyChanges({ add: ["Dawn Skirmisher"], remove: ["U1"], toMaybeboard: true });
    w.maybeboard({ add: ["Old White Flyer"] });
    expect(w.project.maybeboard).toEqual(["U1", "W5"]);
    expect(w.project.current).not.toContain("U1");
  });
  it("takes a card out of the maybeboard when it goes back into the cube", () => {
    const w = ws();
    w.maybeboard({ add: ["Dawn Skirmisher"] });
    w.applyChanges({ add: ["Dawn Skirmisher"] });
    expect(w.project.maybeboard).toEqual([]);
  });
  it("lists the maybeboard changes in the changelist", () => {
    const w = ws();
    w.applyChanges({ remove: ["U1"], toMaybeboard: true });
    expect(w.changes().text).toBe("Changes: 0 in, 1 out\n\nRemove:\n- U1\n\nMaybeboard:\n+ U1 (FDN) 1");
  });
  it("refuses a card already in the cube", () => {
    expect(() => ws().maybeboard({ add: ["W1"] })).toThrowError(/in the cube/);
  });
  it("searches the maybeboard: only its cards, every one of them whatever the 'every card' rules say", () => {
    const w = ws();
    w.maybeboard({ add: ["Old White Flyer", "U2"] });
    expect(w.search("c=w", { source: "maybeboard", sort: "name" }).cards.map((c) => c.name)).toEqual(["Old White Flyer"]);
    expect(w.search("", { source: "maybeboard", sort: "name" }).cards.map((c) => c.id)).toEqual(["W5", "U2"].sort((a, b) => cardsById[a].name.localeCompare(cardsById[b].name)));
    expect(w.search("c=w").cards.map((c) => c.name)).toEqual(["Dawn Skirmisher"]);
  });
  it("searches the maybeboard in a colour or archetype, with member:", () => {
    const w = ws();
    w.maybeboard({ add: ["Old White Flyer", "Dawn Skirmisher"] });
    expect(w.search("member:fly", { source: "maybeboard", scope: "wu" }).cards.map((c) => c.name)).toEqual(["Old White Flyer"]);
    expect(w.search("t:creature", { source: "maybeboard", scope: "U" }).total).toBe(0);
  });
  it("finds nothing in an empty maybeboard and refuses an unknown source", () => {
    expect(ws().search("c=w", { source: "maybeboard" })).toEqual({ total: 0, cards: [] });
    expect(() => ws().search("c=w", { source: "sideboard" as "maybeboard" })).toThrowError(/Unknown source "sideboard"/);
  });
});

describe("rules as text", () => {
  it("lists every rule with its scope and text", () => {
    expect(ws().rules().find((r) => r.id === "w-cre")).toEqual({
      id: "w-cre", name: "White creatures", scope: "color:W", priority: "primary", text: "count(t:creature) >= 3",
    });
  });
  it("adds, changes and removes rules written as text", () => {
    const w = ws();
    w.setRule({ id: "u-cre", name: "Blue creatures", scope: "color:U", text: "count(t:creature) >= 1" });
    expect(w.explain("u-cre")).toMatchObject({ value: 1, status: "ok" });
    w.setRule({ id: "u-cre", text: "count(t:creature) >= 2 " });
    expect(w.explain("u-cre")).toMatchObject({ status: "near", name: "Blue creatures" });
    w.setRule({ id: "every-arch", name: "Gold", scope: "allArchetypes", text: "count(c=scope) = 1 fixed" });
    expect(w.explain("every-arch").scope).toBe("each archetype");
    w.removeRule("u-cre");
    expect(w.rules().some((r) => r.id === "u-cre")).toBe(false);
  });
  it("rejects a rule it cannot read without changing anything", () => {
    const w = ws();
    expect(() => w.setRule({ id: "x", name: "x", scope: "cube", text: "count(foo:bar)" })).toThrowError(/Unknown filter/);
    expect(() => w.setRule({ id: "x", name: "x", scope: "colour:Q", text: "count()" })).toThrowError(/scope/);
    expect(w.rules().some((r) => r.id === "x")).toBe(false);
  });
});

describe("mechanics as text", () => {
  it("lists the mechanics of colours and archetypes with their text", () => {
    expect(ws().mechanics()).toContainEqual({ id: "fly", name: "Flyers", scope: "archetype:wu", priority: "primary", text: "count(kw:flying) >= 2" });
  });
  it("adds, changes and removes a mechanic in a colour or an archetype", () => {
    const w = ws();
    w.setMechanic({ id: "w-rem", name: "Removal", scope: "color:W", text: "otag:removal >= 1" });
    expect(w.explain("w-rem")).toMatchObject({ kind: "mechanic", scope: "White", value: 1, status: "ok" });
    w.setMechanic({ id: "fly", text: "kw:flying >= 1", priority: "secondary" });
    expect(w.mechanics().find((m) => m.id === "fly")).toMatchObject({ name: "Flyers", priority: "secondary", text: "count(kw:flying) >= 1" });
    w.removeMechanic("w-rem");
    expect(w.mechanics().some((m) => m.id === "w-rem")).toBe(false);
  });
  it("needs a colour or archetype scope for a new mechanic", () => {
    expect(() => ws().setMechanic({ id: "x", name: "x", scope: "cube", text: "otag:removal" })).toThrowError(/colour or an archetype/);
  });
});

describe("archetypes", () => {
  it("lists each archetype with its colours, notes, mechanic ids and the ids of the rules scoped to it", () => {
    const w = ws();
    w.setRule({ id: "wu-fly", scope: "archetype:wu", text: "count(kw:flying) >= 1" });
    expect(w.archetypes()).toEqual([{ id: "wu", name: "Azorius Flyers", colors: "WU", description: "", mechanics: ["fly"], rules: ["wu-fly"] }]);
  });
  it("changes only the fields given, like the Edit archetype dialog: name trimmed, colours in WUBRG order", () => {
    const w = ws();
    // The archetype counts the cube's nonland cards in its colours: W1 W2 W3 U1 WU1 in WU, W1 W2 W3 in GW.
    w.setRule({ id: "arch-size", scope: "archetype:wu", text: "count() >= 1" });
    expect(w.explain("arch-size").value).toBe(5);
    expect(w.setArchetype({ id: "wu", name: " Selesnya Skies ", colors: "gw" })).toEqual({
      id: "wu", name: "Selesnya Skies", colors: "WG", description: "", mechanics: ["fly"], rules: ["arch-size"],
    });
    expect(w.explain("arch-size")).toMatchObject({ scope: "Selesnya Skies", value: 3 });
    w.setArchetype({ id: "wu", description: "Fliers and tokens." });
    expect(w.archetypes()[0]).toMatchObject({ name: "Selesnya Skies", colors: "WG", description: "Fliers and tokens." });
    w.setArchetype({ id: "wu", description: "" });
    expect(w.archetypes()[0].description).toBe("");
  });
  it("keeps the fields a caller sends as null, as some tool callers send unset arguments", () => {
    const w = ws();
    w.setArchetype({ id: "wu", description: "Fliers and tokens." });
    w.setArchetype({ id: "wu", name: "Azorius Skies", colors: null, description: null });
    expect(w.archetypes()[0]).toMatchObject({ name: "Azorius Skies", colors: "WU", description: "Fliers and tokens." });
    expect(() => w.setArchetype({ id: "gr", name: "Gruul", colors: null })).toThrowError(/New archetype "gr" needs colours/);
  });
  it("creates an archetype from a new id, with no mechanics yet; a rule can then be scoped to it", () => {
    const w = ws();
    expect(w.setArchetype({ id: "wb-control", name: "Orzhov Control", colors: "W/B", description: "Removal first." })).toEqual({
      id: "wb-control", name: "Orzhov Control", colors: "WB", description: "Removal first.", mechanics: [], rules: [],
    });
    w.setRule({ id: "wb-removal", scope: "archetype:wb-control", text: "count(otag:removal) >= 1" });
    expect(w.explain("wb-removal")).toMatchObject({ scope: "Orzhov Control", value: 1, status: "ok" });
    // Like the dialog, a name is optional: without one the archetype stays off the star.
    expect(w.setArchetype({ id: "ug", colors: "UG" }).name).toBe("");
  });
  it("rejects what the dialog would not save, without changing anything", () => {
    const w = ws();
    let calls = 0;
    w.onChange(() => calls++);
    expect(() => w.setArchetype({ id: "gr", name: "Gruul" })).toThrowError(/New archetype "gr" needs colours/);
    expect(() => w.setArchetype({ id: "mono", colors: "W" })).toThrowError(/2 to 5 colours/);
    expect(() => w.setArchetype({ id: "wu", colors: "WUX" })).toThrowError(/W, U, B, R, G/);
    expect(() => w.setArchetype({ id: "Bad Id", colors: "WU" })).toThrowError(/lower-case letters, digits and dashes/);
    expect(() => w.setArchetype({ id: "", colors: "WU" })).toThrowError(/lower-case letters, digits and dashes/);
    expect(() => w.setArchetype({ id: "wu", colors: "" })).toThrowError(/2 to 5 colours/);
    expect(w.archetypes().map((a) => [a.id, a.colors])).toEqual([["wu", "WU"]]);
    expect(calls).toBe(0);
  });
  it("removes an archetype with its mechanics and the rules scoped to it, like the dialog's Delete", () => {
    const w = ws();
    w.setRule({ id: "wu-size", scope: "archetype:wu", text: "count() >= 1" });
    w.setRule({ id: "gold", scope: "allArchetypes", text: "count(c=scope) >= 1" });
    expect(w.removeArchetype("wu")).toEqual({ id: "wu", mechanics: ["fly"], rules: ["wu-size"] });
    expect(w.archetypes()).toEqual([]);
    expect(w.mechanics().some((m) => m.id === "fly")).toBe(false);
    expect(w.rules().map((r) => r.id)).toEqual(["size", "sets", "w-cre", "wr", "gold"]);
    expect(w.check().failing.map((f) => f.id)).toEqual(["w-cre"]);
    expect(() => w.removeArchetype("wu")).toThrowError(/Unknown archetype "wu"/);
  });
});

describe("listeners", () => {
  it("tells listeners when the project changes, so the page can redraw", () => {
    const w = ws();
    let calls = 0;
    w.onChange(() => calls++);
    w.applyChanges({ remove: ["W1"] });
    w.setRule({ id: "size", text: "count() <= 5" });
    expect(calls).toBe(2);
  });
});

void CARDS;

describe("About text for CubeCobra", () => {
  it("keeps the intro (the cube's description) and the star image address in the project", () => {
    const w = ws();
    expect(w.aboutSettings()).toEqual({ intro: "", starImage: "", starLink: false, cubeId: "" });
    expect(w.setAboutSettings({ intro: "  A cube for four.  ", starImage: "https://i.imgur.com/star.png" })).toEqual({ intro: "A cube for four.", starImage: "https://i.imgur.com/star.png", starLink: false, cubeId: "" });
    expect(w.project.config.cube).toMatchObject({ description: "A cube for four.", starImage: "https://i.imgur.com/star.png" });
    w.setAboutSettings({ starImage: "" });
    expect(w.project.config.cube.starImage).toBeUndefined();
    expect(w.aboutSettings().intro).toBe("A cube for four.");
  });
  it("can use the cubewarden star link instead of an uploaded image, always drawn from the current archetypes", async () => {
    const w = ws();
    expect(w.starUrl()).toBe("https://cubewarden.vercel.app/star.svg?WU=Azorius+Flyers");
    expect(w.setAboutSettings({ starLink: true }).starLink).toBe(true);
    expect(w.project.config.cube.starLink).toBe(true);
    w.setArchetype({ id: "ug", colors: "UG", name: "Simic Ramp" });
    expect(await w.about({ star: true, saveRules: false })).toContain("![Archetype star](https://cubewarden.vercel.app/star.svg?WU=Azorius+Flyers&UG=Simic+Ramp)");
    w.setAboutSettings({ starLink: false });
    expect(w.project.config.cube.starLink).toBeUndefined();
    expect(await w.about({ star: true, saveRules: false })).not.toContain("star.svg");
    expect(() => w.starUrl({ format: "png" as never })).toThrow(/svg/);
  });
  it("keeps the CubeCobra cube id (an id or a cube link) and links each mechanic to its CSV tag on CubeCobra", async () => {
    const w = ws();
    expect(w.aboutSettings().cubeId).toBe("");
    expect(w.setAboutSettings({ cubeId: "https://cubecobra.com/cube/list/22d9659d-10b1?view=table" }).cubeId).toBe("22d9659d-10b1");
    expect(w.project.config.cube.cubeCobraId).toBe("22d9659d-10b1");
    const line = (await w.about({ numbers: true, saveRules: false })).split("\n").find((l) => l.startsWith("- Flyers"))!;
    expect(line).toContain("[see on CubeCobra](https://cubecobra.com/cube/list/22d9659d-10b1?f=tag%3A%22WU%20Flyers%22)");
    expect(w.csv().split("\n").find((l) => l.startsWith('"W2"'))).toContain('"WU Flyers"');
    expect(() => w.setAboutSettings({ cubeId: "not a cube" })).toThrow(/CubeCobra/);
    w.setAboutSettings({ cubeId: "" });
    expect(w.project.config.cube.cubeCobraId).toBeUndefined();
    w.project.cubeId = "imported"; // a project imported on the command line
    expect(w.aboutSettings().cubeId).toBe("imported");
  });
  it("takes only an http(s) address for the star image, the only kind CubeCobra shows", () => {
    for (const bad of ["data:image/png;base64,AAAA", "star.png", "javascript:alert(1)"]) expect(() => ws().setAboutSettings({ starImage: bad })).toThrow(/http/);
  });
  it("writes the About with the intro first, the star, the archetypes' gold cards and the cubewarden link", async () => {
    const w = ws();
    w.setAboutSettings({ intro: "A cube for four.", starImage: "https://i.imgur.com/star.png" });
    const md = await w.about({ star: true, gold: true, saveRules: false });
    expect(md).toContain("# Test cube\n\nA cube for four.\n\n![Archetype star](https://i.imgur.com/star.png)\n\n## Archetypes\n\n### Azorius Flyers {W}{U}\n\n- Flyers\n\n**Gold cards**\n\n<<[[!WU1]]>>\n");
    expect(md.trimEnd().split("\n").at(-1)).toBe("Made with [cubewarden](https://cubewarden.vercel.app)");
    expect(await w.about({ footer: false, saveRules: false })).not.toContain("Made with");
    expect((await w.about()).trimEnd().split("\n").at(-1)).toMatch(/^\[cubewarden-v1\]: cw:/);
  });
});

describe("the CSV for CubeCobra's Replace with CSV", () => {
  const withMaybe = () => {
    const p = project();
    p.maybeboard = ["W4"];
    return createWorkspace(p, cardsById);
  };
  const HEADER = "name,CMC,Type,Color,Set,Collector Number,Rarity,Color Category,status,Finish,maybeboard,image URL,image Back URL,tags,Notes,MTGO ID";
  it("lists the cube, then the maybeboard flagged true, with mechanic tags (the Download CSV button)", () => {
    const lines = withMaybe().csv().split("\n");
    expect(lines[0]).toBe(HEADER);
    expect(lines).toHaveLength(1 + 6 + 1);
    // status empty: CubeCobra gives new cards its own default ("Not Owned"), never marks them owned.
    expect(lines[2]).toBe('"W2",3,"Creature",W,fdn,1,common,,,Non-foil,false,,,"WU Flyers",,'); // W2 flies: the archetype's mechanic
    expect(lines[7]).toBe('"Dawn Skirmisher",2,"Creature",W,fdn,1,common,,,Non-foil,true,,,"",,');
  });
  it("leaves out the tags or the maybeboard on request", () => {
    const lines = withMaybe().csv({ tags: false, maybeboard: false }).split("\n");
    expect(lines).toHaveLength(1 + 6);
    expect(lines[2]).toBe('"W2",3,"Creature",W,fdn,1,common,,,Non-foil,false,,,"",,');
  });
  it("writes the status asked for, one of CubeCobra's, on every row", () => {
    const lines = withMaybe().csv({ status: "Owned" }).split("\n");
    expect(lines.slice(1).every((l) => l.includes(",common,,Owned,Non-foil,"))).toBe(true);
    expect(() => withMaybe().csv({ status: "Mine" as never })).toThrow(/Not Owned, Ordered, Owned, Premium Owned, Proxied, Borrowed/);
  });
});

describe("About showcase: sections of cube cards, no rule behind them", () => {
  // In the cube: W1 (creature, mv 2), W2 (flying creature, mv 3), W3 (instant, mv 1), U1, WU1, L1.
  const withShowcase = () => {
    const w = ws();
    w.setShowcase({ id: "tricks", name: "Combat tricks", filter: "t:instant" });
    w.setShowcase({ id: "picks", name: "Picks", refs: ["fly", "w-cre"] });
    return w;
  };
  const sq = (line: string) => new URL(line.match(/\[Scryfall\]\(([^)]+)\)/)![1].replace(/%28/g, "(").replace(/%29/g, ")")).searchParams.get("q");

  it("takes a custom filter over the whole cube, or the cards of mechanics and rules already in the project, merged", () => {
    const w = withShowcase();
    expect(w.showcase()).toEqual([
      { id: "tricks", name: "Combat tricks", filter: "t:instant", refs: [], show: true, csvTag: false, cards: ["W3"] },
      { id: "picks", name: "Picks", filter: "", refs: ["fly", "w-cre"], show: true, csvTag: false, cards: ["W1", "W2"] }, // fly: W2; White creatures: W1, W2
    ]);
  });
  it("is never checked: check() is the same with or without it", () => {
    expect(withShowcase().check()).toEqual(ws().check());
  });
  it("adds one section per entry after the archetypes: a row of card images, cheapest first", async () => {
    const md = await withShowcase().about({ saveRules: false });
    expect(md).toContain("### Azorius Flyers {W}{U}\n\n- Flyers\n\n## Combat tricks\n\n<<[[!W3]]>>\n\n## Picks\n\n<<[[!W1]][[!W2]]>>\n\nMade with [cubewarden]");
  });
  it("with numbers, says how many cards and links Scryfall in the allowed sets (and CubeCobra when the cards carry the tag)", async () => {
    const w = withShowcase();
    w.project.cubeId = "mycube";
    w.setShowcase({ id: "tricks", csvTag: true });
    const lines = (await w.about({ numbers: true, saveRules: false })).split("\n");
    const tricks = lines[lines.indexOf("## Combat tricks") + 2];
    expect(tricks).toMatch(/^1 card · \[see on CubeCobra\]\(https:\/\/cubecobra\.com\/cube\/list\/mycube\?f=tag%3A%22Combat%20tricks%22\) · \[Scryfall\]/);
    expect(sq(tricks)).toBe('!"W3" s:trk'); // exactly its cube cards
    const picks = lines[lines.indexOf("## Picks") + 2];
    expect(picks).toMatch(/^2 cards · \[Scryfall\]/);
    expect(sq(picks)).toBe('(!"W1" s:fdn) or (!"W2" s:fdn)');
    // candidates: the filters over the allowed sets, only on request
    const cand = (await w.about({ numbers: true, candidates: true, saveRules: false })).split("\n");
    const cq = (line: string) => new URL(line.match(/\[candidates on Scryfall\]\(([^)]+)\)/)![1].replace(/%28/g, "(").replace(/%29/g, ")")).searchParams.get("q");
    expect(cq(cand[cand.indexOf("## Combat tricks") + 2])).toBe("t:instant (s:fdn or s:trk)");
    expect(cq(cand[cand.indexOf("## Picks") + 2])).toBe("((kw:flying c<=wu -c:c -t:land) or (t:creature c=w -t:land)) (s:fdn or s:trk)");
  });
  it("shows or hides each entry, and about() can choose the entries itself", async () => {
    const w = withShowcase();
    expect(w.setShowcase({ id: "tricks", show: false }).show).toBe(false);
    expect(w.project.config.showcase![0].hidden).toBe(true);
    const md = await w.about({ saveRules: false });
    expect(md).not.toContain("## Combat tricks");
    expect(md).toContain("## Picks");
    const chosen = await w.about({ showcase: ["tricks"], saveRules: false });
    expect(chosen).toContain("## Combat tricks");
    expect(chosen).not.toContain("## Picks");
    expect(await w.about({ showcase: false, saveRules: false })).not.toMatch(/## (Picks|Combat tricks)/);
    await expect(w.about({ showcase: ["nope"] })).rejects.toThrow(/Unknown showcase "nope"/);
  });
  it("leaves the About as it was without entries to show", async () => {
    const plain = await ws().about({ saveRules: false, numbers: true });
    const w = withShowcase();
    w.setShowcase({ id: "tricks", show: false });
    w.setShowcase({ id: "picks", show: false });
    expect(await w.about({ saveRules: false, numbers: true })).toBe(plain);
  });
  it("tags its cards in the CSV with the plain name only when asked", () => {
    const w = withShowcase();
    const row = (csv: string, name: string) => csv.split("\n").find((l) => l.startsWith(`"${name}"`))!;
    expect(row(w.csv(), "W3")).toContain(',"",,');
    w.setShowcase({ id: "tricks", csvTag: true });
    w.setShowcase({ id: "picks", csvTag: true });
    expect(row(w.csv(), "W3")).toContain(',"Combat tricks",,');
    expect(row(w.csv(), "W2")).toContain(',"WU Flyers;Picks",,');
    expect(row(w.csv({ tags: false }), "W3")).toContain(',"",,');
  });
  it("edits only the fields given, moves entries with position, and removes them", () => {
    const w = withShowcase();
    w.setShowcase({ id: "tricks", csvTag: true });
    expect(w.setShowcase({ id: "tricks", name: "Tricks" })).toMatchObject({ name: "Tricks", filter: "t:instant", csvTag: true });
    w.setShowcase({ id: "picks", position: 0 });
    expect(w.showcase().map((x) => x.id)).toEqual(["picks", "tricks"]);
    w.removeShowcase("tricks");
    expect(() => w.removeShowcase("tricks")).toThrow(/Unknown showcase "tricks"/);
    w.removeShowcase("picks");
    expect(w.project.config.showcase).toBeUndefined();
  });
  it("refuses entries it cannot show", () => {
    const w = ws();
    expect(() => w.setShowcase({ id: "x", name: "X" })).toThrow(/filter or refs/);
    expect(() => w.setShowcase({ id: "x", refs: ["nope"] })).toThrow(/Unknown mechanic or rule "nope"/);
    expect(() => w.setShowcase({ id: "x", filter: "member:any" })).toThrow(/whole cube/);
    expect(() => w.setShowcase({ id: "x", filter: "c=scope" })).toThrow(/whole cube/);
    expect(() => w.setShowcase({ id: "x", filter: "foo:bar" })).toThrow(/Unknown filter "foo"/);
    expect(() => w.setShowcase({ id: "Not an id", filter: "t:instant" })).toThrow(/lower-case/);
    expect(w.project.config.showcase).toBeUndefined();
  });
  it("travels with the project and the saved rules, and skips a reference that no longer exists", async () => {
    const w = withShowcase();
    const again = createWorkspace(JSON.parse(JSON.stringify(w.project)), cardsById);
    expect(again.showcase()).toEqual(w.showcase());
    const decoded = await decodeRules(await encodeRules(w.project.config));
    expect(decoded?.showcase).toEqual(w.project.config.showcase);
    w.removeMechanic("fly");
    expect(w.showcase().find((x) => x.id === "picks")!.cards).toEqual(["W1", "W2"]); // White creatures still has them
    w.setRule({ id: "w-cre", text: "count(t:creature mv>=3) >= 1" });
    expect(await w.about({ saveRules: false })).toContain("## Picks\n\n<<[[!W2]]>>");
  });
});
