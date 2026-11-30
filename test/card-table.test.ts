import { describe, expect, it } from "vitest";
import { addCardsScope, archetypeWrRanks, ATA_EARLY_FLAG, ATA_LATE_FLAG, ATA_LATE_MIN_ATA, cardTableView, evaluate, parseFilter, WR_ARCHETYPE_LOW_GAMES, WR_LOW_GAMES, wrInArchetype, wrWarnings, wrWarningText } from "../src/index.ts";
import { ALL, BY_ID, card, config, rule } from "./fixtures/cards.ts";

// The page's card table for the selected rule or mechanic. The fixture's instants are W3 and U2; W3 alone is
// tagged removal and alone is printed outside fdn (set trk).
const cube = { kind: "cube" } as const;
const cubeRule = (text: string) => evaluate(config({ rules: [rule("r", cube, text)] }), ALL, BY_ID).cube.rules[0];
const removal = () => {
  const cfg = config();
  cfg.colors[0].mechanics = [{ id: "rem", name: "Removal", filter: parseFilter("otag:removal"), constraint: { kind: "min", min: 2 } }];
  return evaluate(cfg, ALL, BY_ID).colors.W.mechanics[0];
};
const W_CARDS = ["W1", "W2", "W3", "WU1", "WU2"];

describe("the card table with a mechanic or count rule selected", () => {
  it("lists only the cards it counts, without the All | Counted control, the value column or highlighting", () => {
    const v = cardTableView(W_CARDS, removal(), { show: "all", showOthers: false });
    expect(v.ids).toEqual(["W3"]);
    expect(v).toMatchObject({ showControl: false, valueColumn: false, marked: null, othersToggle: true });
  });

  it("ignores a stale All | Counted | Not counted choice while the others are hidden", () => {
    expect(cardTableView(ALL, cubeRule("count(t:instant) >= 1"), { show: "miss", showOthers: false }).ids).toEqual(["W3", "U2"]);
  });

  it("with Show others, lists every card as before: the control, the value column and the counted cards marked", () => {
    const v = cardTableView(W_CARDS, removal(), { show: "all", showOthers: true });
    expect(v.ids).toEqual(W_CARDS);
    expect(v).toMatchObject({ showControl: true, valueColumn: true, othersToggle: true });
    expect([...v.marked!]).toEqual(["W3"]);
    expect(cardTableView(ALL, cubeRule("count(t:instant) >= 1"), { show: "match", showOthers: true }).ids).toEqual(["W3", "U2"]);
    expect(cardTableView(W_CARDS, removal(), { show: "miss", showOthers: true }).ids).toEqual(["W1", "W2", "WU1", "WU2"]);
  });
});

describe("the card table for anything else", () => {
  it("with nothing selected lists every card, with the value column and no toggle", () => {
    const v = cardTableView(W_CARDS, null, { show: "all", showOthers: false });
    expect(v).toEqual({ ids: W_CARDS, marked: null, showControl: false, valueColumn: true, othersToggle: false });
  });

  it("keeps an 'every' rule as it was: all cards, Breaking | Passing, the breaking ones marked", () => {
    const v = cardTableView(ALL, cubeRule("every(s:fdn)"), { show: "all", showOthers: false });
    expect(v.ids).toEqual(ALL);
    expect(v).toMatchObject({ showControl: true, valueColumn: true, othersToggle: false });
    expect([...v.marked!]).toEqual(["W3"]);
    expect(cardTableView(ALL, cubeRule("every(s:fdn)"), { show: "match", showOthers: false }).ids).toEqual(["W3"]);
  });

  it("keeps an average as it was: its value column holds each card's number", () => {
    const v = cardTableView(ALL, cubeRule("avg(wr, t:instant) >= 0"), { show: "all", showOthers: false });
    expect(v.ids).toEqual(ALL);
    expect(v).toMatchObject({ showControl: true, valueColumn: true, othersToggle: false });
  });
});

// WR in archetype: a card's GIH WR in the 17Lands decks of the archetype's main colours (Card.wrByDeck), in points
// above those decks' own WR, and its rank among the archetype's cards that have one.
describe("WR in archetype", () => {
  const deck = (delta: number, games: number) => ({ gihWr: Math.round(5500 + delta * 100) / 1e4, games, delta });
  const cards = [
    card("A", { colors: "W", wrByDeck: { WU: deck(4.1, 900), WB: deck(-3, 900) } }),
    card("B", { colors: "U", wrByDeck: { WU: deck(-1.5, 250) } }),
    card("C", { colors: "WU", wrByDeck: { WU: deck(9, WR_ARCHETYPE_LOW_GAMES - 1) } }), // a small sample: shown, marked low data
    card("D", { colors: "", wrByDeck: { WU: deck(4.1, 300) } }),
    card("E", { colors: "W" }), // no per-deck data (a set without public game data)
  ];

  it("ranks every card that has a value in the archetype's colours, highest first, ties by name, small samples included", () => {
    const r = archetypeWrRanks(cards, "UW");
    expect(Object.keys(r).sort()).toEqual(["A", "B", "C", "D"]);
    expect(r.C).toEqual({ colors: "WU", gihWr: 0.64, games: WR_ARCHETYPE_LOW_GAMES - 1, delta: 9, lowData: true, rank: 1, of: 4 });
    expect(r.A).toEqual({ colors: "WU", gihWr: 0.591, games: 900, delta: 4.1, lowData: false, rank: 2, of: 4 });
    expect([r.D.rank, r.B.rank]).toEqual([3, 4]);
  });

  it("is empty without archetype colours", () => {
    expect(archetypeWrRanks(cards, "")).toEqual({});
    expect(wrInArchetype(cards[0], null)).toBeNull();
  });

  it("reads one card in the colours given at any sample size, marking under WR_ARCHETYPE_LOW_GAMES games as low data; null without data", () => {
    expect(wrInArchetype(cards[0], "bw")).toEqual({ colors: "WB", gihWr: 0.52, games: 900, delta: -3, lowData: false });
    expect(wrInArchetype(cards[2], "WU")).toMatchObject({ delta: 9, games: WR_ARCHETYPE_LOW_GAMES - 1, lowData: true });
    expect(wrInArchetype(card("F", { wrByDeck: { WU: deck(1, WR_ARCHETYPE_LOW_GAMES) } }), "WU")).toMatchObject({ lowData: false });
    expect(wrInArchetype(cards[4], "WU")).toBeNull();
  });
});

// A warning on the win-rate cells: a small sample (< 200 games), or a win rate far from what the card's pick order
// predicts in its set (ataResidual, points): at least ATA_LATE_FLAG above it for a card taken after pick ATA_LATE_MIN_ATA,
// or ATA_EARLY_FLAG (negative) or more below it.
describe("win-rate warnings", () => {
  it("names low data from the card's games, or from the games given (the archetype's)", () => {
    expect(wrWarnings(card("A", { wrRaw: 0.6, games: WR_LOW_GAMES - 1 }))).toEqual(["lowData"]);
    expect(wrWarnings(card("A", { wrRaw: 0.6, games: 5000 }))).toEqual([]);
    expect(wrWarnings(card("A", { wrRaw: 0.6, games: 5000 }), 40)).toEqual(["lowData"]);
    expect(wrWarnings(card("A"))).toEqual([]); // no win rate: nothing to warn about
  });
  it("names a card picked later or earlier than its win rate suggests", () => {
    expect([ATA_LATE_FLAG, ATA_LATE_MIN_ATA, ATA_EARLY_FLAG]).toEqual([4, 3, -4]);
    const at = (ata: number, ataResidual: number, games = 5000) => wrWarnings(card("A", { wrRaw: 0.6, games, ata, ataResidual }));
    expect(at(9, 4)).toEqual(["pickLate"]);
    expect(at(9, 3.99)).toEqual([]);
    expect(at(3, 6)).toEqual([]); // a first-to-third pick cannot be picked earlier: never "picked later"
    expect(at(3.01, 6)).toEqual(["pickLate"]);
    expect(at(3.1, -4)).toEqual(["pickEarly"]);
    expect(at(1.2, -6.5)).toEqual(["pickEarly"]);
    expect(at(5, -3.99)).toEqual([]);
    expect(at(3.1, -4.2, 150)).toEqual(["lowData", "pickEarly"]);
  });
  it("explains each reason in words, with the ATA and the expected WR", () => {
    const late = wrWarningText(card("A", { wrRaw: 0.62, games: 5000, ata: 9, ataPicks: 800, ataResidual: 4 }));
    expect(late).toContain("4.0 points above");
    expect(late).toContain("picked later than its WR suggests (WR may be inflated: only drafters in its lane take it)");
    expect(late).toContain("ATA 9.00");
    expect(late).toContain("expected WR 58.0%");
    expect(wrWarningText(card("A", { wrRaw: 0.528, games: 5000, ata: 3.1, ataResidual: -4.2 }))).toContain("picked earlier than its WR suggests (taken on hype, played in decks that don't use it)");
    expect(wrWarningText(card("A", { wrRaw: 0.6, games: 120 }))).toContain("provisional: fewer than 200 games in hand (120)");
    expect(wrWarningText(card("A", { wrRaw: 0.6, games: 5000 }), 95, "WB")).toContain("provisional: fewer than 200 games in hand in these colours (95 in WB decks)");
    expect(wrWarningText(card("A", { wrRaw: 0.6, games: 5000 }))).toBe("");
  });
});

describe("where Add cards searches", () => {
  const wu = { kind: "archetype", id: "wu" } as const, white = { kind: "color", color: "W" } as const;
  it("from a scope's own page (the All cards tab, a rule or mechanic, Replace): that colour or archetype", () => {
    expect(addCardsScope(wu, { here: true })).toEqual(wu);
    expect(addCardsScope(white, { here: true })).toEqual(white);
    expect(addCardsScope(cube, { here: true })).toEqual(cube);
  });
  it("from the top bar: the whole pool", () => {
    expect(addCardsScope(wu, { here: false })).toEqual(cube);
  });
  it("in All colours or All archetypes, which have no pool of their own: the whole pool", () => {
    expect(addCardsScope({ kind: "allColors" }, { here: true })).toEqual(cube);
    expect(addCardsScope({ kind: "allArchetypes" }, { here: true })).toEqual(cube);
  });
  it("hands back a copy the search can change", () => {
    const s = addCardsScope(wu, { here: true });
    expect(s).not.toBe(wu);
  });
});
