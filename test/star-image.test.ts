import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { config } from "./fixtures/cards.ts";
import { exportStarSvg, parseStarQuery, starUrl, textWidth } from "../src/index.ts";
import { starResponse } from "../src/star-endpoint.ts";

const ARCHS = [
  { colors: "WU", name: "Azorius Fliers Tempo" },
  { colors: "UG", name: "Simic Ramp" },
  { colors: "BRG", name: "Jund Midrange" },
];
const cfg = config({
  archetypes: [
    { id: "wu", name: "Azorius Fliers Tempo", colors: "WU", mechanics: [] },
    { id: "x", name: "", colors: "UB", mechanics: [] }, // unnamed: off the star
    { id: "ug", name: "  Simic Ramp ", colors: "UG", mechanics: [] },
    { id: "jund", name: "Jund Midrange", colors: "BRG", mechanics: [] },
  ],
});

describe("text width without a browser", () => {
  it("uses Helvetica's (and Arial's) widths, in units of the font size", () => {
    // AFM widths per 1000: "W" 944, "i" 222, space 278.
    expect(textWidth("W", 1000)).toBe(944);
    expect(textWidth("Wi i", 1000)).toBe(944 + 222 + 278 + 222);
    expect(textWidth("Simic", 11.5)).toBeCloseTo((667 + 222 + 833 + 222 + 500) * 0.0115, 6);
    // Accented letters count as their base letter; anything else as a digit.
    expect(textWidth("é", 1000)).toBe(556);
    expect(textWidth("→", 1000)).toBe(556);
  });
});

describe("the star image link", () => {
  it("puts each named archetype as colours=name, in the cube's order, on the hosted page", () => {
    expect(starUrl(cfg)).toBe("https://cubewarden.vercel.app/star.svg?WU=Azorius+Fliers+Tempo&UG=Simic+Ramp&BRG=Jund+Midrange");
    expect(starUrl(cfg, { theme: "dark" })).toMatch(/\?theme=dark&WU=/);
  });
  it("reads the same archetypes back from the query", () => {
    expect(parseStarQuery(new URL(starUrl(cfg)).search)).toEqual({ theme: "light", archetypes: ARCHS });
    expect(parseStarQuery("?theme=dark&WR=A&WR=B").archetypes).toEqual([{ colors: "WR", name: "A" }, { colors: "WR", name: "B" }]);
  });
  it("refuses anything it would not draw", () => {
    for (const bad of ["?WX=A", "?W=A", "?WW=A", "?UW=A", "?WU=", "?theme=blue&WU=A", "?foo=1", "", "?WU=" + "a".repeat(61), "?" + Array.from({ length: 31 }, (_, i) => "WU=" + i).join("&")]) {
      expect(() => parseStarQuery(bad), bad.slice(0, 30)).toThrow();
    }
  });
});

describe("the exported star", () => {
  it("draws the colours, the chords in their mana colours and the names, with no numbers", () => {
    const svg = exportStarSvg(ARCHS);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="820" height="640"/);
    for (const c of "WUBRG") expect(svg).toContain(`>${c}</text>`);
    expect(svg).toContain("Azorius Fliers Tempo");
    expect(svg).toContain(">Simic Ramp<");
    expect(svg).toContain(">Jund Midrange<");
    expect(svg).toContain('<linearGradient id="gWU"');
    expect(svg.replace(/<[^>]*>/g, " ")).not.toMatch(/\d/); // text content: names and letters only
  });
  it("is the same picture every time, and dark on request", () => {
    expect(exportStarSvg(ARCHS)).toBe(exportStarSvg(ARCHS));
    expect(exportStarSvg(ARCHS, { theme: "dark" })).toContain('fill="#161A21"');
    expect(exportStarSvg(ARCHS)).toContain('fill="#FFFFFF"');
  });
  it("escapes names, so no markup or script gets into the picture", () => {
    const svg = exportStarSvg([{ colors: "WU", name: `<script>alert("x")</script> & 'co'` }]);
    expect(svg).not.toContain("<script");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
  });
});

describe("the /star.svg endpoint", () => {
  it("answers an SVG image that may be cached, with no script allowed", () => {
    const r = starResponse("/star.svg?WU=Azorius+Fliers+Tempo&UG=Simic+Ramp&BRG=Jund+Midrange");
    expect(r.status).toBe(200);
    expect(r.headers["Content-Type"]).toBe("image/svg+xml; charset=utf-8");
    expect(r.headers["Cache-Control"]).toMatch(/public/);
    expect(r.headers["Content-Security-Policy"]).toMatch(/default-src 'none'/);
    expect(r.headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(r.body).toBe(exportStarSvg(ARCHS));
  });
  it("answers 400 with the reason in plain text for a bad query, and 414 for a huge one", () => {
    const r = starResponse("/star.svg?WX=A");
    expect(r.status).toBe(400);
    expect(r.headers["Content-Type"]).toMatch(/^text\/plain/);
    expect(starResponse("/star.svg?WU=" + "a".repeat(5000)).status).toBe(414);
  });
  it("is deployed as the committed function bundle built from src/star-endpoint.ts", async () => {
    const out = await build({ entryPoints: ["src/star-endpoint.ts"], bundle: true, platform: "node", format: "esm", target: "node20", write: false, legalComments: "none",
      banner: { js: "// Built by scripts/build-api.ts from src/star-endpoint.ts: do not edit." } });
    expect(readFileSync(new URL("../api/star.js", import.meta.url), "utf8")).toBe(out.outputFiles[0].text);
  });
});
