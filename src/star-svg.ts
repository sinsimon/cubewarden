/**
 * The archetype star as a picture for the About on CubeCobra: the five colours on a pentagon, each two-colour
 * archetype as the chord between its colours in their two mana colours, three- and four-colour archetypes on an
 * outer ring, five-colour ones in the centre, and the names. No numbers, no rule health, fixed colours and font, so
 * the same archetypes always give the same SVG: the page's download and the /star.svg endpoint draw it alike.
 *
 * starUrl puts the archetypes in the query string of the hosted /star.svg (colours=name, in the cube's order), so
 * CubeCobra can show the star from a link and our server stores nothing; parseStarQuery reads them back.
 */
import { colorSet, WUBRG } from "./colors.ts";
import type { Config } from "./model.ts";
import { enemyLabel, fitName } from "./star.ts";
import { textWidth } from "./text-width.ts";
import { SITE_URL } from "./site.ts";

export interface StarArchetype { colors: string; name: string }
export type StarTheme = "light" | "dark";

const W = 820, H = 640, CX = 410, CY = 316, RR = 186, OUT = RR + 92, NODE_R = 31, FONT = 11.5, DOT = 7;
const MANA_FILL: Record<string, string> = { W: "#F7F0D4", U: "#A7D2EE", B: "#BFB5B1", R: "#F19E7D", G: "#94CDA4" };
const MANA_LINE: Record<string, string> = { W: "#C8A93E", U: "#2F7FC1", B: "#5E534F", R: "#D0482C", G: "#2E9150" };
const THEMES: Record<StarTheme, { bg: string; guide: string; label: string; ink: string; node: string }> = {
  light: { bg: "#FFFFFF", guide: "#D3D8E0", label: "#2B3340", ink: "#1A2130", node: "#8A94A6" },
  dark: { bg: "#161A21", guide: "#3A4150", label: "#D5DAE3", ink: "#E8ECF2", node: "#8A94A6" },
};
/** Longest name and most archetypes a star link carries. */
export const STAR_NAME_MAX = 60;
export const STAR_ARCHETYPES_MAX = 30;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const n = (x: number) => +x.toFixed(2);

/** The star as a standalone SVG (820 × 640), light (white) or dark. measure: text width at 11.5 units (Helvetica). */
export function exportStarSvg(archetypes: StarArchetype[], opts: { theme?: StarTheme; measure?: (s: string) => number } = {}): string {
  const T = THEMES[opts.theme ?? "light"], measure = opts.measure ?? ((s: string) => textWidth(s, FONT));
  const ang = (c: string) => ((-90 + 72 * WUBRG.indexOf(c)) * Math.PI) / 180;
  const pos = (c: string, r = RR): [number, number] => [CX + r * Math.cos(ang(c)), CY + r * Math.sin(ang(c))];
  const named = archetypes.map((a) => ({ colors: colorSet(a.colors), name: a.name.trim() })).filter((a) => a.name && a.colors.length >= 2);
  const text = (x: number, y: number, s: string, extra = "") =>
    `<text x="${n(x)}" y="${n(y)}" font-size="${FONT}" fill="${T.label}"${extra}>${esc(s)}</text>`;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif">`
    + `<rect width="${W}" height="${H}" rx="18" fill="${T.bg}"/>`;
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
    const [x1, y1] = pos(WUBRG[i]), [x2, y2] = pos(WUBRG[j]);
    svg += `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${T.guide}" stroke-width="1.5" stroke-dasharray="3 4"/>`;
  }
  // Outer ring (3 and 4 colours): start from the average direction of the colours, then push neighbours apart.
  const outer = named.filter((a) => a.colors.length === 3 || a.colors.length === 4).map((a) => {
    let vx = 0, vy = 0; for (const c of a.colors) { vx += Math.cos(ang(c)); vy += Math.sin(ang(c)); }
    return { a, t: Math.atan2(vy, vx) };
  }).sort((p, q) => p.t - q.t);
  for (let it = 0; it < 40 && outer.length > 1; it++) {
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i], q = outer[(i + 1) % outer.length];
      let d = q.t - p.t; if (i === outer.length - 1) d += 2 * Math.PI;
      if (d < 0.27) { const push = (0.27 - d) / 2; p.t -= push; q.t += push; }
    }
  }
  if (outer.length) svg += `<circle cx="${CX}" cy="${CY}" r="${OUT}" fill="none" stroke="${T.guide}" stroke-width="1" stroke-dasharray="2 5"/>`;

  const grads = new Set<string>();
  for (const a of named.filter((x) => x.colors.length === 2)) {
    const [x1, y1] = pos(a.colors[0]), [x2, y2] = pos(a.colors[1]), id = "g" + a.colors;
    if (!grads.has(id)) {
      grads.add(id);
      svg += `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}">`
        + `<stop offset="0" stop-color="${MANA_LINE[a.colors[0]]}"/><stop offset="1" stop-color="${MANA_LINE[a.colors[1]]}"/></linearGradient></defs>`;
      svg += `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="url(#${id})" stroke-width="6" stroke-linecap="round" opacity=".85"/>`;
    }
  }
  for (const { a, t } of outer) {
    const bx = CX + OUT * Math.cos(t), by = CY + OUT * Math.sin(t), ox = Math.cos(t), oy = Math.sin(t);
    for (const c of a.colors) { const [x, y] = pos(c); svg += `<line x1="${n(bx)}" y1="${n(by)}" x2="${n(x)}" y2="${n(y)}" stroke="${T.node}" stroke-width="2.5" opacity=".55"/>`; }
    const anchor = Math.abs(ox) < 0.3 ? "middle" : ox > 0 ? "start" : "end";
    svg += text(bx + ox * 16, by + oy * 16 + (oy > 0.3 ? 10 : oy < -0.3 ? -2 : 4), fitName(a.name, 150, measure, 1)[0] ?? "", ` text-anchor="${anchor}"`);
    svg += `<circle cx="${n(bx)}" cy="${n(by)}" r="5" fill="${T.node}"/>`;
  }
  const centre = named.filter((a) => a.colors.length === 5);
  centre.forEach((_, k) => {
    const bx = CX + (k - (centre.length - 1) / 2) * 44;
    svg += `<circle cx="${n(bx)}" cy="${CY}" r="18" fill="${T.bg}" stroke="${T.node}" stroke-width="2.5"/>`
      + `<text x="${n(bx)}" y="${CY + 4}" text-anchor="middle" font-size="11" font-weight="650" fill="${T.ink}">5C</text>`;
  });
  // Names: allied pairs outside the pentagon edge, enemy pairs along their diagonal (see star.ts).
  for (const pair of [...new Set(named.filter((a) => a.colors.length === 2).map((a) => a.colors))]) {
    const group = named.filter((a) => a.colors === pair).map((a) => a.name);
    const i = WUBRG.indexOf(pair[0]), j = WUBRG.indexOf(pair[1]);
    if ((j - i + 5) % 5 !== 1 && (i - j + 5) % 5 !== 1) {
      const el = enemyLabel(pair, group, { cx: CX, cy: CY, radius: RR, nodeRadius: NODE_R, badgeRadius: DOT }, measure);
      if (el) svg += `<text transform="translate(${n(el.x)} ${n(el.y)}) rotate(${n(el.angle)})" text-anchor="middle" font-size="${FONT}" fill="${T.label}" paint-order="stroke" stroke="${T.bg}" stroke-width="3" stroke-linejoin="round">`
        + el.lines.map((l) => `<tspan x="0" y="${l.dy}">${esc(l.text)}</tspan>`).join("") + `</text>`;
      continue;
    }
    const mid = Math.atan2(Math.sin(ang(pair[0])) + Math.sin(ang(pair[1])), Math.cos(ang(pair[0])) + Math.cos(ang(pair[1])));
    const lx = CX + (RR * 0.81 + 30) * Math.cos(mid), ly = CY + (RR * 0.81 + 30) * Math.sin(mid);
    const anchor = Math.abs(Math.cos(mid)) < 0.3 ? "middle" : Math.cos(mid) > 0 ? "start" : "end";
    const lines = group.length === 1 ? fitName(group[0], 150, measure, 2) : group.map((x) => fitName(x, 150, measure, 1)[0] ?? "");
    const y0 = ly + 4 - ((lines.length - 1) * 14) / 2;
    svg += `<text text-anchor="${anchor}" font-size="${FONT}" fill="${T.label}">` + lines.map((l, k) => `<tspan x="${n(lx)}" y="${n(y0 + k * 14)}">${esc(l)}</tspan>`).join("") + `</text>`;
  }
  for (const c of WUBRG) {
    const [x, y] = pos(c);
    svg += `<circle cx="${n(x)}" cy="${n(y)}" r="${NODE_R}" fill="${MANA_FILL[c]}" stroke="${MANA_LINE[c]}" stroke-width="3"/>`
      + `<text x="${n(x)}" y="${n(y + 6)}" text-anchor="middle" font-size="18" font-weight="700" fill="#1A2130">${c}</text>`;
  }
  return svg + "</svg>";
}

/** The archetypes a cube puts on its star: named, two to five colours, in the cube's order. */
export function starArchetypes(config: Config): StarArchetype[] {
  return config.archetypes.map((a) => ({ colors: colorSet(a.colors), name: (a.name || "").trim().slice(0, STAR_NAME_MAX) }))
    .filter((a) => a.name && a.colors.length >= 2);
}

/** The hosted star image of a cube (or of these archetypes): /star.svg with colours=name for each archetype. */
export function starUrl(src: Config | StarArchetype[], opts: { theme?: StarTheme; base?: string } = {}): string {
  const q = new URLSearchParams();
  if (opts.theme === "dark") q.append("theme", "dark");
  for (const a of Array.isArray(src) ? src : starArchetypes(src)) q.append(a.colors, a.name);
  return `${opts.base ?? SITE_URL}/star.svg?${q}`;
}

export class StarQueryError extends Error {}

/** The archetypes and theme in a star link's query string; throws StarQueryError on anything it would not draw. */
export function parseStarQuery(search: string): { theme: StarTheme; archetypes: StarArchetype[] } {
  let theme: StarTheme = "light";
  const archetypes: StarArchetype[] = [];
  for (const [k, v] of new URLSearchParams(search)) {
    if (k === "theme") {
      if (v !== "light" && v !== "dark") throw new StarQueryError(`theme must be light or dark, not "${v.slice(0, 20)}"`);
      theme = v;
      continue;
    }
    if (!/^[WUBRG]{2,5}$/.test(k) || colorSet(k) !== k) throw new StarQueryError(`"${k.slice(0, 20)}" is not a colour pair: use 2 to 5 of WUBRG in that order (WU, BRG)`);
    const name = v.trim();
    if (!name) throw new StarQueryError(`${k} has no name`);
    if (name.length > STAR_NAME_MAX) throw new StarQueryError(`${k}: names are at most ${STAR_NAME_MAX} characters`);
    if (/[\u0000-\u001f\u007f]/.test(name)) throw new StarQueryError(`${k}: the name has control characters`);
    archetypes.push({ colors: k, name });
    if (archetypes.length > STAR_ARCHETYPES_MAX) throw new StarQueryError(`at most ${STAR_ARCHETYPES_MAX} archetypes`);
  }
  if (!archetypes.length) throw new StarQueryError("no archetypes: add colours=name, e.g. ?WU=Azorius+Fliers");
  return { theme, archetypes };
}
