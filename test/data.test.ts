import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli.ts";
import { publish, readWinRateFile, recentre, setCentres, withWinRate, type WinRateTable } from "../src/data/index.ts";
import { mergeCards } from "../src/hosted.ts";
import { readCubeCobra } from "../src/index.ts";
import type { Card } from "../src/index.ts";
import { card } from "./fixtures/cards.ts";

/** A data folder as the data branch had it before WR Δ: shards with the adjusted WR (wrAdj), no centre in the index. */
function legacyDataDir() {
  const out = mkdtempSync(join(tmpdir(), "cubewarden-data-"));
  mkdirSync(join(out, "sets"));
  const wr = { source: "game-data", asOf: "2026-01-01", games: 1000 };
  writeFileSync(join(out, "index.json"), JSON.stringify({ version: 1, builtAt: "2026-02-01", sets: [
    { code: "bbb", name: "Set B", released: "2026-01-10", cards: 3, builtAt: "2026-02-01", wr },
    { code: "aaa", name: "Set A", released: "2025-06-01", cards: 5, builtAt: "2026-02-01", wr },
  ] }));
  const legacy = (id: string, set: string, rarity: string, wrAdj: number | null, wrRaw: number | null = wrAdj) =>
    ({ ...card(id, { set, rarity, printSets: [set], wrRaw, wrSet: wrRaw == null ? null : set }), wrDelta: undefined, wrAdj });
  writeFileSync(join(out, "sets", "aaa.json"), JSON.stringify({ set: "aaa", builtAt: "2026-02-01", cards: [
    legacy("A1", "aaa", "common", 0.55), legacy("A2", "aaa", "uncommon", 0.57), legacy("A3", "aaa", "rare", 0.62),
    legacy("A4", "aaa", "common", null, 0.5), legacy("A5", "aaa", "common", null, null),
  ] }));
  writeFileSync(join(out, "sets", "bbb.json"), JSON.stringify({ set: "bbb", builtAt: "2026-02-01", cards: [
    legacy("B1", "bbb", "common", 0.6), legacy("B2", "bbb", "uncommon", 0.58), legacy("B3", "bbb", "mythic", 0.5),
  ] }));
  return out;
}
const read = (out: string, f: string) => JSON.parse(readFileSync(join(out, f), "utf8"));

describe("WR Δ in the published data", () => {
  it("centres each set on the mean adjusted WR of its commons and uncommons and stores the centre in index.json", async () => {
    const out = legacyDataDir();
    await recentre(out);
    const index = read(out, "index.json");
    expect(index.version).toBe(1);
    expect(Object.fromEntries(index.sets.map((s: { code: string; wr: { centre: number } }) => [s.code, s.wr.centre]))).toEqual({ aaa: 0.56, bbb: 0.59 });
    const a = read(out, "sets/aaa.json").cards;
    expect(a.map((c: { id: string; wrDelta: number | null }) => [c.id, c.wrDelta])).toEqual([["A1", -1], ["A2", 1], ["A3", 6], ["A4", null], ["A5", null]]);
    expect(a.some((c: object) => "wrAdj" in c)).toBe(false);
    expect(read(out, "sets/bbb.json").cards.map((c: { wrDelta: number }) => c.wrDelta)).toEqual([1, -1, -9]);
  });
  it("gives the same files when run again on data it already centred", async () => {
    const out = legacyDataDir();
    await recentre(out);
    const first = ["index.json", "sets/aaa.json", "sets/bbb.json"].map((f) => readFileSync(join(out, f), "utf8"));
    await recentre(out);
    expect(["index.json", "sets/aaa.json", "sets/bbb.json"].map((f) => readFileSync(join(out, f), "utf8"))).toEqual(first);
  });
  it("runs offline from the command line as `data recentre`", async () => {
    const out = legacyDataDir();
    let text = "";
    expect(await run(["data", "recentre", "--out", out], { cwd: out, write: (s) => (text += s) })).toBe(0);
    expect(text).toContain("2 set file(s), 2 rewritten");
    expect(read(out, "index.json").sets[0].wr.centre).toBe(0.59);
  });
});

describe("the hosted page's card images", () => {
  it("shows Scryfall's image of the printing the CubeCobra cube chose", async () => {
    const sample = JSON.parse(readFileSync(new URL("./fixtures/cubecobra-cube.json", import.meta.url), "utf8"));
    const d = sample.cards.mainboard[0].details;
    const cube = await readCubeCobra({ cards: { mainboard: [sample.cards.mainboard[0]] } });
    const index = { version: 1 as const, builtAt: "2026-02-01", sets: [{ code: "new", name: "New", released: "2026-01-01", cards: 1 }] };
    const shards = [{ set: "new", cards: [card("X", { id: d.oracle_id, set: "new", printSets: ["new"], scryfallId: "other",
      image: "https://cards.scryfall.io/normal/front/0/0/other.jpg" })] }];
    expect(mergeCards(shards, index, cube.cards)[0]).toMatchObject({
      scryfallId: d.scryfall_id, image: `https://cards.scryfall.io/normal/front/e/e/${d.scryfall_id}.jpg`,
    });
  });
});

describe("WR Δ of a card whose win rate comes from another set", () => {
  it("keeps the delta of the set the win rate comes from when the hosted page merges set files", () => {
    const index = { version: 1 as const, builtAt: "2026-02-01", sets: [
      { code: "new", name: "New", released: "2026-01-01", cards: 1 }, { code: "old", name: "Old", released: "2025-01-01", cards: 1 },
    ] };
    const shards = [
      { set: "new", cards: [card("X", { set: "new", printSets: ["new"] })] },
      { set: "old", cards: [card("X", { set: "old", printSets: ["old"], wrDelta: 2.5, wrRaw: 0.58, wrSet: "old" })] },
    ];
    expect(mergeCards(shards, index)[0]).toMatchObject({ wrDelta: 2.5, wrSet: "old", printSets: ["new", "old"] });
  });
  it("centres a local build on the commons and uncommons of the set the win rate comes from", () => {
    const table: WinRateTable = {
      source: "test", sets: { aaa: { released: "2025-01-01", asOf: null }, bbb: { released: "2026-01-01", asOf: null } },
      cards: {
        A1: { aaa: { gihWr: 0.55, adjWr: 0.55, games: 900, rarity: "common" } },
        A2: { aaa: { gihWr: 0.57, adjWr: 0.57, games: 900, rarity: "uncommon" } },
        A3: { aaa: { gihWr: 0.62, adjWr: 0.62, games: 900, rarity: "rare" } },
        B1: { bbb: { gihWr: 0.6, adjWr: 0.6, games: 900 } },
        B2: { bbb: { gihWr: 0.62, adjWr: 0.62, games: 900, rarity: "uncommon" } },
      },
    };
    // B1 has no rarity in the table: its rarity in bbb comes from the card when the card is shown in bbb.
    const cards = [card("A1"), card("A2"), card("A3", { set: "zzz", rarity: "common" }), card("B1", { set: "bbb", rarity: "common" }), card("B2")];
    const centres = setCentres(table, cards);
    expect(centres).toEqual({ aaa: 0.56, bbb: 0.61 });
    const built = Object.fromEntries(cards.map((c) => withWinRate(c, table, ["aaa", "bbb"], centres)).map((c) => [c.id, c]));
    expect(built.A3).toMatchObject({ wrSet: "aaa", wrRaw: 0.62, wrDelta: 6 });
    expect(built.B1).toMatchObject({ wrSet: "bbb", wrDelta: -1 });
    expect(built.B2).toMatchObject({ wrSet: "bbb", wrDelta: 1 });
  });
});

// ---- win rate per deck colours (wrByDeck) -------------------------------------------------------------------------

const GAME_ARCHIVE = "game_data_public.TST.PremierDraft.csv.gz", DRAFT_ARCHIVE = "draft_data_public.TST.PremierDraft.csv.gz";
/**
 * Scryfall, CubeCobra and the 17Lands archive host for one set "tst" (released `released`) with one card; `archives`
 * = the archive files that exist, with their Last-Modified. Any other host (www.17lands.com included) is refused.
 */
function fakeWeb(o: { released?: string; archives?: Record<string, string> } = {}): typeof fetch {
  const released = o.released ?? "2025-01-10";
  const archives = o.archives ?? { [GAME_ARCHIVE]: "Wed, 01 Oct 2025 00:00:00 GMT" };
  const print = { object: "card", id: "p1", oracle_id: "A", name: "Card A", layout: "normal", set: "tst", set_type: "expansion", collector_number: "1",
    rarity: "common", released_at: released, type_line: "Creature — Bear", mana_cost: "{1}{W}", colors: ["W"], color_identity: ["W"], cmc: 2 };
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.host === "api.scryfall.com" && url.pathname === "/sets") {
      return json({ data: [{ code: "tst", name: "Test Set", set_type: "expansion", released_at: released, digital: false, card_count: 1 }] });
    }
    if (url.host === "api.scryfall.com" && url.pathname === "/cards/search") return json({ object: "list", data: [print], has_more: false });
    if (url.host === "cubecobra.com") return json({ details: [] });
    if (url.host === "data.17landscapes.com" && init?.method === "HEAD") {
      const modified = archives[url.pathname.split("/").pop()!];
      return modified ? new Response(null, { status: 200, headers: { "last-modified": modified, "content-length": "1000" } }) : new Response(null, { status: 404 });
    }
    if (url.host === "www.17lands.com") return new Response("refused", { status: 403 });
    throw new Error(`unexpected request ${init?.method || "GET"} ${url.href}`);
  }) as typeof fetch;
}

/** scripts/winrates.py's output for TST as cached by a publish run; `old` = written before byDeck and decks existed. */
function cacheScriptOutput(cacheDir: string, old = false) {
  mkdirSync(join(cacheDir, "winrates"), { recursive: true });
  const card = { games: 600, wins: 360, gihWr: 0.6, adjWr: 0.58, adjGames: 600, deck: "WB",
    ...(old ? {} : { byDeck: { WB: { games: 400, wins: 260 }, UR: { games: 200, wins: 100 } } }) };
  writeFileSync(join(cacheDir, "winrates", "TST.PremierDraft.2025-10-01.json"), JSON.stringify({
    event: "TST", format: "PremierDraft", asOf: "2025-10-01", overall: 0.5, games: 2000, deckColors: true,
    ...(old ? {} : { decks: { WB: { games: 1000, wins: 550 }, UR: { games: 1000, wins: 450 } } }), cards: { "Card A": card },
  }));
}

/** Runs publish with uv out of reach: a test fails rather than download a real archive. */
async function publishOffline(o: { outDir: string; cacheDir: string }, web = fakeWeb()) {
  const path = process.env.PATH;
  process.env.PATH = "";
  try {
    return await publish({ ...o, today: "2026-01-01", fetchImpl: web });
  } finally {
    process.env.PATH = path;
  }
}

describe("win rate in each deck colour combination (wrByDeck)", () => {
  const dirs = () => { const root = mkdtempSync(join(tmpdir(), "cubewarden-pub-")); return { outDir: join(root, "out"), cacheDir: join(root, "cache") }; };

  it("publish gives each card its GIH WR in decks of each main colours and the points above those decks' own WR", async () => {
    const d = dirs();
    cacheScriptOutput(d.cacheDir);
    const r = await publishOffline(d);
    expect(r.failed).toEqual([]);
    const [a] = read(d.outDir, "sets/tst.json").cards;
    expect(a.wrByDeck).toEqual({ WB: { gihWr: 0.65, games: 400, delta: 10 }, UR: { gihWr: 0.5, games: 200, delta: 5 } });
  });

  it("does not reuse a cached script result written before byDeck: the archive is read again", async () => {
    const d = dirs();
    cacheScriptOutput(d.cacheDir, true);
    const r = await publishOffline(d);
    expect(r.failed.map((f) => [f.code, f.error.includes("scripts/winrates.py failed for TST.PremierDraft")])).toEqual([["tst", true]]);
  });

  it("keeps wrByDeck when a shard is rebuilt with its win rates carried over", async () => {
    const d = dirs();
    mkdirSync(join(d.outDir, "sets"), { recursive: true });
    const wrByDeck = { WB: { gihWr: 0.65, games: 400, delta: 10 } };
    writeFileSync(join(d.outDir, "index.json"), JSON.stringify({ version: 1, builtAt: "2025-11-01", sets: [
      { code: "tst", name: "Test Set", released: "2025-01-10", cards: 1, builtAt: "2025-11-01", wr: { source: "game-data", asOf: "2025-10-01", games: 2000, centre: 0.58 } },
    ] }));
    writeFileSync(join(d.outDir, "sets", "tst.json"), JSON.stringify({ set: "tst", builtAt: "2025-11-01", cards: [
      card("A", { name: "Card A", set: "tst", printSets: ["tst"], wrSet: "tst", wrRaw: 0.6, wrDelta: 0, games: 600, wrByDeck }),
    ] }));
    const r = await publishOffline(d);
    expect(r.built.map((b) => b.reason)).toEqual(["shard from 2025-11-01"]);
    expect(read(d.outDir, "sets/tst.json").cards[0].wrByDeck).toEqual(wrByDeck);
  });

  it("travels with the set the win rate comes from when the hosted page merges set files", () => {
    const index = { version: 1 as const, builtAt: "2026-02-01", sets: [
      { code: "new", name: "New", released: "2026-01-01", cards: 1 }, { code: "old", name: "Old", released: "2025-01-01", cards: 1 },
    ] };
    const oldDecks = { WB: { gihWr: 0.6, games: 300, delta: 4 } }, newDecks = { WB: { gihWr: 0.5, games: 300, delta: -2 } };
    const shards = [
      { set: "new", cards: [card("X", { set: "new", printSets: ["new"] }), card("Y", { set: "new", printSets: ["new"], wrDelta: 1, wrRaw: 0.55, wrSet: "new", wrByDeck: newDecks })] },
      { set: "old", cards: [card("X", { set: "old", printSets: ["old"], wrDelta: 2.5, wrRaw: 0.58, wrSet: "old", wrByDeck: oldDecks }),
        card("Y", { set: "old", printSets: ["old"], wrDelta: 3, wrRaw: 0.6, wrSet: "old", wrByDeck: oldDecks })] },
    ];
    const byId = (cards: { id: string }[]) => Object.fromEntries(cards.map((c) => [c.id, c]));
    expect(byId(mergeCards(shards, index))).toMatchObject({ X: { wrSet: "old", wrByDeck: oldDecks }, Y: { wrSet: "new", wrByDeck: newDecks } });
    // The cube shows Y in the old set: its win rates, wrByDeck included, come from there.
    const cube = { Y: card("Y", { set: "old", printSets: ["old"] }) };
    expect(byId(mergeCards(shards, index, cube)).Y).toMatchObject({ wrSet: "old", wrDelta: 3, wrByDeck: oldDecks });
  });

  it("a local build reads byDeck tallies and deck baselines from a win rate file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cubewarden-wrfile-"));
    const path = join(dir, "winrates.json");
    writeFileSync(path, JSON.stringify({
      sets: { aaa: { released: "2025-01-01", decks: { WB: { games: 1000, wins: 550 } } } },
      cards: { A1: { aaa: { gihWr: 0.6, adjWr: 0.58, games: 600, rarity: "common", byDeck: { WB: { games: 400, wins: 260 }, BR: { games: 50, wins: 30 } } } } },
    }));
    const table = await readWinRateFile(path);
    const built = withWinRate(card("A1", { set: "aaa" }), table, ["aaa"], setCentres(table, [card("A1", { set: "aaa" })]));
    // BR has no deck baseline in the file: left out.
    expect(built.wrByDeck).toEqual({ WB: { gihWr: 0.65, games: 400, delta: 10 } });
  });
});

// ---- pick order (ATA) ---------------------------------------------------------------------------------------------

/** scripts/picks.py's output for TST as cached by a publish run. */
function cachePicksOutput(cacheDir: string, asOf: string) {
  mkdirSync(join(cacheDir, "picks"), { recursive: true });
  writeFileSync(join(cacheDir, "picks", `TST.PremierDraft.${asOf}.json`), JSON.stringify({
    event: "TST", format: "PremierDraft", asOf, picks: 5000, cards: { "Card A": { picks: 1200, ata: 2.5 }, "Not In Set": { picks: 3, ata: 9 } },
  }));
}
const tstEntry = (over: object = {}) => ({ code: "tst", name: "Test Set", released: "2025-01-10", cards: 1, builtAt: "2025-11-01",
  wr: { source: "game-data", asOf: "2025-10-01", games: 2000, centre: 0.58 }, ...over });
function oldShard(outDir: string, entry: object, cardOver: Partial<Card> = {}) {
  mkdirSync(join(outDir, "sets"), { recursive: true });
  writeFileSync(join(outDir, "index.json"), JSON.stringify({ version: 1, builtAt: "2025-11-01", sets: [entry] }));
  writeFileSync(join(outDir, "sets", "tst.json"), JSON.stringify({ set: "tst", builtAt: "2025-11-01", cards: [
    card("A", { name: "Card A", set: "tst", printSets: ["tst"], wrSet: "tst", wrRaw: 0.6, wrDelta: 0, games: 600, ...cardOver }),
  ] }));
}

describe("pick order from the public draft data (ATA)", () => {
  const dirs = () => { const root = mkdtempSync(join(tmpdir(), "cubewarden-ata-")); return { outDir: join(root, "out"), cacheDir: join(root, "cache") }; };
  const withDraft = { [GAME_ARCHIVE]: "Wed, 01 Oct 2025 00:00:00 GMT", [DRAFT_ARCHIVE]: "Thu, 02 Oct 2025 00:00:00 GMT" };

  it("publish gives each card its ATA and number of picks, and the set its draft data date", async () => {
    const d = dirs();
    cacheScriptOutput(d.cacheDir);
    cachePicksOutput(d.cacheDir, "2025-10-02");
    const r = await publishOffline(d, fakeWeb({ archives: withDraft }));
    expect(r.failed).toEqual([]);
    expect(read(d.outDir, "sets/tst.json").cards[0]).toMatchObject({ ata: 2.5, ataPicks: 1200 });
    expect(read(d.outDir, "index.json").sets[0].ata).toEqual({ asOf: "2025-10-02", picks: 5000 });
  });

  it("rebuilds a current set when its draft archive appears, keeping its win rates", async () => {
    const d = dirs();
    oldShard(d.outDir, tstEntry({ builtAt: "2025-12-20" }), { wrByDeck: { WB: { gihWr: 0.65, games: 400, delta: 10 } } });
    cachePicksOutput(d.cacheDir, "2025-10-02");
    const r = await publishOffline(d, fakeWeb({ archives: withDraft }));
    expect(r.built.map((b) => b.reason)).toEqual(["17Lands draft archive appeared"]);
    expect(read(d.outDir, "sets/tst.json").cards[0]).toMatchObject({ ata: 2.5, ataPicks: 1200, wrRaw: 0.6, wrByDeck: { WB: { delta: 10 } } });
  });

  it("keeps the ATA when a shard is rebuilt and the draft archive has not changed", async () => {
    const d = dirs();
    oldShard(d.outDir, tstEntry({ ata: { asOf: "2025-10-02", picks: 5000 } }), { ata: 3.1, ataPicks: 800 });
    const r = await publishOffline(d, fakeWeb({ archives: withDraft }));
    expect(r.built.map((b) => b.reason)).toEqual(["shard from 2025-11-01"]);
    expect(read(d.outDir, "sets/tst.json").cards[0]).toMatchObject({ ata: 3.1, ataPicks: 800 });
  });

  it("a set read from Card Ratings gets its ATA without asking 17Lands again: its win rates are kept when Card Ratings cannot be read", async () => {
    const d = dirs();
    const recent = "2025-12-01";
    oldShard(d.outDir, tstEntry({ released: recent, builtAt: "2025-12-30", wr: { source: "card-ratings", asOf: "2025-12-30", games: 9000, centre: 0.56 } }));
    cachePicksOutput(d.cacheDir, "2025-12-31");
    // No game data archive; www.17lands.com is refused by the fake web.
    const r = await publishOffline(d, fakeWeb({ released: recent, archives: { [DRAFT_ARCHIVE]: "Wed, 31 Dec 2025 00:00:00 GMT" } }));
    expect(r.failed).toEqual([]);
    expect(read(d.outDir, "sets/tst.json").cards[0]).toMatchObject({ ata: 2.5, wrRaw: 0.6, games: 600 });
    expect(read(d.outDir, "index.json").sets[0].wr).toMatchObject({ source: "card-ratings", asOf: "2025-12-30" });
  });

  it("travels with the cube's own printing when the hosted page merges set files, else the newest set that has it", () => {
    const index = { version: 1 as const, builtAt: "2026-02-01", sets: [
      { code: "new", name: "New", released: "2026-01-01", cards: 1 }, { code: "old", name: "Old", released: "2025-01-01", cards: 1 },
    ] };
    const shards = [
      { set: "new", cards: [card("X", { set: "new", printSets: ["new"], ata: 4.2, ataPicks: 900 }), card("Y", { set: "new", printSets: ["new"] })] },
      { set: "old", cards: [card("X", { set: "old", printSets: ["old"], ata: 1.8, ataPicks: 300 }), card("Y", { set: "old", printSets: ["old"], ata: 6, ataPicks: 50 })] },
    ];
    const byId = (cards: { id: string }[]) => Object.fromEntries(cards.map((c) => [c.id, c]));
    expect(byId(mergeCards(shards, index))).toMatchObject({ X: { ata: 4.2, ataPicks: 900 }, Y: { ata: 6, ataPicks: 50 } });
    expect(byId(mergeCards(shards, index, { X: card("X", { set: "old", printSets: ["old"] }) })).X).toMatchObject({ ata: 1.8, ataPicks: 300 });
  });
});

describe("ATA residual: how far a card's win rate sits from what its pick order predicts", () => {
  // In set "aaa", GIH WR on ATA: four cards on the line WR = 0.61 − 0.01 × ATA and one above it (ATA 5, WR 0.60);
  // the fit over all five is that same line, so the outlier is +4 points and the others −1.
  function ataDir() {
    const out = mkdtempSync(join(tmpdir(), "cubewarden-resid-"));
    mkdirSync(join(out, "sets"));
    writeFileSync(join(out, "index.json"), JSON.stringify({ version: 1, builtAt: "2026-02-01", sets: [
      { code: "aaa", name: "Set A", released: "2025-06-01", cards: 7, builtAt: "2026-02-01", wr: { source: "game-data", asOf: "2026-01-01", games: 9000, centre: 0.56 } },
    ] }));
    const c = (id: string, ata: number | null, wrRaw: number | null, over: Partial<Card> = {}) =>
      card(id, { set: "aaa", printSets: ["aaa"], wrSet: wrRaw == null ? null : "aaa", wrRaw, wrDelta: wrRaw == null ? null : 0, games: wrRaw == null ? null : 2000, ata, ataPicks: ata == null ? null : 1000, ...over });
    writeFileSync(join(out, "sets", "aaa.json"), JSON.stringify({ set: "aaa", builtAt: "2026-02-01", cards: [
      c("A1", 2, 0.58), c("A2", 4, 0.56), c("A3", 5, 0.6), c("A4", 6, 0.54), c("A5", 8, 0.52),
      c("A6", 1, 0.7, { ataPicks: 499 }), // too few picks: neither in the fit nor given a residual
      c("A7", 3, null), // no win rate
    ] }));
    return out;
  }
  it("fits GIH WR on ATA per set over cards with 500+ games and 500+ picks, and stores each such card's residual in points", async () => {
    const out = ataDir();
    await recentre(out);
    const byId = Object.fromEntries(read(out, "sets/aaa.json").cards.map((c: Card) => [c.id, c.ataResidual]));
    expect(byId).toEqual({ A1: -1, A2: -1, A3: 4, A4: -1, A5: -1, A6: undefined, A7: undefined });
  });
});
