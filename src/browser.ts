/**
 * Browser entry, bundled to web/dist/cubewarden.js. It exposes:
 *   window.CubeEngine  the engine under the names the page uses;
 *   window.cubewardenAttach(state, cardsById, hooks)  the page calls it once its state is ready: it creates
 *     window.cubewarden (the workspace API for agents driving the browser) and registers the same operations
 *     as WebMCP tools when the browser supports WebMCP.
 */
import type { Card, Config, Filter, Scope } from "./model.ts";
import { aboutMarkdown, cardImageRow, FOOTER, goldCards, goldLines, REPO_URL, SITE_URL, showcaseLines, starImageLine } from "./about.ts";
import { removeShowcaseEntry, setShowcaseEntry, showcaseCards, showcaseLine, type ShowcaseInput } from "./showcase.ts";
import { colorSet } from "./colors.ts";
import { bucketLabel, formatConstraint, gap, inConstraint, statusOf } from "./constraint.ts";
import { cubeCobraListUrl, parseCubeCobraId, decodeRules, encodeRules, fetchCubeCobra, readCubeCobra } from "./cubecobra.ts";
import { describeFilter } from "./describe.ts";
import { archetypePool, averageOf, evaluate, evaluateMaybeboard, leftOutReasons, leftOutText, PROVISIONAL_SHARE, scopeCards } from "./evaluate.ts";
import { CARD_STATUSES, changelist, diff, exportCsv, mechanicTags, type CardStatus } from "./export.ts";
import { exportStarSvg, starArchetypes, starUrl } from "./star-svg.ts";
import { FIELD, FIELDS, METRICS, pct } from "./fields.ts";
import { applyXValue, configXValue, withManaValue } from "./mana-value.ts";
import { FilterError, isCreature, isLand, matches, metricOf, validateFilter, type MatchContext } from "./filter.ts";
import {
  allowedPrinting, allowedSets, basePrinting, choosePrinting, learnPrinting, printingChanges, printingIssues, printingLabel, printingsOf, scryfallPrinting,
  showPrintings, withScryfallPrintings,
} from "./printing.ts";
import { scryfallCards, scryfallCardsLinks, toScryfall } from "./scryfall.ts";
import { slug } from "./slug.ts";
import { spellCosts } from "./spell-costs.ts";
import { SOURCES } from "./sources.ts";
import { linkedRule, linkedRules, mechanicOfRule, mechanicTarget, removeMechanic, saveMechanic } from "./mechanic-target.ts";
import { referenceCounts, type ReferenceState } from "./references.ts";
import { filterToText, parseFilter, parseRule, ruleToText } from "./syntax.ts";
import { SYNTAX_HELP } from "./syntax-help.ts";
import { chordBadgeT, compactName, enemyLabel, fitName } from "./star.ts";
import { addCardsScope, cardTableView } from "./card-table.ts";
import { descriptionHolder, editsScope, saveDescriptionEdit, startDescriptionEdit } from "./description-edit.ts";
import { archetypeWrRanks, archetypeWrText, WR_ARCHETYPE_LOW_GAMES } from "./archetype-wr.ts";
import { WR_WARNING_LABEL, wrWarnings, wrWarningText } from "./wr-warnings.ts";
import { createWorkspace, cubeAllows, sortCards, type AboutParts, type Project, type SearchSource, type SortKey } from "./workspace.ts";
import { loadHosted, resolveNames } from "./hosted.ts";

interface PageData { builtAt: string; cards: Card[]; cube: { name: string; source?: string; original: string[]; current: string[] }; seed: Config; sources?: Record<string, string> }
type Win = typeof globalThis & { CUBE_DATA?: PageData; CubeEngine?: unknown; cubewarden?: unknown; cubewardenAttach?: unknown };
const W = globalThis as Win;

/** Cards outside the cube matching a filter in a scope's colours. Options: ctx, respectCubeRules, sort, reverse, and
 *  within: look only at these cards (the maybeboard). */
function candidates(filter: Filter, scope: Scope | null, config: Config, cardsById: Record<string, Card>, cubeIds: string[],
  opts: { ctx?: MatchContext; respectCubeRules?: boolean; sort?: SortKey | ((c: Card) => number | null | undefined); reverse?: boolean; within?: string[] } = {}) {
  const inCube = new Set(cubeIds);
  let pool = (opts.within ? [...new Set(opts.within)].map((id) => cardsById[id]).filter(Boolean) : Object.values(cardsById)).filter((c) => !inCube.has(c.id));
  if (opts.respectCubeRules) pool = pool.filter(cubeAllows(config));
  if (scope && scope.kind !== "cube") pool = scopeCards(scope, pool, config);
  const out: Card[] = [];
  for (const c of pool) {
    try { if (matches(c, filter, opts.ctx)) out.push(c); } catch (e) { return { error: (e as Error).message, cards: [] as Card[] }; }
  }
  return { cards: sortCards(out, opts.sort ?? "cubes", { reverse: opts.reverse }) };
}

/** The cube's "every card" rules (primary, whole cube): what "Only cards your cube rules allow" applies. */
function cubeGateRules(config: Config) {
  return config.rules.filter((r) => r.scope.kind === "cube" && r.measure.kind === "every" && (r.priority || "primary") === "primary");
}

async function referenceCube(id: string, known: Record<string, Card>) {
  const cube = await fetchCubeCobra(id, known);
  return { id, name: cube.name, ids: cube.mainboard, cardsById: cube.cards };
}

function storage(key: string) {
  return {
    load() { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch { return null; } },
    save(v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } },
    clear() { try { localStorage.removeItem(key); } catch { /* storage blocked */ } },
  };
}

/** Page bootstrap: card data from window.CUBE_DATA, the user's work from localStorage (or the data's own cube). */
function boot(storageKey: string) {
  const D = W.CUBE_DATA;
  if (!D) throw new Error("No card data: data.js did not load. Run `cubewarden serve` in your project folder.");
  D.sources = { ...SOURCES, ...(D.sources || {}) };
  // Card data built before the twobrid rule still has Scryfall's mv: value it the engine's way.
  D.cards = D.cards.map(withManaValue);
  const cardsById = Object.fromEntries(D.cards.map((c) => [c.id, c]));
  const store = storage(storageKey);
  const saved = store.load();
  const state = saved && saved.version === 1 ? saved
    : { version: 1, config: structuredClone(D.seed), original: D.cube.original.slice(), current: D.cube.current.slice() };
  // Cube and maybeboard entries show their chosen printing from the first paint.
  if (Array.isArray(state.current)) showPrintings(cardsById, state);
  return { data: D, cardsById, state, store, save: () => store.save(state), reset: () => { store.clear(); location.reload(); } };
}

W.CubeEngine = {
  FIELDS, FIELD, METRICS, FilterError, pct, slug, isLand, isCreature, metricOf, colorSet,
  matches, validateFilter, describeFilter, inConstraint, gap, formatConstraint, bucketLabel, statusOf,
  scopeCards, archetypePool, evaluate, evaluateMaybeboard, candidates, cubeGateRules, sortCards,
  diff, exportChangelist: changelist, exportCsv, storage, boot,
  encodeConfig: encodeRules, decodeConfig: decodeRules, readCubeCobra, referenceCube, mechanicTags, cubeCobraListUrl,
  parseFilterText: parseFilter, filterToText, parseRuleText: parseRule, ruleToText, toScryfall, aboutMarkdown,
  REPO_URL, SYNTAX_HELP, SOURCES, resolveNames, spellCosts,
  linkedRule, linkedRules, mechanicOfRule, mechanicTarget, saveMechanic, removeMechanic, referenceCounts,
  CARD_STATUSES, exportStarSvg, starArchetypes, starUrl, chordBadgeT, enemyLabel, compactName, fitName, goldCards, goldLines, cardImageRow, starImageLine, FOOTER, SITE_URL, addCardsScope, cardTableView, applyXValue, configXValue, archetypeWrRanks, archetypeWrText, WR_ARCHETYPE_LOW_GAMES, wrWarnings, wrWarningText, WR_WARNING_LABEL, leftOutText, leftOutReasons, averageOf, PROVISIONAL_SHARE,
  allowedSets, allowedPrinting, basePrinting, choosePrinting, printingChanges, printingIssues, printingLabel, printingsOf, showPrintings,
  learnPrinting, scryfallPrinting,
  descriptionHolder, startDescriptionEdit, editsScope, saveDescriptionEdit,
  showcaseLines, showcaseCards, showcaseLine, setShowcaseEntry, removeShowcaseEntry, scryfallCards, scryfallCardsLinks, parseCubeCobraId,
};

/** Hosted page: assemble the card data before the page's own scripts run. */
(W as Win & { cubewardenHosted?: unknown }).cubewardenHosted = { load: loadHosted };

interface Hooks {
  /** Scale counts like the page does (the "scaled / actual" toggle). */
  scale: () => boolean;
  /** Called before an agent changes the project, with a short label: the page records an undo step and returns
   *  a function that drops it again if the change fails. */
  before?: (label: string) => (() => void) | void;
  /** Called after an agent changed the project: save, recompute, redraw. */
  changed: () => void;
  /** The project's reference cubes as the page has loaded them: search() results then carry refs. */
  refs?: () => ReferenceState[];
  /** The parts of the About the page's checkboxes have on: about() starts from them. */
  aboutParts?: () => AboutParts;
  /** Whether the page's CSV carries mechanic tags (its checkbox): csv() starts from it. */
  csvTags?: () => boolean;
  /** The status the page's CSV writes (its select, "" = CubeCobra's default): csv() starts from it. */
  csvStatus?: () => CardStatus | "";
}

/** Creates window.cubewarden on the page's live state and registers WebMCP tools. */
W.cubewardenAttach = (state: Project, cardsById: Record<string, Card>, hooks: Hooks) => {
  const opts = { get scale() { return hooks.scale(); } };
  const ws = createWorkspace(state, cardsById, opts);
  ws.onChange(() => hooks.changed());
  const api = {
    ...pick(ws, hooks.before ?? (() => {}), hooks.refs, hooks.aboutParts, hooks.csvTags, hooks.csvStatus),
    syntax: () => SYNTAX_HELP,
    help: () => AGENT_HELP,
  };
  W.cubewarden = api;
  registerWebMcp(api);
  console.info("cubewarden: agents can use window.cubewarden (try cubewarden.help()). " + REPO_URL);
  return api;
};

const names = (ch: { add?: string[]; remove?: string[] }) =>
  [ch.add?.length ? "add " + ch.add.join(", ") : "", ch.remove?.length ? "remove " + ch.remove.join(", ") : ""].filter(Boolean).join("; ");

function pick(ws: ReturnType<typeof createWorkspace>, before: (label: string) => (() => void) | void, refs?: () => ReferenceState[], aboutParts?: () => AboutParts, csvTags?: () => boolean, csvStatus?: () => CardStatus | "") {
  /** Records an undo step, runs the change, and drops the step if the change throws. */
  const undoable = <T>(label: string, f: () => T): T => {
    const drop = before(label);
    try { return f(); } catch (e) { if (drop) drop(); throw e; }
  };
  /** A change that may name a printing the card data lacks: looked up on Scryfall first (then it returns a Promise).
   *  Each attempt is its own undo step, dropped when it fails, so a lookup never leaves one behind. */
  const changing = <T>(label: string, f: () => T): T | Promise<T> => withScryfallPrintings(() => undoable(label, f));
  return {
    check: () => ws.check(),
    explain: (id: string) => ws.explain(id),
    search: (filter: string, o?: Parameters<typeof ws.search>[1]) => {
      const res = ws.search(filter, { respectCubeRules: true, ...o });
      // refs: how many reference cubes play the card; left out while they load or when there are none.
      const rc = refs ? referenceCounts(refs()) : null;
      return rc ? { ...res, refsOf: rc.of, cards: res.cards.map((c) => ({ ...c, refs: rc.count(c) })) } : res;
    },
    tryChanges: (ch: Parameters<typeof ws.tryChanges>[0]) => withScryfallPrintings(() => ws.tryChanges(ch)),
    applyChanges: (ch: Parameters<typeof ws.applyChanges>[0]) => changing(names(ch), () => ws.applyChanges(ch)),
    changes: () => ws.changes(),
    printings: (card: string) => ws.printings(card),
    setPrinting: (card: string, set: string, number?: string) => changing(`printing of ${card}`, () => ws.setPrinting(card, set, number)),
    printingIssues: () => ws.printingIssues(),
    useAllowedPrintings: (cards?: string[]) => undoable(cards?.length ? `allowed printing of ${cards.join(", ")}` : "allowed printings", () => ws.useAllowedPrintings(cards)),
    maybeboard: (ch?: Parameters<typeof ws.maybeboard>[0]) => (ch && (ch.add?.length || ch.remove?.length) ? changing("maybeboard", () => ws.maybeboard(ch)) : ws.maybeboard()),
    rules: () => ws.rules(),
    setRule: (r: Parameters<typeof ws.setRule>[0]) => undoable(`rule ${r.id}`, () => ws.setRule(r)),
    removeRule: (id: string) => undoable(`remove rule ${id}`, () => ws.removeRule(id)),
    mechanics: () => ws.mechanics(),
    setMechanic: (m: Parameters<typeof ws.setMechanic>[0]) => undoable(`mechanic ${m.id}`, () => ws.setMechanic(m)),
    removeMechanic: (id: string) => undoable(`remove mechanic ${id}`, () => ws.removeMechanic(id)),
    archetypes: () => ws.archetypes(),
    setArchetype: (a: Parameters<typeof ws.setArchetype>[0]) => undoable(`archetype ${a.id}`, () => ws.setArchetype(a)),
    removeArchetype: (id: string) => undoable(`remove archetype ${id}`, () => ws.removeArchetype(id)),
    settings: () => ws.settings(),
    setSettings: (s: Parameters<typeof ws.setSettings>[0]) => undoable("cube settings", () => ws.setSettings(s)),
    csv: (o: { tags?: boolean; maybeboard?: boolean; status?: CardStatus | "" } = {}) => ws.csv({ tags: csvTags ? csvTags() : true, status: csvStatus ? csvStatus() : "", ...o }),
    starUrl: (o?: { format?: "svg"; theme?: "light" | "dark" }) => ws.starUrl(o),
    showcase: () => ws.showcase(),
    setShowcase: (x: ShowcaseInput) => undoable(`showcase ${x.id}`, () => ws.setShowcase(x)),
    removeShowcase: (id: string) => undoable(`remove showcase ${id}`, () => ws.removeShowcase(id)),
    about: (parts?: AboutParts) => ws.about({ ...(aboutParts?.() ?? {}), ...parts }),
    aboutSettings: () => ws.aboutSettings(),
    setAboutSettings: (a: Parameters<typeof ws.setAboutSettings>[0]) => undoable("About for CubeCobra", () => ws.setAboutSettings(a)),
    project: () => structuredClone(ws.project),
  };
}

const AGENT_HELP = `window.cubewarden: the cube on this page, for agents. Same operations as the cubewarden CLI.
  check()                         rules and mechanics not met (primary = failing, secondary = warnings)
  explain(id)                     a rule's value, target and cards
  search(filter, {scope, sort, reverse, limit, source})   cards outside the cube; sort: cubes (default), elo, picks, wr, wrraw, ata, mv, name;
                                  reverse: true sorts the other way (lowest first; cards with no data stay last);
                                  source: "maybeboard" looks only at the cards kept aside (all of them, whatever the
                                  "every card" rules say); member: needs a scope (a colour like "W" or an archetype id);
                                  with reference cubes loaded, each card has refs (how many of them play it, out of refsOf)
  wr = WR Δ: 17Lands adjusted WR in points above (+) or below (−) the average common/uncommon of the card's set
       (wr>=1.5, avg(wr, member:any) in 1..3.5); wrraw = raw GIH WR in percent (wrraw>=55%)
  wrByDeck on search/explain cards: GIH WR per 17Lands deck main colours ({"WB": {gihWr, games, delta}}, delta = points
       above those decks' own WR), sets with public game data only; wrArchetype: the same in the archetype's colours,
       when searching in an archetype or explaining one of its rules/mechanics (null without data; lowData: true under 200 games)
  wrWarnings on search/explain cards: "lowData" (GIH WR on < 200 games), "pickLate" (GIH WR 4+ points
       above what the card's ATA predicts in its set, taken after pick 3), "pickEarly" (4+ points below); the gap is
       ataResidual, in points
  ata = 17Lands average pick when taken (1 = first pick of a pack, lower = earlier; ataPicks = times taken), from the
       set's public draft data: ata<=3, sort "ata" (earliest first)
  wrarch = that WR in archetype in points, in archetype rules and archetype searches (avg(wrarch, member:any) in 2..3.5,
       wrarch>=2); outside an archetype no card has a value. every(wrarch …) leaves out values on < 200 games
  avg(wr / wrraw / wrarch …) leaves out every card with a wrWarning on that value (lowData, pickLate, pickEarly) like
       cards with no value: check/explain results carry excluded {lowData, pickLate, pickEarly, noData} (each card
       once), leftOut (in words), explain cards leftOut (their warnings), and provisional: true when those left out
       are 25% or more of the cards the rule is over
  tryChanges({add:[names], remove:[names]})   effect of a swap, nothing saved
  applyChanges({add, remove, toMaybeboard})   make the swap (the page saves and redraws); toMaybeboard keeps the removed cards aside;
                                  add "Name (SET)" or "Name (SET) 143" to add a card in that printing
  printings(card)                 a cube or maybeboard card's printings (the card data's, and any taken from Scryfall),
                                  the allowed sets first
  setPrinting(card, set, number?) show and export the card in that printing (e.g. setPrinting("Make Your Move", "fdn"));
                                  any real printing: one the card data lacks (setPrinting("Aurelia, the Warleader",
                                  "mar", "86")) is looked up on Scryfall, must be the same card (oracle id), and is
                                  kept with the project. Its win rate stays the card's; printingIssues() lists it when
                                  it is outside the allowed sets
  Scryfall lookups: setPrinting, applyChanges, tryChanges and maybeboard return a Promise when they look a printing up
                                  on Scryfall (otherwise their result right away): await them
  printingIssues()                cards shown in a printing outside the sets of the cube's "every card" set rule
  useAllowedPrintings([cards])    switch those cards (or the ones named) to an allowed printing: the set their win
                                  rate comes from, else the newest allowed set
  maybeboard({add, remove})       candidates kept aside (CubeCobra's maybeboard)
  changes()                       adds/removes against the imported list, with a changelist
  csv({tags, maybeboard, status}) the whole list as a CSV for CubeCobra's "Replace with CSV", the same text as the
                                  page's Download CSV: the cube, then the maybeboard (maybeboard column true; false
                                  leaves it out), tags = one per mechanic a card matches, plus the name of each showcase
                                  section marked csvTag (default: the page's checkbox),
                                  status = "" (CubeCobra's default, Not Owned) or Not Owned, Ordered, Owned, Premium
                                  Owned, Proxied, Borrowed (default: the page's select). CubeCobra applies tags and
                                  status only to the cards it adds; cards it keeps keep theirs
  rules() / setRule({id, name, scope, text, priority}) / removeRule(id)
  mechanics() / setMechanic({id, name, scope: "color:W" | "archetype:<id>", text, priority}) / removeMechanic(id)
  archetypes()                    every archetype: {id, name, colors, description, mechanics: [ids], rules: [ids of
                                  the rules scoped to it]}
  setArchetype({id, name, colors, description})   change only the fields given (like Edit archetype), or create
                                  one from a new id: colors needed, 2 to 5 of WUBRG ("WB"); without a name it
                                  stays off the star
  removeArchetype(id)             delete it like the dialog's Delete: its mechanics and the rules scoped to it go too
  settings() / setSettings({xValue})   cube-wide settings; xValue = "X counts as": what each {X} in a mana cost
                                  counts in mana value (mv, spellmv, curves, avg, sorting), a whole number, 0 = the
                                  official rule (e.g. setSettings({xValue: 2}): {X}{G}{G} is 4)
  showcase()                       the About's showcase sections, in order: {id, name, filter (text, "" = none),
                                  refs (mechanic or rule ids), show, csvTag, cards (ids of its cube cards)}
  setShowcase({id, name, filter, refs, show, csvTag, position})   create or change one (only the fields given): a
                                  section of the About with cube cards as CubeCobra card images, such as the sweepers
                                  or the combat tricks. Its cards: the cube cards filter matches (read over the whole
                                  cube, e.g. "otag:sweeper"; no member: or c=scope) and the cards of the mechanics or
                                  rules named in refs, each read in its own scope (e.g. refs: ["w-sweeper",
                                  "b-sweeper"]), merged. No target: never checked. show: false keeps it out of the
                                  About; csvTag: true also tags its cards in the CSV with its plain name; position:
                                  its place in the list (0 = first)
  removeShowcase(id)
  about({cube, star, gold, footer, colors, archetypes, mechanics, numbers, candidates, rules, saveRules, showcase})   (a Promise) the About
                                  text to paste into the cube on CubeCobra, from the page's checkboxes unless given:
                                  cube: the intro first, star: the archetype star image (left out while it has no address), gold: each
                                  archetype's gold and hybrid cards as CubeCobra card images ([[!Name|id]] in <<…>>),
                                  numbers: each mechanic's count with links to the cube on CubeCobra (filtered by the
                                  tag the CSV gives the cards; needs the cube id, see aboutSettings) and to exactly
                                  the counted cube cards on Scryfall (by exact name), candidates:
                                  with numbers, also "candidates on Scryfall", the filter searched in the sets the
                                  cube's "every card" set rule allows (default false), showcase: the showcase sections
                                  (true: those shown, false: none, or a list of ids), footer: last line "Made with cubewarden" (default true), saveRules: the hidden line
  aboutSettings() / setAboutSettings({intro, starImage, starLink, cubeId})   the About's intro (the cube's description,
                                  plain markdown), the https address of an uploaded star image ("" removes it),
                                  starLink: true to show the cubewarden star link instead (no upload), and cubeId: the
                                  cube on CubeCobra (an id or a cube link, "" clears it; by default the imported one)
                                  for the "see on CubeCobra" links
  starUrl({format: "svg", theme})  the cubewarden star link: https://cubewarden.vercel.app/star.svg?WU=Name&…, the
                                  star drawn from the archetype names in the link (nothing stored); svg only
  syntax()                        the filter and rule syntax
The page keeps its work in this browser (localStorage). To work from a terminal instead, use the CLI: ${REPO_URL}`;

/** WebMCP (W3C draft): document.modelContext.registerTool, or navigator.modelContext in older Chrome builds. */
function registerWebMcp(api: ReturnType<typeof pick> & { syntax: () => string }) {
  let mc: { registerTool?: (t: unknown) => unknown } | undefined;
  try {
    const d = (globalThis as { document?: { modelContext?: typeof mc } }).document;
    const n = (globalThis as { navigator?: { modelContext?: typeof mc } }).navigator;
    mc = d?.modelContext ?? n?.modelContext;
  } catch { mc = undefined; }
  if (!mc?.registerTool) return;
  const text = (v: unknown) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }] });
  const str = { type: "string" };
  const names = { type: "array", items: str };
  const tools = [
    { name: "cubewarden_check", description: "Rules and mechanics of the cube that are not met", inputSchema: { type: "object", properties: {} }, run: () => api.check() },
    { name: "cubewarden_explain", description: "A rule's value, target and the cards behind it", inputSchema: { type: "object", properties: { id: str }, required: ["id"] }, run: (a: { id: string }) => api.explain(a.id) },
    { name: "cubewarden_search", description: "Cards outside the cube matching a filter (see cubewarden_syntax). sort: cubes (default), elo, picks, wr (WR Δ in points), wrraw, ata (17Lands average pick when taken, earliest first), mv, name. member:<mechanic>|any|primary|secondary needs a scope: a colour (W) or an archetype id. reverse: true sorts the other way (lowest first, cards with no data still last). source: \"maybeboard\" searches only the cards kept aside. With an archetype as scope each card has wrArchetype: its 17Lands GIH WR in decks of the archetype's main colours, delta in points above those decks; the filter can then use wrarch (that delta, e.g. wrarch>=2)", inputSchema: { type: "object", properties: { filter: str, scope: str, sort: str, reverse: { type: "boolean" }, limit: { type: "number" }, source: { type: "string", enum: ["all", "maybeboard"] } }, required: ["filter"] },
      run: (a: { filter: string; scope?: string; sort?: SortKey; reverse?: boolean; limit?: number; source?: SearchSource }) => api.search(a.filter, a) },
    { name: "cubewarden_try_changes", description: "Effect of adding/removing cards on every rule, without saving", inputSchema: { type: "object", properties: { add: names, remove: names } }, run: (a: { add?: string[]; remove?: string[] }) => api.tryChanges(a) },
    { name: "cubewarden_apply_changes", description: "Add/remove cards in the cube shown on this page; toMaybeboard keeps the removed cards in the maybeboard. \"Name (SET) 143\" adds a card in that printing, looked up on Scryfall when the card data lacks it", inputSchema: { type: "object", properties: { add: names, remove: names, toMaybeboard: { type: "boolean" } } }, run: (a: { add?: string[]; remove?: string[]; toMaybeboard?: boolean }) => api.applyChanges(a) },
    { name: "cubewarden_maybeboard", description: "Cards kept aside (CubeCobra's maybeboard): add or remove candidates, or list them with no arguments. \"Name (SET) 143\" adds a card in that printing, looked up on Scryfall when the card data lacks it", inputSchema: { type: "object", properties: { add: names, remove: names } }, run: (a: { add?: string[]; remove?: string[] }) => api.maybeboard(a) },
    { name: "cubewarden_rules", description: "Every rule as text", inputSchema: { type: "object", properties: {} }, run: () => api.rules() },
    { name: "cubewarden_set_rule", description: "Add or change a rule written as text (see cubewarden_syntax; wr is the WR Δ in points, e.g. avg(wr, member:any) in 1..3.5; wrraw is the raw GIH WR in percent; wrarch is the WR in archetype in points, only in archetype rules, e.g. avg(wrarch, member:any) in 2..3.5; averages of wr, wrraw and wrarch leave out cards whose win rate has a warning: lowData, pickLate, pickEarly)", inputSchema: { type: "object", properties: { id: str, name: str, scope: str, text: str, priority: str }, required: ["id"] },
      run: (a: Parameters<typeof api.setRule>[0]) => api.setRule(a) },
    { name: "cubewarden_mechanics", description: "Every mechanic of the colours and archetypes as text", inputSchema: { type: "object", properties: {} }, run: () => api.mechanics() },
    { name: "cubewarden_set_mechanic", description: "Add or change a colour or archetype mechanic written as text", inputSchema: { type: "object", properties: { id: str, name: str, scope: str, text: str, priority: str }, required: ["id"] },
      run: (a: Parameters<typeof api.setMechanic>[0]) => api.setMechanic(a) },
    { name: "cubewarden_archetypes", description: "Every archetype: id, name, colours, notes, its mechanic ids and the ids of the rules scoped to it", inputSchema: { type: "object", properties: {} }, run: () => api.archetypes() },
    { name: "cubewarden_set_archetype", description: "Change an archetype's name, colours (2 to 5 of WUBRG, e.g. \"WB\") or notes, only the fields given; a new id creates an archetype (colours needed)", inputSchema: { type: "object", properties: { id: str, name: str, colors: str, description: str }, required: ["id"] },
      run: (a: Parameters<typeof api.setArchetype>[0]) => api.setArchetype(a) },
    { name: "cubewarden_remove_archetype", description: "Delete an archetype with its mechanics and the rules scoped to it (like the page's Delete)", inputSchema: { type: "object", properties: { id: str }, required: ["id"] }, run: (a: { id: string }) => api.removeArchetype(a.id) },
    { name: "cubewarden_printings", description: "The printings (set and collector number) known for a cube or maybeboard card (the card data's, and any taken from Scryfall), the cube's allowed sets first", inputSchema: { type: "object", properties: { card: str }, required: ["card"] }, run: (a: { card: string }) => api.printings(a.card) },
    { name: "cubewarden_set_printing", description: "Show and export a cube or maybeboard card in another printing: set code, optionally collector number. A printing the card data lacks is looked up on Scryfall (same card, any set) and kept with the project; the win rate stays the card's", inputSchema: { type: "object", properties: { card: str, set: str, number: str }, required: ["card", "set"] }, run: (a: { card: string; set: string; number?: string }) => api.setPrinting(a.card, a.set, a.number) },
    { name: "cubewarden_printing_issues", description: "Cube and maybeboard cards shown in a printing outside the sets the cube's \"every card\" set rule allows, with the allowed printing to use", inputSchema: { type: "object", properties: {} }, run: () => api.printingIssues() },
    { name: "cubewarden_use_allowed_printings", description: "Switch cards to a printing in the allowed sets (the set their win rate comes from, else the newest allowed set): the named cards, or every card shown outside them", inputSchema: { type: "object", properties: { cards: names } }, run: (a: { cards?: string[] }) => api.useAllowedPrintings(a.cards) },
    { name: "cubewarden_settings", description: "Cube-wide settings: xValue (\"X counts as\") = what each {X} in a mana cost counts in mana value, 0 = the official rule", inputSchema: { type: "object", properties: {} }, run: () => api.settings() },
    { name: "cubewarden_set_settings", description: "Change cube-wide settings: xValue (\"X counts as\"), a whole number from 0, is what each {X} in a mana cost counts in mana value (mv, spellmv, curves, avg, sorting)", inputSchema: { type: "object", properties: { xValue: { type: "integer", minimum: 0 } } }, run: (a: { xValue?: number }) => api.setSettings(a) },
    { name: "cubewarden_about", description: "The About text to paste into the cube on CubeCobra (markdown). Parts default to the page's checkboxes: cube (the intro), star (archetype star image, left out while it has no address), colors, archetypes, mechanics, gold (each archetype's gold and hybrid cards as card images), numbers (each mechanic's count, with links to the cube on CubeCobra filtered by the tag the CSV gives the cards and to exactly the counted cards on Scryfall), candidates (with numbers, also the filter searched on Scryfall in the sets the cube's \"every card\" set rule allows), rules, footer (\"Made with cubewarden\" link), saveRules (hidden rules line), showcase (the showcase sections: true = those shown, false = none, or a list of entry ids)", inputSchema: { type: "object", properties: { ...Object.fromEntries(["cube", "star", "colors", "archetypes", "mechanics", "gold", "numbers", "candidates", "rules", "footer", "saveRules"].map((k) => [k, { type: "boolean" }])), showcase: { anyOf: [{ type: "boolean" }, { type: "array", items: { type: "string" } }] } } },
      run: (a: AboutParts) => api.about(a) },
    { name: "cubewarden_showcase", description: "The About's showcase sections in order: id, name, filter, refs, show, csvTag and the ids of their cube cards", inputSchema: { type: "object", properties: {} }, run: () => api.showcase() },
    { name: "cubewarden_set_showcase", description: "Create or change a showcase section of the About (only the fields given): cube cards shown as CubeCobra card images, such as the sweepers or the combat tricks. Cards: the cube cards filter matches (whole cube, e.g. \"otag:sweeper\"; no member: or c=scope) plus those of the mechanics or rules named in refs (ids, each read in its own scope), merged. No target, never checked. show: false keeps it out of the About; csvTag: true also tags its cards in the CSV with its name; position: its place in the list (0 = first). A new id needs a filter or refs",
      inputSchema: { type: "object", properties: { id: str, name: str, filter: str, refs: names, show: { type: "boolean" }, csvTag: { type: "boolean" }, position: { type: "integer" } }, required: ["id"] },
      run: (a: ShowcaseInput) => api.setShowcase(a) },
    { name: "cubewarden_remove_showcase", description: "Remove a showcase section of the About", inputSchema: { type: "object", properties: { id: str }, required: ["id"] }, run: (a: { id: string }) => api.removeShowcase(a.id) },
    { name: "cubewarden_about_settings", description: "The About's intro (the cube's description, first in the About) and the https address of the archetype star image", inputSchema: { type: "object", properties: {} }, run: () => api.aboutSettings() },
    { name: "cubewarden_set_about_settings", description: "Change the About's intro (markdown, \"\" to clear), the star image address (an http(s) URL where the downloaded star PNG is hosted, \"\" to remove), or starLink (true: show the cubewarden star link instead, no upload), or cubeId (the cube on CubeCobra, an id or a cube link, \"\" to clear) for the \"see on CubeCobra\" links", inputSchema: { type: "object", properties: { intro: str, starImage: str, starLink: { type: "boolean" }, cubeId: str } },
      run: (a: { intro?: string; starImage?: string; starLink?: boolean; cubeId?: string }) => api.setAboutSettings(a) },
    { name: "cubewarden_csv", description: "The whole list as a CSV for CubeCobra's \"Replace with CSV\", the same text as the page's Download CSV: the cube, then the maybeboard (maybeboard column true; maybeboard: false leaves it out), tags: one per mechanic a card matches plus the name of each showcase section marked csvTag (default: the page's checkbox), status: the status column, \"\" for CubeCobra's default (Not Owned) or one of CubeCobra's statuses (default: the page's select). CubeCobra applies tags and status only to the cards it adds", inputSchema: { type: "object", properties: { tags: { type: "boolean" }, maybeboard: { type: "boolean" }, status: { type: "string", enum: ["", ...CARD_STATUSES] } } },
      run: (a: { tags?: boolean; maybeboard?: boolean; status?: CardStatus | "" }) => api.csv(a) },
    { name: "cubewarden_star_url", description: "The cubewarden star link of this cube: an https SVG image of the archetype star drawn from the names in its query string (nothing stored), to use as the About's star image", inputSchema: { type: "object", properties: { theme: { type: "string", enum: ["light", "dark"] } } },
      run: (a: { theme?: "light" | "dark" }) => api.starUrl(a) },
    { name: "cubewarden_changes", description: "Cards added and removed against the imported list", inputSchema: { type: "object", properties: {} }, run: () => api.changes() },
    { name: "cubewarden_syntax", description: "Filter and rule syntax", inputSchema: { type: "object", properties: {} }, run: () => api.syntax() },
  ];
  for (const t of tools) {
    try {
      mc.registerTool({ name: t.name, description: t.description, inputSchema: t.inputSchema,
        execute: async (input: never) => { try { return text(await t.run(input ?? ({} as never))); } catch (e) { return { ...text((e as Error).message), isError: true }; } } });
    } catch (e) { console.warn("cubewarden: WebMCP tool not registered", t.name, e); }
  }
}

export { readCubeCobra };
