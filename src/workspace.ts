/**
 * The workspace: one cube project and the operations people and agents run on it. The CLI, the page's
 * window.cubewarden object and its WebMCP tools are thin doors onto these same functions.
 */
import type { Card, Condition, Config, Constraint, DeckWr, Filter, Measure, Mechanic, Printing, Rule, Scope } from "./model.ts";
import { wrInArchetype, type ArchetypeWr } from "./archetype-wr.ts";
import { wrWarnings, type WrWarning } from "./wr-warnings.ts";
import { colorSet, WUBRG } from "./colors.ts";
import { bucketLabel, formatConstraint, inConstraint, type Status } from "./constraint.ts";
import { evaluate, leftOutText, measureMechanic, memberOf, scopeCards, type EvaluateOptions, type Excluded, type Report, type Result, type SharedSummary } from "./evaluate.ts";
import { changelist, diff, exportCsv, mechanicTags, type CardStatus, type Diff } from "./export.ts";
import { starUrl } from "./star-svg.ts";
import { aboutMarkdown, type AboutOptions } from "./about.ts";
import { parseCubeCobraId } from "./cubecobra.ts";
import { matches, metricOf, type MatchContext } from "./filter.ts";
import { applyXValue, configXValue } from "./mana-value.ts";
import {
  allowedPrinting, allowedSets, choosePrinting, findPrinting, parsePrintingRef, printingChanges, printingIssues, printingLabel, printingsOf,
  showPrintings, type PrintingChange, type PrintingIssue,
} from "./printing.ts";
import { removeShowcaseEntry, setShowcaseEntry, showcaseLine, showcaseTags, type ShowcaseInput, type ShowcaseLine } from "./showcase.ts";
import { slug } from "./slug.ts";
import { parseFilter, parseRule, ruleToText } from "./syntax.ts";

export interface Project {
  version: 1;
  config: Config;
  /** The list as imported: changes are measured against it. */
  original: string[];
  current: string[];
  /** Cards kept aside (CubeCobra's maybeboard): cut cards and candidates. Optional. */
  maybeboard?: string[];
  /** The maybeboard as imported, to list what changed in it. */
  originalMaybeboard?: string[];
  /** CubeCobra cube id, when the cube came from CubeCobra. */
  cubeId?: string | null;
  /** The printing chosen for a cube or maybeboard entry, by card id. Without one, an entry shows the card data's
   *  printing (the CubeCobra list's). */
  printings?: Record<string, Printing>;
}

export interface Finding {
  id: string;
  kind: "rule" | "mechanic";
  scope: string;
  name: string;
  priority: "primary" | "secondary";
  status: Status;
  value: number | null;
  target: string;
  rule: string;
  /** Curve rules: each mana value bucket. */
  buckets?: { label: string; value: number; target: string; status: Status }[];
  error?: string;
  /** Averages over a win rate (wr, wrraw, wrarch) and every(wrarch): cards left out and why, the same in words, and
   *  provisional (see Result.excluded). */
  excluded?: Excluded;
  leftOut?: string;
  provisional?: boolean;
}

export interface CheckResult {
  ok: boolean;
  size: number;
  targetSize: number | null;
  /** Primary rules and mechanics that are not met (near, fail, error). */
  failing: Finding[];
  /** Secondary ones that are not met. */
  warnings: Finding[];
}

/**
 * wrDelta = WR Δ in points (see Card.wrDelta); wrByDeck = the card's GIH WR per deck main colours, when its set has
 * public game data (see Card.wrByDeck); wrArchetype = its WR in the decks of the archetype's colours, only in an
 * archetype (null without data; lowData under WR_ARCHETYPE_LOW_GAMES games in hand).
 */
export interface CardSummary {
  id: string; name: string; colors: string; type: string; mv: number; wrDelta: number | null; set: string | null;
  wrByDeck?: Record<string, DeckWr>; wrArchetype?: ArchetypeWr | null;
  /** 17Lands average pick when taken and times taken (see Card.ata), when the card's set has public draft data. */
  ata?: number; ataPicks?: number;
  /** GIH WR minus the WR its ATA predicts in its set, in points; wrWarnings: lowData (< 200 games), pickLate, pickEarly. */
  ataResidual?: number; wrWarnings: WrWarning[];
}

export interface Explanation extends Finding {
  description?: string;
  /** leftOut: the warnings that left the card out of the average (see Result.warned). */
  cards: (CardSummary & { value?: number | boolean | null; leftOut?: WrWarning[] })[];
  /** Shared rules: the result in each colour or archetype. */
  byScope?: { scope: string; value: number | null; status: Status; excluded?: Excluded; leftOut?: string; provisional?: boolean }[];
}

export interface RuleLine { id: string; name: string; scope: string; priority: "primary" | "secondary"; text: string }
export interface RuleInput { id: string; name?: string; scope?: string; priority?: "primary" | "secondary"; text?: string; description?: string }
export interface MechanicInput { id: string; name?: string; scope?: string; priority?: "primary" | "secondary"; text?: string }
/** An archetype as plain data: mechanics = its mechanic ids, rules = the ids of the rules scoped to it. */
export interface ArchetypeLine { id: string; name: string; colors: string; description: string; mechanics: string[]; rules: string[] }
export interface ArchetypeInput { id: string; name?: string | null; colors?: string | null; description?: string | null }
export interface Changes { add?: string[]; remove?: string[]; /** Put the removed cards in the maybeboard. */ toMaybeboard?: boolean }
export interface PrintingOptions {
  id: string; name: string; board: "cube" | "maybeboard";
  shown: Printing;
  /** The sets the cube's "every card" rules allow, or null when no rule limits them. */
  allowedSets: string[] | null;
  /** Every printing in the card data, the allowed sets first. allowed is null when no rule limits the sets. */
  options: (Printing & { label: string; allowed: boolean | null; shown: boolean })[];
}
/** Cube-wide settings. xValue: what each {X} in a mana cost counts in mana value (0 = the official rule). */
export interface Settings { xValue: number }
/** What the About for CubeCobra takes from the project: intro = the cube's description, first in the About;
 *  starImage = the http(s) address of the archetype star image ("" = none yet); starLink = use the cubewarden star
 *  link (starUrl) instead, drawn from the current archetypes; cubeId = the cube on CubeCobra ("" = unknown), for the
 *  "see on CubeCobra" links (config.cube.cubeCobraId, else the id the project was imported with). */
export interface AboutSettings { intro: string; starImage: string; starLink: boolean; cubeId: string }
/** Parts of the About for CubeCobra, as the page's checkboxes. */
export type AboutParts = Omit<AboutOptions, "cards" | "sets">;
export interface PrintingSwitch { id: string; name: string; from: string; to: string }
export interface Delta {
  size: { before: number; after: number };
  changed: { id: string; scope: string; name: string; before: { value: number | null; status: Status }; after: { value: number | null; status: Status } }[];
}

const COLOR_NAME: Record<string, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colourless", L: "Lands" };
const NOT_MET: Status[] = ["near", "fail", "error"];

/** archetypeColors: the colours of the archetype the card is read in, for wrArchetype. */
/** A result's left-out cards and provisional flag, when it reports them (see Result.excluded). */
const leftOut = (r: Result) => (r.excluded ? { excluded: r.excluded, leftOut: leftOutText(r), provisional: !!r.provisional } : {});

export function summarizeCard(c: Card, archetypeColors?: string): CardSummary {
  return {
    id: c.id, name: c.name, colors: c.colors, type: c.type, mv: c.mv, wrDelta: c.wrDelta ?? null, set: c.set,
    ...(c.wrByDeck ? { wrByDeck: c.wrByDeck } : {}),
    ...(c.ata != null ? { ata: c.ata, ataPicks: c.ataPicks ?? 0 } : {}),
    ...(c.ataResidual != null ? { ataResidual: c.ataResidual } : {}),
    wrWarnings: wrWarnings(c),
    ...(archetypeColors ? { wrArchetype: wrInArchetype(c, archetypeColors) } : {}),
  };
}

/** "cube" | "color:W" | "archetype:wu" | "allColors" | "allArchetypes" ↔ Scope. */
export function scopeToText(s: Scope): string {
  if (s.kind === "color") return `color:${s.color}`;
  if (s.kind === "archetype") return `archetype:${s.id}`;
  return s.kind;
}

export function createWorkspace(project: Project, cardsById: Record<string, Card>, opts: EvaluateOptions = {}) {
  const listeners = new Set<(p: Project) => void>();
  // Every view and export of cardsById shows each entry's chosen printing, and mv with the cube's X value.
  const show = () => { showPrintings(cardsById, project); applyXValue(cardsById, configXValue(project.config)); };
  show();
  const notify = () => { show(); listeners.forEach((f) => f(project)); };
  const byName = new Map(Object.values(cardsById).map((c) => [c.name.toLowerCase(), c]));

  const report = (ids = project.current): Report => evaluate(project.config, ids, cardsById, opts);

  function scopeLabel(s: Scope): string {
    if (s.kind === "cube") return "whole cube";
    if (s.kind === "allColors") return "each colour";
    if (s.kind === "allArchetypes") return "each archetype";
    if (s.kind === "color") return COLOR_NAME[s.color] || s.color;
    const a = project.config.archetypes.find((x) => x.id === s.id);
    return a?.name || a?.colors || s.id;
  }

  function parseScope(text: string): Scope {
    const t = text.trim();
    const [k, v] = t.split(":");
    const key = k.toLowerCase();
    if (key === "cube") return { kind: "cube" };
    if (key === "allcolors" || key === "allcolours") return { kind: "allColors" };
    if (key === "allarchetypes") return { kind: "allArchetypes" };
    if ((key === "color" || key === "colour") && v && "WUBRGCL".includes(v.toUpperCase()) && v.length === 1) return { kind: "color", color: v.toUpperCase() as "W" };
    if (key === "archetype" && v && project.config.archetypes.some((a) => a.id === v)) return { kind: "archetype", id: v };
    const archetypes = project.config.archetypes.map((a) => `archetype:${a.id}`).join(", ");
    throw new Error(`Unknown scope "${text}" (use cube, color:W…L, allColors, allArchetypes${archetypes ? ", " + archetypes : ""})`);
  }

  /** Every result in the report with its scope label (and an archetype's colours), in a stable order. */
  function allResults(r: Report): { scope: string; res: Result; text: string; description?: string; colors?: string }[] {
    const out: { scope: string; res: Result; text: string; description?: string; colors?: string }[] = [];
    const ruleOf = new Map(project.config.rules.map((x) => [x.id, x]));
    const push = (scope: string, res: Result, text: string, description?: string, colors?: string) => out.push({ scope, res, text, description, colors });
    for (const res of r.cube.rules) push("whole cube", res, ruleToText(ruleOf.get(res.id)!), ruleOf.get(res.id)?.description);
    for (const col of project.config.colors) {
      const cr = r.colors[col.code];
      if (!cr) continue;
      cr.mechanics.forEach((m, i) => push(COLOR_NAME[col.code], m, ruleToText(col.mechanics[i])));
      cr.rules.forEach((x) => push(COLOR_NAME[col.code], x, ruleToText(ruleOf.get(x.id)!), ruleOf.get(x.id)?.description));
    }
    for (const a of project.config.archetypes) {
      const ar = r.archetypes[a.id];
      if (!ar) continue;
      const label = a.name || a.colors;
      ar.mechanics.forEach((m, i) => push(label, m, ruleToText(a.mechanics[i]), undefined, a.colors));
      ar.rules.forEach((x) => push(label, x, ruleToText(ruleOf.get(x.id)!), ruleOf.get(x.id)?.description, a.colors));
    }
    return out;
  }

  const finding = (scope: string, res: Result, text: string): Finding => ({
    id: res.id, kind: res.kind, scope, name: res.name, priority: res.priority, status: res.status, value: res.value,
    target: targetText(res.measure, res.constraint),
    rule: text,
    ...(res.buckets ? { buckets: res.buckets.map((b) => ({ label: b.label, value: b.value, target: formatConstraint(b.constraint), status: b.status })) } : {}),
    ...(res.error ? { error: res.error } : {}),
    ...leftOut(res),
  });

  /** A card by id or name; "Name (SET)" or "Name (SET) 143" names the card too (see printingRef). */
  function resolve(ref: string): Card {
    const c = cardsById[ref] ?? byName.get(ref.trim().toLowerCase()) ?? printingRef(ref)?.card;
    if (c) return c;
    const q = ref.trim().toLowerCase();
    const near = [...byName.keys()].filter((n) => n.includes(q) || closeEnough(n, q)).slice(0, 5).map((n) => byName.get(n)!.name);
    throw new Error(`No card named "${ref}"${near.length ? ` (did you mean ${near.map((n) => `"${n}"`).join(", ")}?)` : ""}`);
  }

  /** "Name (SET) [number]": the card and the printing of it the data has (throws when it has none). */
  function printingRef(ref: string): { card: Card; printing: Printing } | null {
    if (cardsById[ref] || byName.has(ref.trim().toLowerCase())) return null;
    const r = parsePrintingRef(ref);
    const card = r && byName.get(r.name.toLowerCase());
    return r && card ? { card, printing: findPrinting(card, r.set, r.number) } : null;
  }
  /** Checks the printings named in refs, then returns a function that chooses them once the cards are entries. */
  function namedPrintings(refs: string[]): () => void {
    const named = refs.map(printingRef).filter((x) => !!x);
    return () => { for (const x of named) choosePrinting(project, cardsById, x.card.id, x.printing.set, x.printing.number); };
  }
  function entryOf(ref: string): Card {
    const c = resolve(ref);
    if (!project.current.includes(c.id) && !(project.maybeboard || []).includes(c.id)) throw new Error(`"${c.name}" is neither in the cube nor in the maybeboard`);
    return c;
  }

  function nextList(ch: Changes): string[] {
    const cur = new Set(project.current);
    const add = (ch.add || []).map(resolve);
    const remove = (ch.remove || []).map(resolve);
    for (const c of add) if (cur.has(c.id)) throw new Error(`"${c.name}" is already in the cube`);
    for (const c of remove) if (!cur.has(c.id)) throw new Error(`"${c.name}" is not in the cube`);
    const out = project.current.filter((id) => !remove.some((c) => c.id === id));
    return out.concat(add.map((c) => c.id));
  }

  const api = {
    get project() { return project; },
    cardsById,
    report: () => report(),

    check(): CheckResult {
      const r = report();
      const all = allResults(r).filter((x) => NOT_MET.includes(x.res.status));
      return {
        ok: !all.some((x) => x.res.priority !== "secondary"),
        size: r.size, targetSize: r.targetSize,
        failing: all.filter((x) => x.res.priority !== "secondary").map((x) => finding(x.scope, x.res, x.text)),
        warnings: all.filter((x) => x.res.priority === "secondary").map((x) => finding(x.scope, x.res, x.text)),
      };
    },

    explain(id: string): Explanation {
      const r = report();
      const shared = [...r.allColors.rules, ...r.allArchetypes.rules].find((x) => x.id === id);
      if (shared) return explainShared(shared);
      const hit = allResults(r).find((x) => x.res.id === id);
      if (!hit) {
        const ids = [...new Set(allResults(r).map((x) => x.res.id))];
        throw new Error(`Unknown rule "${id}". Known ids: ${ids.join(", ")}`);
      }
      return {
        ...finding(hit.scope, hit.res, hit.text), description: hit.description,
        cards: hit.res.cards.map((cid) => ({ ...summarizeCard(cardsById[cid], hit.colors), value: hit.res.perCard[cid],
          ...(hit.res.warned?.[cid] ? { leftOut: hit.res.warned[cid] } : {}) })),
      };
    },

    /** Cards outside the cube that match. source "maybeboard": only the cards kept aside, all of them (the cube's
     *  "every card" rules do not apply to cards the designer chose to keep). */
    search(filterText: string, o: { scope?: string; limit?: number; respectCubeRules?: boolean; sort?: SortKey; reverse?: boolean; source?: SearchSource } = {}) {
      const filter = parseFilter(filterText);
      const source = o.source ?? "all";
      if (!SEARCH_SOURCES.includes(source)) throw new Error(`Unknown source "${source}" (${SEARCH_SOURCES.join(", ")})`);
      const inCube = new Set(project.current);
      let pool = source === "maybeboard"
        ? [...new Set(project.maybeboard || [])].map((id) => cardsById[id]).filter((c) => c && !inCube.has(c.id))
        : Object.values(cardsById).filter((c) => !inCube.has(c.id));
      if (source === "all" && o.respectCubeRules !== false) pool = pool.filter(cubeAllows(project.config));
      let ctx: MatchContext | undefined;
      let archetypeColors: string | undefined;
      if (o.scope) {
        const s = o.scope.includes(":") || o.scope === "cube" ? parseScope(o.scope)
          : project.config.archetypes.some((a) => a.id === o.scope) ? parseScope("archetype:" + o.scope) : parseScope("color:" + o.scope);
        pool = scopeCards(s, pool, project.config);
        // member: reads the scope's mechanics as in its rules: a candidate is a member when it matches one of them.
        const archetype = s.kind === "archetype" ? project.config.archetypes.find((a) => a.id === s.id) : undefined;
        const owner = archetype ?? (s.kind === "color" ? project.config.colors.find((c) => c.code === s.color) : undefined);
        const scopeColors = archetype ? archetype.colors : s.kind === "color" && WUBRG.includes(s.color) ? s.color : "";
        archetypeColors = archetype?.colors;
        ctx = { scopeColors, archetypeColors, ...(owner ? { member: memberOf((owner.mechanics || []).map((m) => measureMechanic(m, pool, { scopeColors, archetypeColors }, 1))) } : {}) };
      }
      if (!ctx?.member && usesMember(filter)) throw new Error("member: needs a scope: search in a colour or an archetype (scope W or wu, --scope on the command line)");
      const hits = pool.filter((c) => matches(c, filter, ctx));
      sortCards(hits, o.sort ?? "cubes", { reverse: o.reverse });
      return { total: hits.length, cards: hits.slice(0, o.limit ?? 50).map((c) => summarizeCard(c, archetypeColors)) };
    },

    tryChanges(ch: Changes): Delta {
      return delta(report(), report(nextList(ch)));
    },

    applyChanges(ch: Changes): Delta {
      const before = report();
      const removed = (ch.remove || []).map((n) => resolve(n).id);
      const added = new Set((ch.add || []).map((n) => resolve(n).id));
      const choose = namedPrintings(ch.add || []);
      project.current = nextList(ch);
      const mb = (project.maybeboard || []).filter((id) => !added.has(id));
      if (ch.toMaybeboard) for (const id of removed) if (!mb.includes(id)) mb.push(id);
      if (project.maybeboard || mb.length) project.maybeboard = mb;
      choose();
      notify();
      return delta(before, report());
    },

    /** Adds and removes against the imported list, new maybeboard cards, and entries shown in another printing. */
    changes(): Diff & { maybeboard: string[]; printings: PrintingChange[]; text: string } {
      const d = diff(project.original, project.current);
      const before = new Set(project.originalMaybeboard || []);
      const maybeboard = (project.maybeboard || []).filter((id) => !before.has(id));
      const printings = printingChanges(project, cardsById);
      return { ...d, maybeboard, printings, text: changelist(d, cardsById, { maybeboard, printings }) };
    },

    /** The printings the card data has for a cube or maybeboard card, the cube's allowed sets first. */
    printings(ref: string): PrintingOptions {
      const c = entryOf(ref);
      const sets = allowedSets(project.config);
      const isAllowed = (p: Printing) => (sets ? sets.includes(p.set.toLowerCase()) : null);
      const shown: Printing = { set: c.set ?? "", number: c.number, scryfallId: c.scryfallId ?? null, image: c.image };
      const options = printingsOf(c)
        .map((p) => ({ ...p, label: printingLabel(p), allowed: isAllowed(p), shown: p.set === c.set && String(p.number) === String(c.number) }))
        .sort((a, b) => Number(b.allowed === true) - Number(a.allowed === true));
      return { id: c.id, name: c.name, board: project.current.includes(c.id) ? "cube" : "maybeboard", shown, allowedSets: sets, options };
    },

    /** Shows and exports a cube or maybeboard card in another printing the data has: by set, and collector number. */
    setPrinting(ref: string, set: string, number?: string | null): { id: string; name: string; printing: Printing; allowed: boolean | null } {
      const c = entryOf(ref);
      const p = choosePrinting(project, cardsById, c.id, set, number);
      notify();
      const sets = allowedSets(project.config);
      return { id: c.id, name: c.name, printing: p, allowed: sets ? sets.includes(p.set.toLowerCase()) : null };
    },

    /** Cube and maybeboard cards shown in a printing outside the sets the cube's "every card" rules allow. */
    printingIssues(): PrintingIssue[] {
      return printingIssues(project, cardsById);
    },

    /**
     * Switches cards to a printing in the allowed sets: the set the card's win rate comes from, else the newest
     * allowed set. Without names: every card shown outside the allowed sets. skipped: no allowed printing in the data.
     */
    useAllowedPrintings(refs?: string[]): { changed: PrintingSwitch[]; skipped: PrintingSwitch[] } {
      const sets = allowedSets(project.config);
      if (!sets) throw new Error("The cube has no \"every card\" rule limiting the sets (e.g. every(s:fdn,tmt))");
      const cards = refs ? refs.map(entryOf) : printingIssues(project, cardsById).map((x) => cardsById[x.id]);
      const changed: PrintingSwitch[] = [], skipped: PrintingSwitch[] = [];
      for (const c of cards) {
        const from = printingLabel({ set: c.set ?? "", number: c.number });
        if (c.set && sets.includes(c.set.toLowerCase())) continue;
        const fix = allowedPrinting(c, sets);
        if (!fix) { skipped.push({ id: c.id, name: c.name, from, to: "" }); continue; }
        choosePrinting(project, cardsById, c.id, fix.set, fix.number);
        changed.push({ id: c.id, name: c.name, from, to: printingLabel(fix) });
      }
      if (changed.length) notify();
      return { changed, skipped };
    },

    /** Keep candidates aside without putting them in the cube, or drop them from the maybeboard. */
    maybeboard(ch: { add?: string[]; remove?: string[] } = {}): string[] {
      const cur = new Set(project.current);
      const add = (ch.add || []).map(resolve);
      for (const c of add) if (cur.has(c.id)) throw new Error(`"${c.name}" is in the cube: remove it with toMaybeboard to move it`);
      const choose = namedPrintings(ch.add || []);
      const drop = new Set((ch.remove || []).map((n) => resolve(n).id));
      const mb = (project.maybeboard || []).filter((id) => !drop.has(id));
      for (const c of add) if (!mb.includes(c.id)) mb.push(c.id);
      project.maybeboard = mb;
      choose();
      if (add.length || drop.size) notify();
      return mb;
    },

    rules(): RuleLine[] {
      return project.config.rules.map((r) => ({ id: r.id, name: r.name, scope: scopeToText(r.scope), priority: r.priority || "primary", text: ruleToText(r) }));
    },

    setRule(input: RuleInput): RuleLine {
      const old = project.config.rules.find((r) => r.id === input.id);
      if (!old && (!input.scope || input.text == null)) throw new Error(`New rule "${input.id}" needs a scope and a text`);
      const body = input.text != null ? parseRule(input.text) : { measure: old!.measure, filter: old!.filter ?? null, constraint: old!.constraint ?? null };
      const rule: Rule = {
        id: input.id, name: input.name ?? old?.name ?? input.id,
        scope: input.scope ? parseScope(input.scope) : old!.scope,
        priority: input.priority ?? old?.priority ?? "primary",
        ...body,
        ...(input.description ?? old?.description ? { description: input.description ?? old?.description } : {}),
      };
      if (old) project.config.rules[project.config.rules.indexOf(old)] = rule;
      else project.config.rules.push(rule);
      notify();
      return api.rules().find((r) => r.id === rule.id)!;
    },

    removeRule(id: string) {
      const i = project.config.rules.findIndex((r) => r.id === id);
      if (i < 0) throw new Error(`Unknown rule "${id}"`);
      project.config.rules.splice(i, 1);
      notify();
    },

    /** Every mechanic of every colour and archetype, as text (a mechanic is a count with an optional target). */
    mechanics(): RuleLine[] {
      return mechanicOwners().flatMap(({ scope, list }) => list.map((m) => ({ id: m.id, name: m.name, scope, priority: m.priority || "primary", text: ruleToText(m) })));
    },

    setMechanic(input: MechanicInput): RuleLine {
      const found = findMechanic(input.id);
      const scope = input.scope ?? found?.scope;
      if (!scope) throw new Error(`New mechanic "${input.id}" needs a scope (color:W… or archetype:<id>) and a text`);
      const target = ownerList(scope);
      const old = found?.list[found.index];
      if (!old && input.text == null) throw new Error(`New mechanic "${input.id}" needs a text`);
      const body = input.text != null ? parseRule(input.text) : { measure: { kind: "count" as const }, filter: old!.filter, constraint: old!.constraint ?? null };
      if (body.measure.kind !== "count") throw new Error("A mechanic counts cards: write it as count(filter) or filter >= n");
      const mech: Mechanic = { id: input.id, name: input.name ?? old?.name ?? input.id, priority: input.priority ?? old?.priority ?? "primary", filter: body.filter, constraint: body.constraint };
      if (found && found.list === target) target[found.index] = mech;
      else { if (found) found.list.splice(found.index, 1); target.push(mech); }
      notify();
      return api.mechanics().find((m) => m.id === mech.id)!;
    },

    removeMechanic(id: string) {
      const found = findMechanic(id);
      if (!found) throw new Error(`Unknown mechanic "${id}"`);
      found.list.splice(found.index, 1);
      notify();
    },

    archetypes(): ArchetypeLine[] {
      return project.config.archetypes.map((a) => ({
        id: a.id, name: a.name, colors: a.colors, description: a.description ?? "", mechanics: a.mechanics.map((m) => m.id),
        rules: project.config.rules.filter((r) => r.scope.kind === "archetype" && r.scope.id === a.id).map((r) => r.id),
      }));
    },

    /**
     * Changes an archetype like the Edit archetype dialog: only the fields given (name trimmed, colours in WUBRG
     * order). A new id creates one, like New archetype: it needs colours; without a name it stays off the star.
     */
    setArchetype(input: ArchetypeInput): ArchetypeLine {
      const old = project.config.archetypes.find((x) => x.id === input.id);
      if (!old) {
        if (!input.id || slug(input.id) !== input.id) throw new Error(`Archetype id "${input.id}": use lower-case letters, digits and dashes (e.g. wb-control)`);
        if (input.colors == null) throw new Error(`New archetype "${input.id}" needs colours (2 to 5 of W, U, B, R, G)`);
      }
      // A field left out or null (as some tool callers send unset arguments) keeps its value; "" clears a name or notes.
      const colors = input.colors != null ? archetypeColors(input.colors) : old!.colors;
      const name = input.name != null ? String(input.name).trim() : old?.name ?? "";
      const description = input.description != null ? String(input.description) : old?.description ?? "";
      if (old) Object.assign(old, { name, colors, description });
      else project.config.archetypes.push({ id: input.id, name, colors, description, mechanics: [] });
      notify();
      return api.archetypes().find((x) => x.id === input.id)!;
    },

    /** Deletes an archetype like the dialog's Delete: its mechanics and the rules scoped to it go with it. */
    removeArchetype(id: string): { id: string; mechanics: string[]; rules: string[] } {
      const a = project.config.archetypes.find((x) => x.id === id);
      if (!a) throw new Error(`Unknown archetype "${id}"`);
      const own = (r: Rule) => r.scope.kind === "archetype" && r.scope.id === id;
      const removed = { id, mechanics: a.mechanics.map((m) => m.id), rules: project.config.rules.filter(own).map((r) => r.id) };
      project.config.archetypes = project.config.archetypes.filter((x) => x !== a);
      project.config.rules = project.config.rules.filter((r) => !own(r));
      notify();
      return removed;
    },

    /** Cube-wide settings: what each {X} counts in mana value. */
    settings(): Settings {
      return { xValue: configXValue(project.config) };
    },

    /** Changes cube-wide settings: xValue, a whole number from 0 (0 = the official rule, kept out of the project). */
    setSettings(input: Partial<Settings>): Settings {
      if (input.xValue !== undefined) {
        const n = input.xValue;
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0) throw new Error(`"X counts as" must be a whole number from 0 (got ${JSON.stringify(n)})`);
        if (n) project.config.cube.xValue = n;
        else delete project.config.cube.xValue;
      }
      notify();
      return api.settings();
    },

    /**
     * The whole list as a CSV for CubeCobra's "Replace with CSV": the cube, then the maybeboard (maybeboard column
     * true), each card with one tag per mechanic it matches. tags / maybeboard: false leave them out.
     */
    csv(o: { tags?: boolean; maybeboard?: boolean; status?: CardStatus | "" } = {}): string {
      const mb = o.maybeboard === false ? [] : (project.maybeboard ?? []).filter((id) => cardsById[id]);
      if (o.tags === false) return exportCsv(project.current, cardsById, { maybeboard: mb, status: o.status ?? "" });
      // Mechanic tags ("WU Flyers"), then the showcase entries marked csvTag, by their plain name ("Sweepers").
      const tags = mechanicTags(project.config, report());
      for (const [id, names] of Object.entries(showcaseTags(project.config, project.current, cardsById)))
        for (const n of names) if (!(tags[id] ||= []).includes(n)) tags[id].push(n);
      return exportCsv(project.current, cardsById, { maybeboard: mb, status: o.status ?? "", tags });
    },

    /** The cubewarden star link of this cube: /star.svg on the hosted page, drawn from the named archetypes. SVG only. */
    starUrl(o: { format?: "svg"; theme?: "light" | "dark" } = {}): string {
      if (o.format && o.format !== "svg") throw new Error(`The star link is svg only (CubeCobra shows SVG images; a PNG needs uploading the downloaded file), not ${JSON.stringify(o.format)}`);
      return starUrl(project.config, { theme: o.theme });
    },

    /** The intro and star image address the About for CubeCobra uses. */
    aboutSettings(): AboutSettings {
      return { intro: project.config.cube.description ?? "", starImage: project.config.cube.starImage ?? "", starLink: !!project.config.cube.starLink, cubeId: cubeCobraId() ?? "" };
    },

    /** Changes the About's intro (the cube's description) or star image address ("" removes it; http(s) only). */
    setAboutSettings(input: Partial<AboutSettings>): AboutSettings {
      const url = input.starImage?.trim();
      if (url && !/^https?:\/\/\S+$/i.test(url)) throw new Error(`The star image needs an http(s) address, the only kind of image CubeCobra shows (got ${JSON.stringify(input.starImage)})`);
      const cid = input.cubeId != null && String(input.cubeId).trim() ? parseCubeCobraId(String(input.cubeId)) : null;
      if (input.cubeId != null && String(input.cubeId).trim() && !cid) throw new Error(`Not a CubeCobra cube id or link: ${JSON.stringify(input.cubeId)}`);
      if (input.cubeId != null) {
        if (cid) project.config.cube.cubeCobraId = cid;
        else delete project.config.cube.cubeCobraId;
      }
      if (input.intro !== undefined) project.config.cube.description = String(input.intro).trim();
      if (input.starImage !== undefined) {
        if (url) project.config.cube.starImage = url;
        else delete project.config.cube.starImage;
      }
      if (input.starLink !== undefined) {
        if (input.starLink) project.config.cube.starLink = true;
        else delete project.config.cube.starLink;
      }
      notify();
      return api.aboutSettings();
    },

    /** The About's showcase entries, in order, each with the ids of its cube cards. */
    showcase(): ShowcaseLine[] {
      return (project.config.showcase || []).map((e) => showcaseLine(e, project.config, project.current, cardsById));
    },

    /**
     * Creates or changes a showcase entry: a section of the About with cube cards as images. Only the fields given;
     * a new id needs a filter (read over the whole cube) or refs (ids of mechanics or rules in the project).
     */
    setShowcase(input: ShowcaseInput): ShowcaseLine {
      const e = setShowcaseEntry(project.config, input);
      notify();
      return showcaseLine(e, project.config, project.current, cardsById);
    },

    removeShowcase(id: string) {
      removeShowcaseEntry(project.config, id);
      notify();
    },

    /** The About text to paste into the cube on CubeCobra. Parts as the page's checkboxes; gold cards come from the cube. */
    about(parts: AboutParts = {}): Promise<string> {
      if (Array.isArray(parts.showcase)) for (const id of parts.showcase)
        if (!(project.config.showcase || []).some((e) => e.id === id)) return Promise.reject(new Error(`Unknown showcase "${id}" (see showcase())`));
      return aboutMarkdown(project.config, report(), { ...parts, cubeId: parts.cubeId ?? cubeCobraId(), cards: { ids: project.current, cardsById } });
    },

    onChange(f: (p: Project) => void) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
  };

  /** The cube on CubeCobra: the one set in the project's settings (page: Cube settings), else the one imported. */
  function cubeCobraId(): string | null {
    return project.config.cube.cubeCobraId || project.cubeId || (project as Project & { source?: { id?: string } | null }).source?.id || null;
  }

  /** An archetype's colours from any spelling ("bw", "W/B"): 2 to 5 of WUBRG, in WUBRG order. */
  function archetypeColors(text: string): string {
    const letters = text.toUpperCase().replace(/[^A-Z]/g, "");
    const colors = colorSet(letters);
    if ([...letters].some((c) => !WUBRG.includes(c))) throw new Error(`Archetype colours are W, U, B, R, G (got "${text}")`);
    if (colors.length < 2) throw new Error(`An archetype has 2 to 5 colours (got "${text}")`);
    return colors;
  }

  function mechanicOwners(): { scope: string; list: Mechanic[] }[] {
    return [
      ...project.config.colors.map((c) => ({ scope: `color:${c.code}`, list: (c.mechanics ||= []) })),
      ...project.config.archetypes.map((a) => ({ scope: `archetype:${a.id}`, list: a.mechanics })),
    ];
  }
  function ownerList(scope: string): Mechanic[] {
    const s = parseScope(scope);
    if (s.kind === "color") return mechanicOwners().find((o) => o.scope === `color:${s.color}`)!.list;
    if (s.kind === "archetype") return project.config.archetypes.find((a) => a.id === s.id)!.mechanics;
    throw new Error(`Mechanics belong to a colour or an archetype, not to "${scope}"`);
  }
  function findMechanic(id: string) {
    for (const o of mechanicOwners()) { const index = o.list.findIndex((m) => m.id === id); if (index >= 0) return { ...o, index }; }
    return null;
  }

  function explainShared(s: SharedSummary): Explanation {
    const rule = project.config.rules.find((x) => x.id === s.id)!;
    const scopes = Object.entries(s.byScope);
    const label = (k: string) => (rule.scope.kind === "allColors" ? COLOR_NAME[k] : project.config.archetypes.find((a) => a.id === k)?.name || k);
    return {
      id: s.id, kind: "rule", scope: scopeLabel(rule.scope), name: s.name, priority: s.priority, status: s.status, value: null,
      target: targetText(s.measure, s.constraint), rule: ruleToText(rule), description: rule.description,
      cards: [], byScope: scopes.map(([k, v]) => ({ scope: label(k), value: v.value, status: v.status, ...leftOut(v) })),
    };
  }

  function delta(a: Report, b: Report): Delta {
    const before = new Map(allResults(a).map((x) => [x.scope + "|" + x.res.id, x]));
    const changed: Delta["changed"] = [];
    for (const x of allResults(b)) {
      const y = before.get(x.scope + "|" + x.res.id);
      if (!y || (y.res.value === x.res.value && y.res.status === x.res.status)) continue;
      changed.push({ id: x.res.id, scope: x.scope, name: x.res.name, before: { value: y.res.value, status: y.res.status }, after: { value: x.res.value, status: x.res.status } });
    }
    return { size: { before: a.size, after: b.size }, changed };
  }

  return api;
}

export type Workspace = ReturnType<typeof createWorkspace>;

/** A rule's target in words: "≥ 3", "0 cards breaking it", or a curve's buckets ("MV2 5–7 · MV6+ 0–2"). */
function targetText(m: Measure, c: Constraint | null): string {
  if (m.kind === "every") return "0 cards breaking it";
  if (m.kind === "curve") return m.buckets.length ? m.buckets.map((b) => `MV${bucketLabel(b)} ${formatConstraint(b.constraint)}`).join(" · ") : "no target";
  return formatConstraint(c, m.kind === "avg" ? m.metric : undefined);
}

/**
 * The cube's "every card" rules (scope cube, primary) as one card test: what the cube allows at all, such as
 * sets, rarities or a metric floor. A card with no data for a rule's metric is allowed.
 */
export function cubeAllows(config: Config): (c: Card) => boolean {
  const every = config.rules.filter((r) => r.scope.kind === "cube" && r.measure.kind === "every" && (r.priority || "primary") === "primary");
  return (c) => every.every((r) => {
    const m = r.measure;
    if (m.kind !== "every") return true;
    if (!m.metric) return matches(c, r.filter);
    if (!matches(c, r.filter)) return true;
    const v = metricOf(c, m.metric);
    return v == null || inConstraint(v, r.constraint);
  });
}

/** Where a search looks: every card outside the cube, or only the maybeboard. */
export const SEARCH_SOURCES = ["all", "maybeboard"] as const;
export type SearchSource = (typeof SEARCH_SOURCES)[number];

/** Sort keys for search results; numbers sort high to low (mv and ata low to high), missing values last, then by name.
 *  reverse sorts the other way, missing values still last. */
export const SORT_KEYS = { cubes: "ccCubes", elo: "ccElo", picks: "ccPicks", wr: "wrDelta", wrraw: "wrRaw", ata: "ata", mv: "mv", name: "name" } as const;
/** Sorted low to high: a lower mana value or an earlier pick comes first. */
const LOW_FIRST = new Set<string>(["mv", "ata"]);
export type SortKey = keyof typeof SORT_KEYS;

/** A sort key, or a value per card (sorted like the metrics: high to low, missing last, then by name).
 *  reverse: the other way (low to high; mv and ata high to low; name Z to A). Missing values stay last either way,
 *  and ties stay A to Z. */
export function sortCards<T extends Card>(cards: T[], key: SortKey | ((c: Card) => number | null | undefined), opts: { reverse?: boolean } = {}): T[] {
  const f = typeof key === "function" ? key : SORT_KEYS[key];
  if (!f) throw new Error(`Unknown sort "${key}" (${Object.keys(SORT_KEYS).join(", ")})`);
  const val = (c: Card) => (typeof f === "function" ? f(c) ?? null : f === "name" ? null : metricOf(c, f));
  const sign = (typeof f === "string" && LOW_FIRST.has(f) ? 1 : -1) * (opts.reverse ? -1 : 1);
  return cards.sort((a, b) => {
    if (f === "name") return a.name.localeCompare(b.name) * (opts.reverse ? -1 : 1);
    const x = val(a), y = val(b);
    if (x == null || y == null) { if (x != null) return -1; if (y != null) return 1; }
    else if (x !== y) return (x - y) * sign;
    return a.name.localeCompare(b.name);
  });
}

function usesMember(f: Filter | Condition): boolean {
  return "field" in f ? f.field === "member" : f.items.some(usesMember);
}

/** Edit distance ≤ 2, for "did you mean". */
function closeEnough(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 2) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length] <= 2;
}
