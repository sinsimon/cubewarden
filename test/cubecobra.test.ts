import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  aboutMarkdown, cardImageRow, changelist, mechanicTags, cubeCobraListUrl, decodeRules, diff, encodeRules, evaluate, exportCsv, goldCards, parseFilter, readCubeCobra,
  type Card, type Config,
} from "../src/index.ts";
import { ALL, BY_ID, card, config, rule } from "./fixtures/cards.ts";

const SAMPLE = JSON.parse(readFileSync(new URL("./fixtures/cubecobra-cube.json", import.meta.url), "utf8"));
const byName = (cards: Record<string, Card>, name: string) => Object.values(cards).find((c) => c.name === name)!;

describe("reading a CubeCobra cube", () => {
  it("lists the mainboard and maybeboard by oracle id and turns each card into our shape", async () => {
    const cube = await readCubeCobra(SAMPLE);
    expect(cube.name).toBe("Sample cube");
    expect(cube.mainboard).toHaveLength(5);
    expect(cube.maybeboard).toHaveLength(1);
    expect(byName(cube.cards, "Sokka, Lateral Strategist")).toMatchObject({ colors: "WU", manaCost: "{1}{W/U}{W/U}", hybrid: true });
    expect(byName(cube.cards, "No More Lies")).toMatchObject({ colors: "WU", manaCost: "{W}{U}", hybrid: false, type: "Instant" });
    expect(byName(cube.cards, "Gran-Gran").tags).toContain("triggered-ability");
    expect(cube.config).toBeNull();
  });
  it("counts a card listed twice once, and says how many duplicates it dropped", async () => {
    const json = { ...SAMPLE, cards: { ...SAMPLE.cards, mainboard: [...SAMPLE.cards.mainboard, SAMPLE.cards.mainboard[0]] } };
    const cube = await readCubeCobra(json);
    expect(cube.mainboard).toHaveLength(5);
    expect(cube.duplicates).toBe(1);
  });
  it("keeps the cube's own CubeCobra tags on the cards", async () => {
    const cube = await readCubeCobra(SAMPLE);
    expect(byName(cube.cards, "Abandoned Campground").ccTags).toEqual(["DSK"]);
    expect(cube.tags).toEqual(expect.arrayContaining(["DSK", "TLA", "MKM", "WOE"]));
  });
  it("shows the cube's printing with Scryfall's image of it, not CubeCobra's image cache", async () => {
    const cube = await readCubeCobra(SAMPLE);
    const first = SAMPLE.cards.mainboard[0].details;
    expect(cube.cards[first.oracle_id]).toMatchObject({
      scryfallId: "ee0565f5-ebdb-43f9-bbb4-0485b1968937",
      image: "https://cards.scryfall.io/normal/front/e/e/ee0565f5-ebdb-43f9-bbb4-0485b1968937.jpg",
    });
  });
  it("falls back to CubeCobra's image only when the card has no Scryfall id", async () => {
    const { scryfall_id: _, ...details } = SAMPLE.cards.mainboard[0].details;
    const json = { ...SAMPLE, cards: { mainboard: [{ ...SAMPLE.cards.mainboard[0], details }] } };
    const cube = await readCubeCobra(json);
    expect(cube.cards[details.oracle_id].image).toBe(details.image_normal);
  });
  it("prefers the card data we already have, but keeps the cube's tags", async () => {
    const spiderId = SAMPLE.cards.mainboard[1].details.oracle_id;
    const known = { [spiderId]: { ...BY_ID.W1, id: spiderId, name: "Known Spider", wrDelta: 2.5 } };
    const cube = await readCubeCobra(SAMPLE, known);
    expect(cube.cards[spiderId]).toMatchObject({ name: "Known Spider", wrDelta: 2.5 });
  });
});

const CFG: Config = config({
  cube: { name: "Test cube", targetSize: 360, description: "A test." },
  archetypes: [{ id: "wu", name: "Azorius Flyers", colors: "WU", description: "Fly over.", mechanics: [
    { id: "fly", name: "Flyers", filter: parseFilter("kw:flying"), constraint: { kind: "min", min: 1 } },
    { id: "rem", name: "Removal", priority: "secondary", filter: parseFilter("otag:removal") },
  ] }],
  rules: [rule("size", { kind: "cube" }, "count() <= 360")],
});

describe("rules saved inside CubeCobra", () => {
  it("hides the rules in one markdown line that CubeCobra does not display", async () => {
    const line = await encodeRules(CFG, { hidden: true });
    expect(line).toMatch(/^\[cubewarden-v1\]: cw:[A-Za-z0-9_-]+$/);
  });
  it("restores the rules when the cube is imported, from the hidden line or a visible block", async () => {
    for (const hidden of [true, false]) {
      const text = await encodeRules(CFG, { hidden });
      const json = { ...SAMPLE, primerTabs: [{ title: "Primer", content: "Our cube.\n\n" + text }] };
      expect((await readCubeCobra(json)).config).toEqual(CFG);
    }
  });
  it("finds no rules in plain text, and explains a damaged block", async () => {
    expect(await decodeRules("just an about text")).toBeNull();
    await expect(decodeRules("[cubewarden-v1]: cw:AAAAbroken")).rejects.toThrow(/damaged/);
  });
});

describe("About text for CubeCobra", () => {
  const report = evaluate(CFG, ALL, BY_ID);
  it("describes the cube and its archetypes with their primary mechanics", async () => {
    const md = await aboutMarkdown(CFG, report);
    expect(md).toContain("# Test cube\n\nA test.");
    expect(md).toContain("### Azorius Flyers {W}{U}\n\nFly over.\n\n- Flyers\n");
    expect(md).not.toContain("- Removal");
  });
  const cards = { ids: ALL, cardsById: BY_ID };
  const linkQs = (md: string, label: string) => md.split("\n").filter((l) => l.includes(`[${label}](`))
    .map((l) => new URL(l.match(new RegExp(`\\[${label}\\]\\(([^)]+)\\)`))![1].replace(/%28/g, "(").replace(/%29/g, ")")).searchParams.get("q")!);
  it("can list current numbers with links to the cube on CubeCobra (by the CSV's tag) and to the counted cards on Scryfall", async () => {
    const md = await aboutMarkdown(CFG, report, { numbers: true, cubeId: "sample", cards });
    const line = md.split("\n").find((l) => l.startsWith("- Flyers"))!;
    expect(line).toMatch(/^- Flyers: 36 cards at 360 \(target ≥ 1\)/);
    expect(line).toContain(`[see on CubeCobra](https://cubecobra.com/cube/list/sample?f=tag%3A%22WU%20Flyers%22)`);
    expect(mechanicTags(CFG, report).W2).toContain("WU Flyers"); // the tag the CSV gives the card
    expect(linkQs(line, "Scryfall")).toEqual(['!"W2" s:fdn']); // exactly the one card counted, in its printing's set
    expect(line).not.toContain("candidates on Scryfall");
  });
  it("opens exactly the counted cards on Scryfall, whatever the sets; the candidates link searches the filter in the allowed sets", async () => {
    const withSets: Config = { ...CFG, rules: [...CFG.rules, rule("cube-sets", { kind: "cube" }, "every(s:fdn,tmt)")] };
    const md = await aboutMarkdown(withSets, evaluate(withSets, ALL, BY_ID), { numbers: true, saveRules: false, cards });
    expect(linkQs(md, "Scryfall")).toEqual(['!"W2" s:fdn', '!"W3" s:trk']); // Flyers: W2; Removal: W3
    expect(md).not.toContain("candidates on Scryfall");
    const cand = linkQs(await aboutMarkdown(withSets, evaluate(withSets, ALL, BY_ID), { numbers: true, saveRules: false, cards, candidates: true }), "candidates on Scryfall");
    expect(cand.length).toBe(2);
    for (const q of cand) expect(q).toMatch(/ \(s:fdn or s:tmt\)$/);
    const given = linkQs(await aboutMarkdown(withSets, evaluate(withSets, ALL, BY_ID), { numbers: true, saveRules: false, cards, candidates: true, sets: ["dft"] }), "candidates on Scryfall");
    for (const q of given) expect(q).toMatch(/ \(s:dft\)$/);
    expect(linkQs(await aboutMarkdown(CFG, report, { numbers: true, saveRules: false }), "Scryfall")).toEqual([]); // no cards given: no list to link
  });
  it("ends with a link to cubewarden, then the hidden rules line after a blank line", async () => {
    const lines = (await aboutMarkdown(CFG, report)).trimEnd().split("\n");
    expect(lines.at(-3)).toBe("Made with [cubewarden](https://cubewarden.vercel.app)");
    expect(lines.at(-2)).toBe("");
    expect(lines.at(-1)).toMatch(/^\[cubewarden-v1\]: cw:/);
    expect(await aboutMarkdown(CFG, report, { saveRules: false })).not.toContain("cubewarden-v1");
  });
  it("leaves the link out on request", async () => {
    const md = await aboutMarkdown(CFG, report, { footer: false, saveRules: false });
    expect(md).not.toContain("cubewarden");
    expect(md.trimEnd().split("\n").at(-1)).toBe("- Flyers");
  });
});

describe("the star and the gold cards in the About", () => {
  // Hand-made: two more gold WU cards (one cheaper than WU1, one outside the cube), a three-colour card, a WU land.
  const extra: Record<string, Card> = {
    WU3: card("WU3", { name: "Cheap Gold", colors: "WU", manaCost: "{W}{U}", mv: 2, scryfallId: "0000-aaaa" }),
    WU4: card("WU4", { name: "Not In Cube", colors: "WU", manaCost: "{W}{U}", mv: 2 }),
    WUB: card("WUB", { name: "Esper Thing", colors: "WUB", manaCost: "{W}{U}{B}", mv: 3 }),
    WUL: card("WUL", { name: "Azorius Land", colors: "", type: "Land", mv: 0 }),
  };
  const cardsById = { ...BY_ID, ...extra };
  const ids = [...ALL, "WU3", "WUB", "WUL"];
  const report = evaluate(CFG, ids, cardsById);

  it("takes the cube's cards whose colours are exactly the archetype's: gold, then hybrid, cheapest first", () => {
    const g = goldCards("WU", ids, cardsById);
    expect(g.gold.map((c) => c.id)).toEqual(["WU3", "WU1"]);
    expect(g.hybrid.map((c) => c.id)).toEqual(["WU2"]);
    expect(goldCards("UW", ids, cardsById).gold.map((c) => c.id)).toEqual(["WU3", "WU1"]);
    expect(goldCards("BR", ids, cardsById)).toEqual({ gold: [], hybrid: [] });
  });

  it("writes them as one row of CubeCobra card images, by Scryfall id when known", () => {
    expect(cardImageRow([extra.WU3, BY_ID.WU1])).toBe("<<[[!Cheap Gold|0000-aaaa]][[!WU1]]>>");
    expect(cardImageRow([])).toBe("");
  });

  it("puts each archetype's gold and hybrid rows under its description and mechanics", async () => {
    const md = await aboutMarkdown(CFG, report, { gold: true, cards: { ids, cardsById }, saveRules: false });
    expect(md).toContain("### Azorius Flyers {W}{U}\n\nFly over.\n\n- Flyers\n\n**Gold cards**\n\n<<[[!Cheap Gold|0000-aaaa]][[!WU1]]>>\n\n**Hybrid cards**\n\n<<[[!WU2]]>>\n");
    expect(await aboutMarkdown(CFG, report, { saveRules: false })).not.toContain("[[!");
  });

  it("shows the star image from its address right after the intro", async () => {
    const cfg = { ...CFG, cube: { ...CFG.cube, starImage: "https://i.imgur.com/star.png" } };
    const md = await aboutMarkdown(cfg, report, { star: true, saveRules: false });
    expect(md).toContain("# Test cube\n\nA test.\n\n![Archetype star](https://i.imgur.com/star.png)\n\n## Archetypes");
  });

  it("uses the cubewarden star link when the cube asks for it, even over an uploaded image", async () => {
    const cfg = { ...CFG, cube: { ...CFG.cube, starLink: true, starImage: "https://i.imgur.com/star.png" } };
    const md = await aboutMarkdown(cfg, report, { star: true, saveRules: false });
    expect(md).toContain("A test.\n\n![Archetype star](https://cubewarden.vercel.app/star.svg?WU=Azorius+Flyers)\n\n## Archetypes");
  });
  it("leaves the star out while it has no address: no instruction ever reaches CubeCobra", async () => {
    const md = await aboutMarkdown(CFG, report, { star: true, saveRules: false });
    expect(md).toContain("# Test cube\n\nA test.\n\n## Archetypes");
    expect(md).not.toMatch(/star/i);
    const bad = { ...CFG, cube: { ...CFG.cube, starImage: "star.png" } };
    expect(await aboutMarkdown(bad, report, { star: true, saveRules: false })).not.toMatch(/star/i);
  });
});

describe("showcase sections in the About", () => {
  // A whole-cube filter (instants: W3, U2) and a rule of the White scope (creatures: W1, W2), each its own section.
  const cfg: Config = { ...CFG, rules: [...CFG.rules, rule("w-cre", { kind: "color", color: "W" }, "count(t:creature) >= 1")],
    showcase: [{ id: "spells", name: "Instants", filter: parseFilter("t:instant") }, { id: "wc", name: "White creatures", refs: ["w-cre"], hidden: true }] };
  const report = evaluate(cfg, ALL, BY_ID);
  it("writes each shown entry as a heading and a row of card images, after the archetypes; nothing without the cube's cards", async () => {
    const md = await aboutMarkdown(cfg, report, { cards: { ids: ALL, cardsById: BY_ID }, saveRules: false });
    expect(md).toContain("- Flyers\n\n## Instants\n\n<<[[!W3]][[!U2]]>>\n\nMade with");
    expect(md).not.toContain("White creatures");
    expect(await aboutMarkdown(cfg, report, { cards: { ids: ALL, cardsById: BY_ID }, saveRules: false, showcase: ["wc"] })).toContain("## White creatures\n\n<<[[!W1]][[!W2]]>>");
    expect(await aboutMarkdown(cfg, report, { saveRules: false })).not.toContain("## Instants");
  });
  it("keeps the entries in the saved rules", async () => {
    expect((await decodeRules(await encodeRules(cfg)))?.showcase).toEqual(cfg.showcase);
  });
});

describe("changes back to CubeCobra", () => {
  it("lists what goes in and out", () => {
    const d = diff(["W1", "W2", "U1"], ["W1", "U1", "G1"]);
    expect(d).toEqual({ adds: ["G1"], removes: ["W2"] });
    expect(changelist(d, BY_ID)).toBe("Changes: 1 in, 1 out\n\nRemove:\n- W2\n\nAdd:\n+ G1 (FDN) 1");
  });
  it("writes the whole list as a CSV CubeCobra can import, with tags separated by semicolons", () => {
    const csv = exportCsv(["WU1", "G1"], BY_ID, { tags: { WU1: ["WU Flyers", "W Removal"] } }).split("\n");
    expect(csv[0]).toMatch(/^name,CMC,Type,Color,Set,Collector Number,Rarity,.*,tags,/);
    expect(csv[1]).toContain('"WU Flyers;W Removal"');
    expect(csv).toHaveLength(3);
  });
  it("marks maybeboard cards in the CSV", () => {
    const csv = exportCsv(["WU1"], BY_ID, { maybeboard: ["G1"] }).split("\n");
    expect(csv).toHaveLength(3);
    expect(csv[1]).toContain(",false,");
    expect(csv[2]).toMatch(/^"G1",.*,true,/);
  });
  it("links to the cube list filtered with CubeCobra's own syntax", () => {
    expect(cubeCobraListUrl("sample", 'tag:"UG Ramp"')).toBe("https://cubecobra.com/cube/list/sample?f=tag%3A%22UG%20Ramp%22");
  });
});
