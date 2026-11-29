import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

// scripts/winrates.py: the 17Lands game_data archive → per-card tallies. Its summary is pure Python; reading an archive
// needs DuckDB, run through uv when it is installed.
const SCRIPT_DIR = fileURLToPath(new URL("../scripts/", import.meta.url));
const SCRIPT = join(SCRIPT_DIR, "winrates.py");
const hasPython = spawnSync("python3", ["--version"]).status === 0;
const hasUv = spawnSync("uv", ["--version"]).status === 0;

/** summarize(decks, by_card) of the script, with tallies written as JSON ([games, wins]; deck "" = unknown). */
function summarize(decks: Record<string, [number, number]>, byCard: Record<string, Record<string, [number, number]>>) {
  const code = `
import json, sys
sys.path.insert(0, ${JSON.stringify(SCRIPT_DIR)})
import winrates
args = json.loads(sys.stdin.read())
fix = lambda d: {(k or None): tuple(v) for k, v in d.items()}
print(json.dumps(winrates.summarize(fix(args["decks"]), {n: fix(t) for n, t in args["byCard"].items()})))`;
  return JSON.parse(execFileSync("python3", ["-I", "-c", code], { input: JSON.stringify({ decks, byCard }) }).toString());
}

describe.skipIf(!hasPython)("scripts/winrates.py summary", () => {
  const decks = { WB: [1000, 550], UR: [800, 400], WBR: [200, 90], "": [100, 50] } as Record<string, [number, number]>;
  it("keeps each card's games and wins per deck main colours, every combination, unknown decks left out", () => {
    const r = summarize(decks, {
      "Card A": { WB: [400, 240], UR: [150, 70], WBR: [3, 1], "": [10, 5] },
      "Card B": { UR: [20, 9] },
    });
    expect(r.cards["Card A"].byDeck).toEqual({ WB: { games: 400, wins: 240 }, UR: { games: 150, wins: 70 }, WBR: { games: 3, wins: 1 } });
    expect(r.cards["Card A"]).toMatchObject({ games: 563, wins: 316 });
    expect(r.cards["Card B"]).toBeUndefined(); // under MIN_GAMES: no entry at all, as before
  });
  it("writes the deck baselines (games, wins) per main colours, without the unknown decks", () => {
    const r = summarize(decks, {});
    expect(r.decks).toEqual({ WB: { games: 1000, wins: 550 }, UR: { games: 800, wins: 400 }, WBR: { games: 200, wins: 90 } });
    expect(r).toMatchObject({ games: 2100, deckColors: true });
  });
});

/** A tiny archive: n games of WB decks (won when i is even) with "Card A" drawn in each, and n of BW-spelled UR. */
function archive(dir: string): string {
  const rows = ["main_colors,won,opening_hand_Card A,drawn_Card A,opening_hand_Plains,drawn_Plains"];
  for (let i = 0; i < 600; i++) rows.push(`WB,${i % 3 ? "True" : "False"},${i % 2},${1 - (i % 2)},0,0`);
  for (let i = 0; i < 400; i++) rows.push(`RU,${i % 2 ? "True" : "False"},0,${i < 100 ? 1 : 0},0,0`);
  const path = join(dir, "game_data.csv.gz");
  writeFileSync(path, gzipSync(rows.join("\n") + "\n"));
  return path;
}

describe.skipIf(!hasUv)("scripts/winrates.py on an archive", () => {
  it("writes byDeck and decks keyed by the deck's main colours in WUBRG order", () => {
    const dir = mkdtempSync(join(tmpdir(), "cubewarden-wr-"));
    const out = join(dir, "out.json");
    execFileSync("uv", ["run", "--quiet", "--with", "duckdb", "python", SCRIPT, "--event", "TST", "--archive", archive(dir), "--out", out], { stdio: "pipe" });
    const r = JSON.parse(readFileSync(out, "utf8"));
    expect(r.decks).toEqual({ WB: { games: 600, wins: 400 }, UR: { games: 400, wins: 200 } });
    expect(r.cards["Card A"].byDeck).toEqual({ WB: { games: 600, wins: 400 }, UR: { games: 100, wins: 50 } });
    expect(r.cards.Plains).toBeUndefined();
  }, 120_000);
});

// scripts/picks.py: the 17Lands draft_data archive (one row per pick) → each card's average pick when taken (ATA).
const PICKS = join(SCRIPT_DIR, "picks.py");

describe.skipIf(!hasPython)("scripts/picks.py summary", () => {
  it("gives each card its picks and ATA = mean pick number (1-based), two decimals; basics left out", () => {
    const code = `
import json, sys
sys.path.insert(0, ${JSON.stringify(SCRIPT_DIR)})
import picks
print(json.dumps(picks.summarize({"Card A": (3, 7), "Card B": (1, 14), "Plains": (5, 60)})))`;
    const r = JSON.parse(execFileSync("python3", ["-I", "-c", code]).toString());
    expect(r).toEqual({ picks: 4, cards: { "Card A": { picks: 3, ata: 2.33 }, "Card B": { picks: 1, ata: 14 } } });
  });
});

/** A tiny draft archive: pick_number is 0-based; pick_2 is the second card of a Pick Two Draft pick (empty otherwise). */
function draftArchive(dir: string): string {
  const rows = [
    'expansion,event_type,draft_id,pack_number,pick_number,pick,pick_2,"pack_card_Lord Dregg, Insect Invader",pack_card_Card B',
    'TST,PremierDraft,d1,0,0,"Lord Dregg, Insect Invader",,1,1',
    "TST,PremierDraft,d1,0,1,Card B,,0,1",
    "TST,PremierDraft,d2,1,2,Card B,,0,1",
    'TST,PremierDraft,d3,0,4,Card B,"Lord Dregg, Insect Invader",1,1',
    "TST,PremierDraft,d3,0,5,Plains,,0,0",
  ];
  const path = join(dir, "draft_data.csv.gz");
  writeFileSync(path, gzipSync(rows.join("\n") + "\n"));
  return path;
}

describe.skipIf(!hasUv)("scripts/picks.py on an archive", () => {
  it("counts every card taken, pick and pick_2, at its 1-based pick number", () => {
    const dir = mkdtempSync(join(tmpdir(), "cubewarden-ata-"));
    const out = join(dir, "out.json");
    execFileSync("uv", ["run", "--quiet", "--with", "duckdb", "python", PICKS, "--event", "TST", "--archive", draftArchive(dir), "--out", out], { stdio: "pipe" });
    const r = JSON.parse(readFileSync(out, "utf8"));
    expect(r).toMatchObject({ event: "TST", format: "PremierDraft", picks: 5 });
    expect(r.cards).toEqual({ "Lord Dregg, Insect Invader": { picks: 2, ata: 3 }, "Card B": { picks: 3, ata: 3.33 } });
  }, 120_000);
});
