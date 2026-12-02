/**
 * The About text to paste into a CubeCobra cube: the intro (the cube's description), the archetype star as an image,
 * colours, archetypes with their gold cards as card images, optional current numbers, and the saved rules.
 *
 * CubeCobra's markdown (packages/client/src/components/Markdown.tsx and src/markdown/ in dekkerglen/CubeCobra) shows
 * an image only from an absolute http(s) address on another site (no data: URIs, no inline SVG or HTML), and has its
 * own card syntax: [[!Name|scryfall id]] is a card image, and <<…>> on one line lays card images out in a row.
 */
import type { Card, Config, Mechanic, Rule } from "./model.ts";
import type { Report, Result } from "./evaluate.ts";
import { colorSet, WUBRG } from "./colors.ts";
import { formatConstraint } from "./constraint.ts";
import { encodeRules, cubeCobraListUrl } from "./cubecobra.ts";
import { pct, points } from "./fields.ts";
import { allowedSets } from "./printing.ts";
import { scryfallCards, toScryfall, type ScryfallScope } from "./scryfall.ts";
import { showcaseCards, showcaseScryfall, shownShowcase } from "./showcase.ts";

import { REPO_URL, SITE_URL } from "./site.ts";
import { starUrl } from "./star-svg.ts";
export { REPO_URL, SITE_URL };
export const FOOTER = `Made with [cubewarden](${SITE_URL})`;
const COLOR_NAME: Record<string, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colourless", L: "Lands" };

export interface AboutOptions {
  cube?: boolean;
  colors?: boolean;
  archetypes?: boolean;
  /** List each archetype's primary mechanics (when numbers are off). */
  mechanics?: boolean;
  /** Current count of each mechanic, with links: CubeCobra (the cube list filtered by the tag the CSV gives the
   *  cards, with cubeId) and Scryfall (exactly the cube cards counted, by name; needs cards). */
  numbers?: boolean;
  /** With numbers, also a "candidates on Scryfall" link: the filter searched in the allowed sets (default false). */
  candidates?: boolean;
  /** Rules that have a description, as "Design rules". */
  rules?: boolean;
  /** End with the hidden line that stores the rules (default true). */
  saveRules?: boolean;
  /** CubeCobra cube id, for "see on CubeCobra" links. */
  cubeId?: string | null;
  /** Sets of the candidates links; by default the sets the cube's "every card" set rule allows (none without one). */
  sets?: string[];
  /** The archetype star as an image: the cubewarden star link when config.cube.starLink, else config.cube.starImage;
   *  left out while there is no http(s) address. */
  star?: boolean;
  /** Each archetype's gold and hybrid cards as card images; needs cards. */
  gold?: boolean;
  /** The cube's cards, for the gold cards. */
  cards?: { ids: string[]; cardsById: Record<string, Card> };
  /** End with "Made with cubewarden" (default true). */
  footer?: boolean;
  /** The showcase sections (config.showcase), after the archetypes: true (default) = the entries not hidden, false =
   *  none, a list = these entry ids. Needs cards. */
  showcase?: boolean | string[];
}

/**
 * The cube's cards whose colours are exactly these (any spelling), as the rules count them: gold = c=scope -is:hybrid,
 * hybrid = c=scope is:hybrid. Colourless lands never qualify. Cheapest first, then by name.
 */
export function goldCards(colors: string, ids: string[], cardsById: Record<string, Card>): { gold: Card[]; hybrid: Card[] } {
  const want = colorSet(colors);
  const cards = [...new Set(ids)].map((id) => cardsById[id]).filter((c): c is Card => !!c && c.colors !== "" && colorSet(c.colors) === want)
    .sort((a, b) => a.mv - b.mv || a.name.localeCompare(b.name));
  return { gold: cards.filter((c) => !c.hybrid), hybrid: cards.filter((c) => c.hybrid) };
}

/** Cards as one CubeCobra row of card images: <<[[!Name|scryfall id]]…>>, by name when the id is unknown. */
export function cardImageRow(cards: Card[]): string {
  if (!cards.length) return "";
  return "<<" + cards.map((c) => `[[!${c.name.replace(/[[\]|]/g, "")}${c.scryfallId ? "|" + c.scryfallId : ""}]]`).join("") + ">>";
}

/** The star image line from its address, or "" when there is no http(s) address (nothing goes to CubeCobra then). */
export function starImageLine(url: string | null | undefined): string {
  return url && /^https?:\/\/\S+$/i.test(url.trim()) ? `![Archetype star](${mdUrl(url.trim())})` : "";
}

/** The gold and hybrid rows under an archetype, each with its label, or nothing. */
export function goldLines(colors: string, ids: string[], cardsById: Record<string, Card>): string[] {
  const g = goldCards(colors, ids, cardsById), out: string[] = [];
  if (g.gold.length) out.push("**Gold cards**", "", cardImageRow(g.gold), "");
  if (g.hybrid.length) out.push("**Hybrid cards**", "", cardImageRow(g.hybrid), "");
  return out;
}

/**
 * The showcase sections: for each entry with cube cards, "## Name", with numbers a line with the count and links
 * (CubeCobra when its cards carry the tag in the CSV, Scryfall: exactly these cards; with candidates the filters in
 * the allowed sets too), then its cards as one row of
 * card images. Entries without cube cards are left out.
 */
export function showcaseLines(config: Config, o: Pick<AboutOptions, "showcase" | "numbers" | "candidates" | "cubeId" | "sets" | "cards">): string[] {
  if (!o.cards) return [];
  const out: string[] = [];
  for (const e of shownShowcase(config, o.showcase ?? true)) {
    const cards = showcaseCards(e, config, o.cards.ids, o.cards.cardsById);
    if (!cards.length) continue;
    out.push(`## ${e.name}`, "");
    if (o.numbers) {
      const links: string[] = [];
      if (o.cubeId && e.csvTag) links.push(`[see on CubeCobra](${mdUrl(cubeCobraListUrl(o.cubeId, `tag:"${e.name}"`))})`);
      links.push(`[Scryfall](${mdUrl(scryfallCards(cards)!.url)})`);
      const cand = o.candidates ? showcaseScryfall(e, config, o.sets) : null;
      if (cand) links.push(`[candidates on Scryfall](${mdUrl(cand.url)})`);
      out.push(`${cards.length} card${cards.length === 1 ? "" : "s"}${links.length ? " · " + links.join(" · ") : ""}`, "");
    }
    out.push(cardImageRow(cards), "");
  }
  return out;
}

const mana = (colors: string) => [...colors].map((c) => `{${c}}`).join("");
const mdUrl = (u: string) => u.replace(/\(/g, "%28").replace(/\)/g, "%29");
const oneLine = (s: string) => s.trim().replace(/\s*\n\s*/g, " ");

function valueText(x: Result, report: Report): string {
  if (x.status === "error" || x.value == null) return "error";
  if (x.constraint?.unit === "percent") return `${x.value}%`;
  if (x.measure.kind === "avg") return x.measure.metric === "wrRaw" ? pct(x.value) : x.measure.metric === "wrDelta" || x.measure.metric === "wrArch" ? points(x.value) : x.value.toFixed(2);
  const scaled = x.measure.kind === "count" && !x.measure.absolute && report.factor !== 1;
  return `${x.value} cards${scaled ? ` at ${report.targetSize}` : ""}`;
}

function mechanicLines(mechs: Mechanic[], results: Result[], prefix: string, scope: ScryfallScope, report: Report, o: AboutOptions): string[] {
  return mechs.map((m) => {
    const x = results.find((y) => y.id === m.id);
    if (!x) return `- ${m.name}`;
    const links: string[] = [];
    // The tag the CSV gives the cards (mechanicTags): "<colours> <name>".
    if (o.cubeId) links.push(`[see on CubeCobra](${mdUrl(cubeCobraListUrl(o.cubeId, `tag:"${prefix} ${m.name}"`))})`);
    const exact = o.cards ? scryfallCards(x.cards.map((id) => o.cards!.cardsById[id]).filter((c): c is Card => !!c)) : null;
    if (exact) links.push(`[Scryfall](${mdUrl(exact.url)})`);
    if (o.candidates) {
      const sq = toScryfall(m.filter, { scope, sets: o.sets, mechanics: mechs });
      if (sq.query) links.push(`[candidates on Scryfall](${mdUrl(sq.url)})`);
    }
    const target = x.constraint ? ` (target ${formatConstraint(x.constraint)})` : "";
    return `- ${m.name}: ${valueText(x, report)}${target}${links.length ? " · " + links.join(" · ") : ""}`;
  });
}

function scopeLabel(r: Rule, config: Config): string {
  const sc = r.scope;
  if (sc.kind === "allColors") return "each colour";
  if (sc.kind === "allArchetypes") return "each archetype";
  if (sc.kind === "cube") return "whole cube";
  if (sc.kind === "color") return COLOR_NAME[sc.color] || sc.color;
  return config.archetypes.find((a) => a.id === sc.id)?.name || "archetype";
}

export async function aboutMarkdown(config: Config, report: Report, opts: AboutOptions = {}): Promise<string> {
  const o: AboutOptions = { cube: true, colors: true, archetypes: true, mechanics: true, numbers: false, rules: false, saveRules: true, footer: true, ...opts };
  o.sets ??= allowedSets(config) ?? undefined;
  const out: string[] = [`# ${config.cube.name || "My cube"}`, ""];
  if (o.cube && config.cube.description?.trim()) out.push(config.cube.description.trim(), "");
  const star = o.star ? starImageLine(config.cube.starLink ? starUrl(config) : config.cube.starImage) : "";
  if (star) out.push(star, "");
  if (o.colors) {
    const cols = config.colors.filter((c) => c.description?.trim() || (o.numbers && c.mechanics?.length));
    if (cols.length) {
      out.push("## Colours", "");
      for (const c of cols) {
        const label = `${COLOR_NAME[c.code] || c.code}${WUBRG.includes(c.code) ? " " + mana(c.code) : ""}`;
        if (o.numbers) {
          out.push(`### ${label}`, "");
          if (c.description?.trim()) out.push(c.description.trim(), "");
          if (c.mechanics?.length) out.push(...mechanicLines(c.mechanics, report.colors[c.code]?.mechanics || [], c.code, { kind: "color", color: c.code }, report, o), "");
        } else out.push(`- **${label}**: ${oneLine(c.description || "")}`);
      }
      out.push("");
    }
  }
  if (o.archetypes) {
    const arcs = config.archetypes.filter((a) => a.name?.trim());
    if (arcs.length) {
      out.push("## Archetypes", "");
      for (const a of arcs) {
        out.push(`### ${a.name.trim()} ${mana(a.colors)}`, "");
        if (a.description?.trim()) out.push(a.description.trim(), "");
        if (o.numbers && a.mechanics.length) {
          out.push(...mechanicLines(a.mechanics, report.archetypes[a.id]?.mechanics || [], a.colors, { kind: "archetype", colors: a.colors }, report, o), "");
        } else if (o.mechanics) {
          const mech = a.mechanics.filter((m) => m.priority !== "secondary");
          if (mech.length) out.push(...mech.map((m) => `- ${m.name}`), "");
        }
        if (o.gold && o.cards) out.push(...goldLines(a.colors, o.cards.ids, o.cards.cardsById));
      }
    }
  }
  out.push(...showcaseLines(config, o));
  if (o.rules) {
    const rules = config.rules.filter((r) => r.description?.trim());
    if (rules.length) {
      out.push("## Design rules", "");
      for (const r of rules) out.push(`- **${r.name}** (${scopeLabel(r, config)}): ${oneLine(r.description!)}`);
      out.push("");
    }
  }
  if (o.footer) out.push("", FOOTER);
  if (o.saveRules) out.push("", await encodeRules(config, { hidden: true }));
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
