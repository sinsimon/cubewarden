/**
 * Generic card data for the hosted site, one shard per set: `<out>/sets/<code>.json` and `<out>/index.json`.
 * No cube appears here: only cards, their oracle tags, CubeCobra statistics and 17Lands win rates of each set.
 *
 * Built unattended (a nightly GitHub Action), so it decides by itself what to rebuild, in this order:
 *   1. sets with no shard, newest first;
 *   2. sets whose 17Lands Public Dataset archive is newer than the stored win rates (or appeared since);
 *   3. sets released in the last 120 days (still drafted), once a week: card ratings and CubeCobra stats move;
 *   4. shards older than 35 days (monthly refresh of CubeCobra stats), oldest first;
 *   or every set with `all`. It stops starting sets when the time budget is spent: the rest waits for the
 * next run. Whatever happens it ends with printSets, WR Δ and index.json, so a partial result can be published.
 * A set that fails keeps its old shard; the run goes on and reports the failure.
 *
 * Pick order (Card.ata, ataPicks): the set's Public Dataset draft data archive (scripts/picks.py), rebuilt when that
 * archive appears or changes; kept as is otherwise.
 * Win rates of a set, in order: the Public Dataset archive (scripts/winrates.py, exact adjusted WR);
 * 17Lands Card Ratings while the set is recent (approximate adjusted WR, see adjustedFromPairs); else none.
 * Existing win rates are never replaced by nothing: when a refresh finds no data, the old values stay.
 * Cards from an archive with deck colours also carry wrByDeck: their GIH WR in the decks of each main colours and
 * its points above those decks' own WR (see deckWinRates); it is kept as is when the win rates are carried over.
 * Cards carry the WR Δ (wrDelta, points), centred on the set's commons and uncommons; index.json keeps each set's
 * centre (wr.centre), from which the adjusted WR comes back as centre + wrDelta / 100. The run ends by centring every
 * shard again (see finishShards), so shards in an older format are brought up to date even when not rebuilt.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Card } from "../model.ts";
import { addDetails } from "./cubecobra-details.ts";
import { ataResiduals } from "./ata.ts";
import { createHttp, type Http } from "./http.ts";
import { cardFromPrintings, fetchSets, groupByOracle, isPoolPrinting, pickPrinting, searchAll, type ScryfallSet } from "./scryfall-cards.ts";
import {
  adjustedFromPairs, adjustedOf, cardRatingsForSet, centreOf, deckBaselines, deckWinRates, deltaOf, eventOf, hasLiveRatings, MIN_GAMES, nameMatcher, printedNames,
  type Tally, type WinRate,
} from "./winrates.ts";

/**
 * The universe: released paper sets with 17Lands Premier Draft data (plus the documented exceptions of EVENTS in
 * winrates.ts: spm, drafted as OM1 Pick Two Draft), found by themselves every run. Candidates
 * are Scryfall sets of CANDIDATE_TYPES released since CANDIDATES_SINCE; a candidate is in when its Premier Draft
 * archive exists (17Lands Public Dataset) or 17Lands' Card Ratings report Premier Draft games for it (the set
 * being drafted now). A set once in stays in (its win rates do not disappear between the end of drafting and
 * the archive). No card-only shards: a set without win rates is not published.
 */
export const CANDIDATE_TYPES = ["core", "expansion", "masters", "draft_innovation"];
export const CANDIDATES_SINCE = "2019-01-01";
export const RECENT_DAYS = 120;
/** A recent set is rebuilt at most this often (card ratings and CubeCobra stats). */
export const RECENT_REFRESH_DAYS = 7;
export const STALE_DAYS = 35;
export const DEFAULT_BUDGET_MINUTES = 300;
/** Cached HTTP answers older than this are fetched again, so a cache restored from last week is never served. */
const CACHE_MAX_AGE_DAYS = 3;
/** The 17Lands game data archive; the same URL as GAME_URL in scripts/winrates.py. */
const ARCHIVE_URL = "https://data.17landscapes.com/analysis_data/game_data/game_data_public.{event}.{format}.csv.gz";
/** The 17Lands draft data archive (one row per pick); the same URL as DRAFT_URL in scripts/picks.py. */
const DRAFT_URL = "https://data.17landscapes.com/analysis_data/draft_data/draft_data_public.{event}.{format}.csv.gz";
/** A script of scripts/, seen from src/data/ (sources) or from dist/ (the bundled CLI). */
const script = (name: string) => [`../../scripts/${name}`, `../scripts/${name}`]
  .map((p) => fileURLToPath(new URL(p, import.meta.url))).find((p) => existsSync(p)) ?? `scripts/${name}`;
const WINRATES_SCRIPT = script("winrates.py");
const PICKS_SCRIPT = script("picks.py");
const SCRIPT_TIMEOUT_MS = 60 * 60 * 1000;

export type WrSource = "game-data" | "card-ratings" | null;
export interface SetEntry {
  code: string; name: string; released: string; cards: number; builtAt: string;
  /** centre: mean adjusted WR (a fraction) of the set's commons and uncommons; a card's wrDelta is its adjusted WR
   *  minus the centre, in points. */
  wr: { source: WrSource; asOf: string | null; games: number | null; centre?: number | null };
  /** Pick order (Card.ata) from the 17Lands draft data archive: its date and how many picks it holds. */
  ata?: { asOf: string | null; picks: number | null };
}
export interface DataIndex { version: 1; builtAt: string; sets: SetEntry[] }
export interface Shard { set: string; builtAt: string; cards: Card[] }
interface Archive { exists: boolean; lastModified: string | null; size: number | null }
interface UniverseSet { code: string; name: string; released: string; setType: string; cardCount: number }

export interface PublishOptions {
  outDir: string;
  cacheDir: string;
  /** Rebuild every set (and recompute archives). */
  all?: boolean;
  /** Only consider these set codes for a rebuild; the others keep their shards. */
  only?: string[];
  /** Stop starting new sets after this many minutes (default 300). */
  budgetMinutes?: number;
  refresh?: boolean;
  today?: string;
  fetchImpl?: typeof fetch;
  log?: (s: string) => void;
}

export interface PublishResult {
  built: { code: string; reason: string; cards: number; wr: SetEntry["wr"]; seconds: number }[];
  failed: { code: string; reason: string; error: string }[];
  kept: number;
  /** Sets that needed a rebuild but did not fit in the time budget: next run. */
  deferred: string[];
  universe: UniverseSet[];
  /** Shard files removed because their set left the universe. */
  removed: string[];
  /** Shards rewritten by the last step (printSets or WR Δ changed). */
  shardsUpdated: number;
}

const utcToday = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const shardPath = (out: string, code: string) => join(out, "sets", `${code}.json`);
const urlOf = (template: string, code: string) => { const e = eventOf(code); return template.replace("{event}", e.event).replace("{format}", e.format); };
const archiveUrl = (code: string) => urlOf(ARCHIVE_URL, code);
const draftUrl = (code: string) => urlOf(DRAFT_URL, code);
const NO_ARCHIVE: Archive = { exists: false, lastModified: null, size: null };

async function writeAtomic(path: string, text: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path + ".tmp", text);
  await rename(path + ".tmp", path);
}

async function readJson<T>(path: string): Promise<T | null> {
  try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return null; }
}

async function readShard(out: string, code: string): Promise<Shard | null> {
  const s = await readJson<Shard>(shardPath(out, code));
  return s && s.set === code && Array.isArray(s.cards) ? s : null;
}

/** Released (Scryfall released_at on or before today): a set in spoiler season has a partial card list and stays out. */
export const isReleased = (s: ScryfallSet, today: string) => !!s.released_at && s.released_at <= today;

/** Candidate sets: released paper sets of CANDIDATE_TYPES since CANDIDATES_SINCE, newest first. */
export async function candidates(http: Http, today: string): Promise<UniverseSet[]> {
  return (await fetchSets(http))
    .filter((s: ScryfallSet) => CANDIDATE_TYPES.includes(s.set_type || "") && !s.digital && isReleased(s, today) && s.released_at! >= CANDIDATES_SINCE)
    .map((s) => ({ code: s.code, name: s.name || s.code, released: s.released_at!, setType: s.set_type!, cardCount: s.card_count ?? 0 }))
    .sort((a, b) => b.released.localeCompare(a.released) || a.code.localeCompare(b.code));
}


/** Why a set must be rebuilt and its priority (0 = first), or null when its shard is current. draft = its draft data archive. */
export function rebuildReason(set: UniverseSet, entry: SetEntry | undefined, hasShard: boolean, archive: Archive, today: string, all = false, draft: Archive = NO_ARCHIVE): { reason: string; priority: number } | null {
  if (all) return { reason: "--all", priority: 0 };
  if (!hasShard || !entry) return { reason: "no shard", priority: 0 };
  if (archive.exists && entry.wr.source !== "game-data") return { reason: "17Lands archive appeared", priority: 1 };
  if (archive.exists && archive.lastModified && entry.wr.asOf && archive.lastModified > entry.wr.asOf) return { reason: `17Lands archive updated ${archive.lastModified}`, priority: 1 };
  if (draft.exists && !entry.ata?.asOf) return { reason: "17Lands draft archive appeared", priority: 1 };
  if (draft.exists && draft.lastModified && draft.lastModified > entry.ata!.asOf!) return { reason: `17Lands draft archive updated ${draft.lastModified}`, priority: 1 };
  if (daysBetween(set.released, today) <= RECENT_DAYS && daysBetween(entry.builtAt, today) >= RECENT_REFRESH_DAYS) return { reason: "recent set", priority: 2 };
  if (daysBetween(entry.builtAt, today) > STALE_DAYS) return { reason: `shard from ${entry.builtAt}`, priority: 3 };
  return null;
}

// ---- win rates of one set ---------------------------------------------------------------------

interface SetWinRates { byId: Record<string, WinRate>; wr: SetEntry["wr"]; unmatched: string[] }
interface ScriptOutput {
  asOf: string; games: number; deckColors?: boolean;
  /** (games, wins) per deck main colours; absent in results written before it existed. */
  decks?: Record<string, Tally>;
  cards: Record<string, { games: number; gihWr: number; adjWr: number | null; byDeck?: Record<string, Tally> }>;
}

/**
 * Runs a script of scripts/ (winrates.py or picks.py) on one of the set's archives; the result is cached under
 * `<cache>/<dir>/` by event, format and archive date. A cached result that `usable` rejects (written by an older
 * script) is read again from the archive.
 */
async function runArchiveScript<T>(path: string, dir: string, code: string, archive: Archive, o: PublishOptions, usable: (t: T) => boolean): Promise<T> {
  const { event, format } = eventOf(code);
  const name = `scripts/${path.split("/").pop()}`;
  const cached = join(o.cacheDir, dir, `${event}.${format}.${archive.lastModified}.json`);
  const hit = o.refresh ? null : await readJson<T>(cached);
  if (hit && usable(hit)) return hit;
  if (!existsSync(path)) throw new Error(`${path} not found: 17Lands archives need a clone of the repository`);
  o.log?.(`    17Lands ${dir === "picks" ? "draft" : "game"} archive ${event}.${format} (${archive.size ? Math.round(archive.size / 1e6) + " MB" : "size unknown"})`);
  try {
    await promisify(execFile)("uv", ["run", "--quiet", "--with", "duckdb", "python", path, "--event", event, "--format", format, "--out", cached],
      { timeout: SCRIPT_TIMEOUT_MS, maxBuffer: 16 << 20 });
  } catch (e) {
    const stderr = String((e as { stderr?: string }).stderr || "").trim().split("\n").slice(-3).join(" | ");
    throw new Error(`${name} failed for ${event}.${format}: ${stderr || (e instanceof Error ? e.message : e)}`);
  }
  const out = await readJson<T>(cached);
  if (!out) throw new Error(`${name} wrote no result for ${event}`);
  return out;
}

/** scripts/winrates.py on the game data archive; a result from before the per-deck tallies (no decks) is redone. */
const runWinratesScript = (code: string, archive: Archive, o: PublishOptions) =>
  runArchiveScript<ScriptOutput>(WINRATES_SCRIPT, "winrates", code, archive, o, (t) => !!t.decks);

async function gameDataWinRates(http: Http, code: string, cards: Card[], archive: Archive, o: PublishOptions): Promise<SetWinRates> {
  const r = await runWinratesScript(code, archive, o);
  const { printedNamesFrom } = eventOf(code);
  const match = nameMatcher(cards, code, printedNamesFrom ? await printedNames(http, printedNamesFrom) : new Map());
  // Archives without deck colours (KHM, STX): the adjusted WR is approximated from 17Lands Color Ratings.
  const approx = r.deckColors === false ? await colorPairAdjuster(http, code) : null;
  const colors = new Map(cards.map((c) => [c.id, c.colors]));
  const byId: Record<string, WinRate> = {};
  const unmatched: string[] = [];
  for (const [name, w] of Object.entries(r.cards)) {
    const id = match(name);
    if (!id) { unmatched.push(name); continue; }
    const adjWr = w.adjWr ?? approx?.(w.gihWr, colors.get(id) ?? "") ?? null;
    const byDeck = w.byDeck && r.decks ? deckWinRates(w.byDeck, r.decks) : undefined;
    if (!byId[id] || byId[id].games < w.games) byId[id] = { gihWr: round4(w.gihWr), adjWr: adjWr == null ? null : round4(adjWr), games: w.games, ...(byDeck ? { byDeck } : {}) };
  }
  return { byId, wr: { source: "game-data", asOf: r.asOf, games: r.games }, unmatched };
}

/** adjustedFromPairs with the event's Color Ratings (whole history) as baselines. */
async function colorPairAdjuster(http: Http, code: string): Promise<(gihWr: number, colors: string) => number | null> {
  const { event, format } = eventOf(code);
  const base = `https://www.17lands.com/color_ratings/data?expansion=${event}&event_type=${format}&start_date=2020-01-01`;
  const rows = await http.json<Parameters<typeof deckBaselines>[0]>(`${base}&end_date=${utcToday()}&combine_splash=true`, { cacheKey: `${base}&combine_splash=true` });
  const { overall, decks } = deckBaselines(rows);
  return (gihWr, colors) => (overall == null ? null : adjustedFromPairs(gihWr, colors, decks, overall));
}

async function cardRatingsWinRates(http: Http, code: string, cards: Card[]): Promise<SetWinRates> {
  const r = await cardRatingsForSet(http, code, cards);
  const byId = Object.fromEntries(Object.entries(r.found).map(([id, w]) => [id, { gihWr: round4(w.gihWr), adjWr: w.adjWr == null ? null : round4(w.adjWr), games: w.games }]));
  return { byId, wr: { source: "card-ratings", asOf: r.asOf, games: r.deckGames }, unmatched: r.unmatched };
}

/** A shard card as stored: shards written before the WR Δ carry the adjusted WR itself (wrAdj). */
type StoredCard = Card & { wrAdj?: number | null };
const storedAdjusted = (c: StoredCard, centre: number | null | undefined) => (c.wrAdj !== undefined ? c.wrAdj : adjustedOf(c.wrDelta, centre));

/** The old shard's win rates, for a set whose sources have not changed. */
function carriedWinRates(shard: Shard | null, entry: SetEntry | undefined): SetWinRates {
  const byId: Record<string, WinRate> = {};
  for (const c of (shard?.cards || []) as StoredCard[]) {
    if (c.wrRaw != null) byId[c.id] = { gihWr: c.wrRaw, adjWr: storedAdjusted(c, entry?.wr.centre), games: c.games ?? 0, ...(c.wrByDeck ? { byDeck: c.wrByDeck } : {}) };
  }
  return { byId, wr: entry?.wr ?? { source: null, asOf: null, games: null }, unmatched: [] };
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
const hasData = (w: SetWinRates) => Object.keys(w.byId).length > 0;

async function winRatesFor(http: Http, set: UniverseSet, cards: Card[], archive: Archive, old: { shard: Shard | null; entry: SetEntry | undefined }, o: PublishOptions, today: string): Promise<SetWinRates> {
  const carried = carriedWinRates(old.shard, old.entry);
  const current = old.entry?.wr.source === "game-data" && archive.lastModified != null && old.entry.wr.asOf != null && archive.lastModified <= old.entry.wr.asOf;
  if (archive.exists && (o.all || !current || !hasData(carried))) return gameDataWinRates(http, set.code, cards, archive, o);
  if (archive.exists) return carried;
  if (daysBetween(set.released, today) <= RECENT_DAYS) {
    // Card Ratings unreachable: the win rates already published stay, as when it answers with no games.
    const fresh = await cardRatingsWinRates(http, set.code, cards).catch((e) => {
      if (!hasData(carried)) throw e;
      o.log?.(`    17Lands Card Ratings not read (${e instanceof Error ? e.message : e}): win rates kept from ${carried.wr.asOf}`);
      return carried;
    });
    return hasData(fresh) || !hasData(carried) ? fresh : carried;
  }
  return carried;
}

// ---- pick order of one set ----------------------------------------------------------------------

interface SetPicks { byId: Record<string, { ata: number; picks: number }>; ata: SetEntry["ata"] | undefined }
interface PicksOutput { asOf: string; picks: number; cards: Record<string, { picks: number; ata: number }> }

/** The old shard's pick order, for a set whose draft archive has not changed. */
function carriedPicks(shard: Shard | null, entry: SetEntry | undefined): SetPicks {
  const byId: SetPicks["byId"] = {};
  for (const c of shard?.cards || []) if (c.ata != null) byId[c.id] = { ata: c.ata, picks: c.ataPicks ?? 0 };
  return { byId, ata: entry?.ata };
}

/**
 * ATA and picks per card from the set's draft data archive (scripts/picks.py), matched by name like the win rates;
 * the old shard's values while the archive has not changed, or when the set has none.
 */
async function picksFor(http: Http, code: string, cards: Card[], draft: Archive, old: { shard: Shard | null; entry: SetEntry | undefined }, o: PublishOptions): Promise<SetPicks> {
  const carried = carriedPicks(old.shard, old.entry);
  const asOf = old.entry?.ata?.asOf;
  const current = draft.lastModified != null && asOf != null && draft.lastModified <= asOf;
  if (!draft.exists || (current && !o.all && Object.keys(carried.byId).length)) return carried;
  const r = await runArchiveScript<PicksOutput>(PICKS_SCRIPT, "picks", code, draft, o, (t) => !!t.cards);
  const { printedNamesFrom } = eventOf(code);
  const match = nameMatcher(cards, code, printedNamesFrom ? await printedNames(http, printedNamesFrom) : new Map());
  const byId: SetPicks["byId"] = {};
  for (const [name, p] of Object.entries(r.cards)) {
    const id = match(name);
    if (id && (!byId[id] || byId[id].picks < p.picks)) byId[id] = { ata: p.ata, picks: p.picks };
  }
  return { byId, ata: { asOf: r.asOf, picks: r.picks } };
}

// ---- one shard --------------------------------------------------------------------------------

async function buildShard(http: Http, set: UniverseSet, archive: Archive, draft: Archive, old: { shard: Shard | null; entry: SetEntry | undefined }, o: PublishOptions, today: string) {
  const prints = (await searchAll(http, `set:${set.code}`)).filter((p) => p.set === set.code && isPoolPrinting(p));
  const groups = groupByOracle(prints);
  const base = [...groups.values()].map((p) => cardFromPrintings(p, pickPrinting(p)));
  const { cards: detailed, missing } = await addDetails(http, base, new Map([...groups].map(([id, p]) => [id, p.map((x) => x.id)])));
  const w = await winRatesFor(http, set, detailed, archive, old, o, today);
  const p = await picksFor(http, set.code, detailed, draft, old, o);
  const oldPrintSets = new Map((old.shard?.cards || []).map((c) => [c.id, c.printSets]));
  const centre = centreOf(detailed.map((c) => ({ rarity: c.rarity, adjWr: w.byId[c.id]?.adjWr ?? null })));
  const cards = detailed
    .map((c): Card => {
      const r = w.byId[c.id];
      return { ...c, printSets: oldPrintSets.get(c.id) ?? c.printSets, wrSet: r ? set.code : null, wrRaw: r?.gihWr ?? null, wrDelta: deltaOf(r?.adjWr, centre), games: r?.games ?? null,
        ...(r?.byDeck ? { wrByDeck: r.byDeck } : {}), ...(p.byId[c.id] ? { ata: p.byId[c.id].ata, ataPicks: p.byId[c.id].picks } : {}) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const shard: Shard = { set: set.code, builtAt: today, cards };
  const entry: SetEntry = { code: set.code, name: set.name, released: set.released, cards: cards.length, builtAt: today, wr: { ...w.wr, centre }, ...(p.ata ? { ata: p.ata } : {}) };
  const withWr = cards.filter((c) => c.wrRaw != null).length;
  o.log?.(`    ${cards.length} cards, ${missing.length} unknown to CubeCobra, win rates: ${w.wr.source ?? "none"}` +
    (w.wr.source ? ` as of ${w.wr.asOf}, ${withWr} cards ≥ ${MIN_GAMES} games` : "") +
    (w.unmatched.length ? `, ${w.unmatched.length} 17Lands names not in the set (${w.unmatched.slice(0, 5).join(", ")}${w.unmatched.length > 5 ? ", …" : ""})` : "") +
    (p.ata ? `; ATA of ${Object.keys(p.byId).length} cards, draft data as of ${p.ata.asOf}` : ""));
  return { shard, entry };
}

// ---- printSets and WR Δ across shards, and the index -------------------------------------------

/**
 * Brings every shard up to date without fetching anything:
 *   - printSets = every set of the universe the card is printed in, from all shards;
 *   - ataResidual from the set's line of GIH WR on ATA (src/data/ata.ts);
 *   - WR Δ centred on the set's commons and uncommons, from the stored adjusted WR (an older shard's wrAdj, or
 *     the entry's centre + wrDelta); the new centre goes into `entries`.
 * Every card of a shard has its win rates from the shard's own set (or none). Two passes over the files so memory
 * stays at one shard. Rewrites the shards that change (builtAt kept). Returns the readable shards.
 */
async function finishShards(out: string, codes: string[], entries: Map<string, SetEntry>): Promise<{ readable: string[]; changed: number }> {
  const sets = new Map<string, string[]>();
  const readable: string[] = [];
  for (const code of codes) {
    const s = await readShard(out, code);
    if (!s) continue;
    readable.push(code);
    for (const c of s.cards) (sets.get(c.id) ?? sets.set(c.id, []).get(c.id)!).push(code);
  }
  let changed = 0;
  for (const code of readable) {
    const s = (await readShard(out, code))!;
    const entry = entries.get(code);
    const cards = s.cards as StoredCard[];
    const adjusted = cards.map((c) => storedAdjusted(c, entry?.wr.centre));
    const centre = centreOf(cards.map((c, i) => ({ rarity: c.rarity, adjWr: adjusted[i] })));
    const residuals = ataResiduals(cards);
    let dirty = false;
    cards.forEach((c, i) => {
      const next = [...new Set(sets.get(c.id))].sort();
      if (next.join() !== c.printSets.join()) { c.printSets = next; dirty = true; }
      const delta = deltaOf(adjusted[i], centre);
      if (c.wrAdj !== undefined) { delete c.wrAdj; dirty = true; }
      if (c.wrDelta !== delta) { c.wrDelta = delta; dirty = true; }
      const residual = residuals.get(c.id);
      if (c.ataResidual !== residual) { if (residual == null) delete c.ataResidual; else c.ataResidual = residual; dirty = true; }
    });
    if (entry && entry.wr.centre !== centre) entries.set(code, { ...entry, wr: { ...entry.wr, centre } });
    if (dirty) { changed++; await writeAtomic(shardPath(out, code), JSON.stringify(s) + "\n"); }
  }
  return { readable, changed };
}

/**
 * The last step of a publish on its own, offline: printSets and WR Δ of every shard listed in `<out>/index.json`,
 * and each set's centre in the index (its builtAt dates are kept).
 */
export async function recentre(outDir: string): Promise<{ sets: number; changed: number }> {
  const index = await readJson<DataIndex>(join(outDir, "index.json"));
  if (!index?.sets) throw new Error(`No index.json in ${outDir}`);
  const entries = new Map(index.sets.map((e) => [e.code, e]));
  const { readable, changed } = await finishShards(outDir, index.sets.map((e) => e.code), entries);
  const sets = index.sets.filter((e) => readable.includes(e.code)).map((e) => entries.get(e.code)!);
  await writeAtomic(join(outDir, "index.json"), JSON.stringify({ ...index, sets }) + "\n");
  return { sets: readable.length, changed };
}

interface Planned { set: UniverseSet; reason: string; priority: number; archive: Archive; draft: Archive }

/**
 * Which candidates are in the universe, and which of those need a rebuild, in priority order. A candidate that
 * cannot be checked is a failure; it stays in the universe when it was in before.
 */
async function plan(http: Http, sets: UniverseSet[], entries: Map<string, SetEntry>, o: PublishOptions, today: string, result: PublishResult) {
  const members: UniverseSet[] = [];
  const todo: Planned[] = [];
  for (const set of sets) {
    const entry = entries.get(set.code);
    try {
      const archive = await http.head(archiveUrl(set.code));
      // A set once in stays in: Card Ratings are asked only about a recent set not in yet.
      const member = archive.exists || !!entry?.wr.source || (daysBetween(set.released, today) <= RECENT_DAYS && await hasLiveRatings(http, set.code));
      if (!member) continue;
      members.push(set);
      if (o.only && !o.only.includes(set.code)) { result.kept++; continue; }
      const draft = await http.head(draftUrl(set.code));
      const r = rebuildReason(set, entry, existsSync(shardPath(o.outDir, set.code)), archive, today, o.all, draft);
      if (r) todo.push({ set, archive, draft, ...r });
      else result.kept++;
    } catch (e) {
      if (entry) members.push(set);
      result.failed.push({ code: set.code, reason: "checking 17Lands", error: e instanceof Error ? e.message : String(e) });
    }
  }
  const age = (p: Planned) => entries.get(p.set.code)?.builtAt ?? "";
  todo.sort((a, b) => a.priority - b.priority
    || (a.priority === 3 ? age(a).localeCompare(age(b)) : b.set.released.localeCompare(a.set.released))
    || a.set.code.localeCompare(b.set.code));
  return { members, todo };
}

/** Removes shard files of sets that are not in the index (left the universe), so they are not published. */
async function removeStrayShards(out: string, keep: Set<string>): Promise<string[]> {
  let files: string[] = [];
  try { files = await readdir(join(out, "sets")); } catch { return []; }
  const stray = files.filter((f) => f.endsWith(".json") && !keep.has(f.slice(0, -5)));
  for (const f of stray) await rm(join(out, "sets", f));
  return stray.map((f) => f.slice(0, -5));
}

export async function publish(o: PublishOptions): Promise<PublishResult> {
  const started = Date.now();
  const log = o.log ?? (() => {});
  const today = o.today ?? utcToday();
  const budgetMs = (o.budgetMinutes ?? DEFAULT_BUDGET_MINUTES) * 60_000;
  const http = createHttp({ cacheDir: o.cacheDir, refresh: o.refresh, maxAgeDays: CACHE_MAX_AGE_DAYS, fetchImpl: o.fetchImpl, log });
  const oldIndex = await readJson<DataIndex>(join(o.outDir, "index.json"));
  const entries = new Map((oldIndex?.sets || []).map((e) => [e.code, e]));
  const sets = await candidates(http, today);
  const result: PublishResult = { built: [], failed: [], kept: 0, deferred: [], universe: [], shardsUpdated: 0, removed: [] };
  const { members, todo } = await plan(http, sets, entries, o, today, result);
  result.universe = members;
  log(`Universe: ${members.length} released sets with 17Lands Premier Draft data (of ${sets.length} candidates since ${CANDIDATES_SINCE}): ` +
    members.map((s) => s.code).join(" "));
  log(`${todo.length} set(s) to rebuild, ${result.kept} current`);
  for (const [i, { set, reason, archive, draft }] of todo.entries()) {
    if (Date.now() - started > budgetMs) {
      result.deferred = todo.slice(i).map((p) => p.set.code);
      log(`Time budget spent: ${result.deferred.length} set(s) left for the next run`);
      break;
    }
    const old = { shard: await readShard(o.outDir, set.code), entry: entries.get(set.code) };
    log(`${set.code} (${set.name}, ${set.released}, ${set.setType}): ${reason}`);
    try {
      const t0 = Date.now();
      const { shard, entry } = await buildShard(http, set, archive, draft, old, o, today);
      await writeAtomic(shardPath(o.outDir, set.code), JSON.stringify(shard) + "\n");
      entries.set(set.code, entry);
      result.built.push({ code: set.code, reason, cards: entry.cards, wr: entry.wr, seconds: Math.round((Date.now() - t0) / 1000) });
    } catch (e) {
      const error = e instanceof Error ? e.message.split("\n")[0] : String(e);
      log(`  FAILED ${set.code}: ${error}${old.shard ? " (old shard kept)" : ""}`);
      result.failed.push({ code: set.code, reason, error });
    }
  }

  const listed = members.map((s) => s.code).filter((c) => entries.has(c));
  const { readable, changed } = await finishShards(o.outDir, listed, entries);
  result.shardsUpdated = changed;
  result.removed = await removeStrayShards(o.outDir, new Set(readable));
  if (result.removed.length) log(`Removed shards of sets outside the universe: ${result.removed.join(", ")}`);
  const index: DataIndex = { version: 1, builtAt: today, sets: readable.map((c) => entries.get(c)!).sort((a, b) => b.released.localeCompare(a.released) || a.code.localeCompare(b.code)) };
  await writeAtomic(join(o.outDir, "index.json"), JSON.stringify(index) + "\n");
  return result;
}

export function publishSummary(r: PublishResult): string {
  const lines = [`${r.universe.length} sets in the universe. ${r.built.length} set(s) rebuilt, ${r.kept} current, ${r.deferred.length} left for the next run, ${r.failed.length} failed; ` +
    `printSets or WR Δ updated in ${r.shardsUpdated} shard(s)`];
  for (const b of r.built) lines.push(`  ${b.code}: ${b.cards} cards, ${b.wr.source ?? "no win rates"}${b.wr.asOf ? " " + b.wr.asOf : ""} (${b.reason}, ${b.seconds}s)`);
  for (const f of r.failed) lines.push(`  FAILED ${f.code} (${f.reason}): ${f.error}`);
  return lines.join("\n");
}
