import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli.ts";
import { parseFilter, type Project } from "../src/index.ts";
import { CARDS, card, config, rule } from "./fixtures/cards.ts";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "cubewarden-"));
  const cards = [...CARDS, card("W4", { name: "Dawn Skirmisher", colors: "W", wrDelta: 5 }),
    card("U3", { name: "Sky Spy", colors: "U", keywords: ["flying"], wrDelta: -1.2 })];
  const project: Project = {
    version: 1, original: ["W1", "W2", "W3", "U1"], current: ["W1", "W2", "W3", "U1"],
    config: config({
      archetypes: [{ id: "wu", name: "Azorius Flyers", colors: "WU", mechanics: [{ id: "fly", name: "Flyers", filter: parseFilter("kw:flying") }] }],
      rules: [rule("w-cre", { kind: "color", color: "W" }, "count(t:creature) >= 3", { name: "White creatures" })],
    }),
  };
  writeFileSync(join(dir, "cubewarden.json"), JSON.stringify(project));
  writeFileSync(join(dir, "cards.json"), JSON.stringify(cards));
  return dir;
}
const cli = async (dir: string, ...argv: string[]) => {
  let out = "";
  const code = await run(argv, { cwd: dir, write: (s) => (out += s) });
  return { code, out };
};

const SAMPLE = readFileSync(new URL("./fixtures/cubecobra-cube.json", import.meta.url), "utf8");
const fakeFetch = (async () => new Response(SAMPLE, { status: 200 })) as unknown as typeof fetch;

describe("cubewarden import", () => {
  it("starts a project from a CubeCobra cube", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cubewarden-"));
    let out = "";
    const code = await run(["import", "sample"], { cwd: dir, write: (s) => (out += s), fetch: fakeFetch });
    expect(code).toBe(0);
    expect(out).toMatch(/Imported "Sample cube": 5 cards/);
    expect(JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8")).current).toHaveLength(5);
  });
  it("refuses to overwrite an existing project unless asked with --force", async () => {
    const dir = setup();
    let out = "";
    expect(await run(["import", "sample"], { cwd: dir, write: (s) => (out += s), fetch: fakeFetch })).toBe(2);
    expect(out).toMatch(/already exists.*--force/);
    expect(JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8")).current).toHaveLength(4);
    expect(await run(["import", "sample", "--force"], { cwd: dir, write: () => {}, fetch: fakeFetch })).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8")).current).toHaveLength(5);
  });
});

describe("cubewarden CLI", () => {
  it("check: exits 1 when a primary rule is not met, and prints JSON for agents", async () => {
    const dir = setup();
    const r = await cli(dir, "check", "--json");
    expect(r.code).toBe(1);
    const json = JSON.parse(r.out);
    expect(json.ok).toBe(false);
    expect(json.failing[0]).toMatchObject({ id: "w-cre", status: "near", value: 2 });
  });
  it("check: prints a readable summary for people", async () => {
    const r = await cli(setup(), "check");
    expect(r.out).toMatch(/White · White creatures: 2 \(target ≥ 3\) near\s+count\(t:creature\) >= 3/);
  });
  it("try shows the effect of a swap without saving it; apply saves it", async () => {
    const dir = setup();
    const t = JSON.parse((await cli(dir, "try", "--add", "Dawn Skirmisher", "--json")).out);
    expect(t.changed[0]).toMatchObject({ id: "w-cre", after: { status: "ok" } });
    expect(JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8")).current).not.toContain("W4");
    expect((await cli(dir, "apply", "--add", "Dawn Skirmisher")).code).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8")).current).toContain("W4");
    expect((await cli(dir, "check")).code).toBe(0);
    expect((await cli(dir, "changes")).out).toContain("+ Dawn Skirmisher");
  });
  it("maybeboard keeps candidates aside, lists them and drops them", async () => {
    const dir = setup();
    const file = () => JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8"));
    expect((await cli(dir, "maybeboard", "--add", "Dawn Skirmisher")).code).toBe(0);
    expect(file().maybeboard).toEqual(["W4"]);
    expect(file().current).not.toContain("W4");
    expect((await cli(dir, "maybeboard")).out).toContain("Dawn Skirmisher");
    expect(JSON.parse((await cli(dir, "maybeboard", "--json")).out)).toEqual(["W4"]);
    expect((await cli(dir, "maybeboard", "--remove", "Dawn Skirmisher")).code).toBe(0);
    expect(file().maybeboard).toEqual([]);
    expect((await cli(dir, "maybeboard", "--add", "W1")).code).toBe(2);
  });
  it("search --maybeboard looks only at the cards kept aside", async () => {
    const dir = setup();
    expect((await cli(dir, "maybeboard", "--add", "Sky Spy")).code).toBe(0);
    const r = await cli(dir, "search", "t:creature", "--maybeboard", "--json");
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out).cards.map((c: { name: string }) => c.name)).toEqual(["Sky Spy"]);
    const t = await cli(dir, "search", "c=w", "--maybeboard");
    expect(t.out).toContain("0 card(s) in the maybeboard");
    expect((await cli(dir, "search", "c=u", "--maybeboard")).out).toContain("1 card(s) in the maybeboard");
  });
  it("import keeps the cube's maybeboard", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cubewarden-"));
    expect(await run(["import", "sample"], { cwd: dir, write: () => {}, fetch: fakeFetch })).toBe(0);
    const p = JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8"));
    expect(p.maybeboard).toHaveLength(1);
    expect(p.originalMaybeboard).toEqual(p.maybeboard);
  });
  it("rule set writes a rule from text; rules lists them as text", async () => {
    const dir = setup();
    expect((await cli(dir, "rule", "set", "u-cre", "--scope", "color:U", "--name", "Blue creatures", "--text", "count(t:creature) >= 1")).code).toBe(0);
    expect((await cli(dir, "rules")).out).toContain("u-cre  color:U  primary  Blue creatures: count(t:creature) >= 1");
  });
  it("archetype set creates and changes an archetype, archetype rm deletes it with its rules; archetypes lists them", async () => {
    const dir = setup();
    expect((await cli(dir, "archetype", "set", "wb", "--name", "Orzhov", "--colors", "bw", "--description", "Removal first.")).out).toBe("saved wb: Orzhov (WB)\n");
    expect((await cli(dir, "archetype", "set", "wu", "--colors", "WUB")).code).toBe(0);
    expect((await cli(dir, "rule", "set", "wb-size", "--scope", "archetype:wb", "--text", "count() >= 1")).code).toBe(0);
    expect((await cli(dir, "archetypes")).out).toBe("wu  WUB  Azorius Flyers  mechanics: fly\nwb  WB  Orzhov  rules: wb-size\n");
    expect(JSON.parse((await cli(dir, "archetypes", "--json")).out)[1]).toEqual({ id: "wb", name: "Orzhov", colors: "WB", description: "Removal first.", mechanics: [], rules: ["wb-size"] });
    expect((await cli(dir, "archetype", "rm", "wb")).out).toBe("removed wb with 0 mechanics and 1 rule(s)\n");
    expect((await cli(dir, "rules")).out).not.toContain("wb-size");
    const bad = await cli(dir, "archetype", "set", "mono", "--colors", "W");
    expect(bad.code).toBe(2);
    expect(bad.out).toMatch(/2 to 5 colours/);
  });
  it("check and explain print each bucket of a curve rule", async () => {
    const dir = setup();
    expect((await cli(dir, "rule", "set", "w-curve", "--scope", "color:W", "--text", "curve(t:creature) 2:2..3 3:1 4+:10%..20%")).code).toBe(0);
    const r = await cli(dir, "check");
    expect(r.out).toContain("MV2 1 (target 2–3) near");
    // 2 white creatures: one card is 50 points, so 0% against 10%–20% is one card off.
    expect(r.out).toContain("MV4+ 0% (target 10%–20%) near");
    expect((await cli(dir, "explain", "w-curve")).out).toContain("MV3 1 (target = 1) ok");
    expect((await cli(dir, "rule", "set", "w-range", "--scope", "color:W", "--text", "curve() 1-3:2..4 4+:0")).code).toBe(0);
    expect((await cli(dir, "explain", "w-range")).out).toContain("MV1–3 3 (target 2–4) ok");
  });
  it("explain and search answer in JSON", async () => {
    const dir = setup();
    expect(JSON.parse((await cli(dir, "explain", "fly", "--json")).out).cards.map((c: { id: string }) => c.id)).toEqual(["W2"]);
    expect(JSON.parse((await cli(dir, "search", "c=w t:creature", "--json")).out).cards.map((c: { name: string }) => c.name)).toEqual(["Dawn Skirmisher"]);
  });
  it("search prints each card's WR Δ in signed points", async () => {
    const dir = setup();
    const r = await cli(dir, "search", "t:creature", "--sort", "wr", "--all-cards");
    expect(r.out).toContain("Dawn Skirmisher (W, mv 2, WR Δ +5.0)");
    expect(r.out).toContain("Sky Spy (U, mv 2, WR Δ −1.2)");
  });
  it("search --reverse sorts the other way: the lowest WR Δ first", async () => {
    const dir = setup();
    const names = JSON.parse((await cli(dir, "search", "t:creature", "--sort", "wr", "--reverse", "--all-cards", "--json")).out).cards.map((c: { name: string }) => c.name);
    expect(names.indexOf("Sky Spy")).toBeLessThan(names.indexOf("Dawn Skirmisher"));
  });
  it("search and explain in an archetype print each card's WR in the archetype's colours", async () => {
    const dir = setup();
    const cards = JSON.parse(readFileSync(join(dir, "cards.json"), "utf8"));
    const byDeck = (id: string, w: object) => Object.assign(cards.find((c: { id: string }) => c.id === id), { wrByDeck: w });
    byDeck("U3", { WU: { gihWr: 0.6, games: 800, delta: 4.5 } });
    byDeck("W2", { WU: { gihWr: 0.5, games: 30, delta: -2 } });
    writeFileSync(join(dir, "cards.json"), JSON.stringify(cards));
    expect((await cli(dir, "search", "member:fly", "--scope", "wu", "--all-cards")).out).toContain("Sky Spy (U, mv 2, WR Δ −1.2, WR in WU +4.5 over 800 games)");
    expect((await cli(dir, "explain", "fly")).out).toContain("  W2 · WR in WU −2.0 over 30 games (low data)");
    expect((await cli(dir, "rule", "set", "wra", "--scope", "archetype:wu", "--text", "avg(wrarch) >= 0")).code).toBe(0);
    // W2's 30 games are low data: left out; the other WU cube cards have no value. Nothing is averaged.
    expect((await cli(dir, "explain", "wra")).out).toContain("(0 cards; 4 left out: 1 low data, 3 no data) provisional");
  });
  it("explain prints the cards an average left out for a win-rate warning, and why", async () => {
    const dir = setup();
    const cards = JSON.parse(readFileSync(join(dir, "cards.json"), "utf8"));
    Object.assign(cards.find((c: { id: string }) => c.id === "W2"), { games: 5000, ata: 9, ataResidual: 5 });
    writeFileSync(join(dir, "cards.json"), JSON.stringify(cards));
    expect((await cli(dir, "rule", "set", "avgwr", "--scope", "cube", "--text", "avg(wr) >= 0")).code).toBe(0);
    const out = (await cli(dir, "explain", "avgwr")).out;
    expect(out).toContain("(3 cards; 1 left out: 1 picked late) provisional"); // 1 of 4
    expect(out).toContain("  W2 — 3 · left out: picked late");
  });
  it("search prints each card's ATA when it has one and sorts by it", async () => {
    const dir = setup();
    const cards = JSON.parse(readFileSync(join(dir, "cards.json"), "utf8"));
    Object.assign(cards.find((c: { id: string }) => c.id === "U3"), { ata: 2.25, ataPicks: 800 });
    writeFileSync(join(dir, "cards.json"), JSON.stringify(cards));
    const r = await cli(dir, "search", "t:creature", "--sort", "ata", "--all-cards");
    expect(r.out.split("\n")[1]).toBe("  Sky Spy (U, mv 2, WR Δ −1.2, ATA 2.25)");
  });
  it("search reads member: in the colour or archetype given with --scope", async () => {
    const dir = setup();
    expect((await cli(dir, "search", "member:fly", "--scope", "wu", "--all-cards")).out).toContain("Sky Spy");
    const r = await cli(dir, "search", "member:fly", "--all-cards");
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/member:.*--scope/);
  });
  it("exits 2 with a readable message on bad input", async () => {
    const dir = setup();
    const r = await cli(dir, "search", "foo:bar");
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/Unknown filter "foo"/);
    expect((await cli(dir, "nonsense")).out).toMatch(/Unknown command "nonsense"/);
  });
  it("about --gold --star writes the archetypes' gold cards as card images, no star without its address; --no-footer drops the link", async () => {
    const dir = setup();
    const p = JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8"));
    p.current.push("WU1", "WU2");
    writeFileSync(join(dir, "cubewarden.json"), JSON.stringify(p));
    const r = await cli(dir, "about", "--gold", "--star");
    expect(r.code).toBe(0);
    expect(r.out).toContain("### Azorius Flyers {W}{U}\n\n- Flyers\n\n**Gold cards**\n\n<<[[!WU1]]>>\n\n**Hybrid cards**\n\n<<[[!WU2]]>>");
    expect(r.out).not.toMatch(/star/i); // no image address yet: no star line at all
    expect(r.out).toContain("Made with [cubewarden](https://cubewarden.vercel.app)");
    expect((await cli(dir, "about", "--no-footer")).out).not.toContain("Made with");
  });
  it("about --numbers links Scryfall to the counted cards; --candidates searches the filter in the allowed sets", async () => {
    const dir = setup();
    const p = JSON.parse(readFileSync(join(dir, "cubewarden.json"), "utf8"));
    p.config.rules.push(rule("cube-sets", { kind: "cube" }, "every(s:fdn,tmt)"));
    writeFileSync(join(dir, "cubewarden.json"), JSON.stringify(p));
    const line = (await cli(dir, "about", "--numbers")).out.split("\n").find((l) => l.startsWith("- Flyers"))!;
    expect(line).toContain("[Scryfall](https://scryfall.com/search?q=" + new URLSearchParams({ q: '!"W2" s:fdn' }).toString().slice(2)); // the counted card
    expect(line).not.toContain("candidates");
    const cand = (await cli(dir, "about", "--numbers", "--candidates")).out.split("\n").find((l) => l.startsWith("- Flyers"))!;
    expect(cand).toContain(encodeURIComponent("(s:fdn or s:tmt)").replace(/%20/g, "+").replace(/\(/g, "%28").replace(/\)/g, "%29"));
  });
  it("export csv leaves the status to CubeCobra unless --status names one", async () => {
    const dir = setup();
    expect((await cli(dir, "export", "csv")).out.split("\n")[1]).toContain(",common,,,Non-foil,");
    expect((await cli(dir, "export", "csv", "--status", "Owned")).out.split("\n")[1]).toContain(",common,,Owned,Non-foil,");
    const bad = await cli(dir, "export", "csv", "--status", "Mine");
    expect(bad.code).toBe(2);
    expect(bad.out).toMatch(/Not Owned/);
  });
  it("showcase set/rm keeps About sections of cube cards; about --showcase picks them, --no-showcase drops them", async () => {
    const dir = setup();
    const set = await cli(dir, "showcase", "set", "tricks", "--name", "Combat tricks", "--filter", "t:instant", "--csv-tag");
    expect(set.code).toBe(0);
    expect((await cli(dir, "showcase", "set", "picks", "--name", "Picks", "--refs", "fly,w-cre", "--hide")).code).toBe(0);
    const list = JSON.parse((await cli(dir, "showcase", "--json")).out);
    expect(list.map((x: { id: string; show: boolean; cards: string[] }) => [x.id, x.show, x.cards])).toEqual([["tricks", true, ["W3"]], ["picks", false, ["W1", "W2"]]]);
    expect((await cli(dir, "about")).out).toContain("## Combat tricks\n\n<<[[!W3]]>>");
    expect((await cli(dir, "about")).out).not.toContain("## Picks");
    expect((await cli(dir, "about", "--showcase", "picks")).out).toContain("## Picks\n\n<<[[!W1]][[!W2]]>>");
    expect((await cli(dir, "about", "--no-showcase")).out).not.toContain("## Combat tricks");
    expect((await cli(dir, "export", "csv")).out).toContain('"Combat tricks"');
    expect((await cli(dir, "showcase", "set", "x", "--refs", "nope")).out).toMatch(/Unknown mechanic or rule "nope"/);
    expect((await cli(dir, "showcase", "rm", "tricks")).code).toBe(0);
    expect((await cli(dir, "about")).out).not.toContain("## Combat tricks");
  });
  it("prints help listing every command", async () => {
    const r = await cli(setup(), "help");
    for (const c of ["check", "explain", "search", "try", "apply", "rules", "rule set", "changes", "about", "export", "import", "syntax", "serve", "mechanic set", "archetypes", "archetype set", "archetype rm", "maybeboard [--add", "--maybeboard", "printing <card>", "printings [fix", "showcase set", "showcase rm", "--no-showcase"]) expect(r.out).toContain(c);
  });
});
