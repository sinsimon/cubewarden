/**
 * cubewarden command line: the workspace API for people and agents. Files: a project (cubewarden.json:
 * rules + card list) and a card database (cards.json). Exit codes: 0 = done / all primary rules met,
 * 1 = check found primary rules not met, 2 = bad input.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Card } from "./model.ts";
import { archetypeWrText } from "./archetype-wr.ts";
import { fetchCubeCobra } from "./cubecobra.ts";
import { withManaValue } from "./mana-value.ts";
import { points } from "./fields.ts";
import { printingLabel, withScryfallPrintings } from "./printing.ts";
import { SYNTAX_HELP } from "./syntax-help.ts";
import { WR_WARNING_LABEL } from "./wr-warnings.ts";
import { createWorkspace, type Finding, type Project, type SortKey } from "./workspace.ts";

export interface Io { cwd: string; write: (s: string) => void; fetch?: typeof fetch }

const HELP = `cubewarden: keep a cube balanced against your own rules.

Usage: cubewarden <command> [options]   (--project cubewarden.json --cards cards.json --json)

  check                         every rule and mechanic not met; exit 1 if a primary one is not met
  explain <rule id>             a rule's value, target and the cards behind it
  search "<filter>"             cards outside the cube that match (--scope W|wu, --limit 50,
                                --sort cubes|elo|picks|wr|wrraw|ata|mv|name (default cubes: most used on
                                CubeCobra; wr = WR Δ), --reverse to sort the other way (lowest first; cards
                                with no data stay last), --all-cards to ignore the cube's "every card" rules,
                                --maybeboard to look only at the cards kept aside);
                                member:<mechanic>|any|primary|secondary needs --scope
  try --add <card> --remove <card>    effect of a swap on every rule, without saving
  apply --add <card> --remove <card> [--to-maybeboard]  make the swap and save the project; --add "Name (SET)"
                                or "Name (SET) 143" adds the card in that printing (from Scryfall when the card
                                data lacks it)
  printing <card> [<set> [<number>]]  a cube or maybeboard card's printings (allowed sets first), or show and
                                export it in another printing (one the card data lacks is looked up on Scryfall)
  printings [fix [<card>…]]     cards shown in a printing outside the sets your "every card" rule allows; fix
                                switches them to an allowed one (the set of their win rate, else the newest)
  rules                         every rule as text
  rule set <id> --text "<rule>" [--scope color:W] [--name "…"] [--priority secondary]
  rule rm <id>
  mechanics                     every colour and archetype mechanic as text
  mechanic set <id> --text "<filter> >= n" [--scope color:W | archetype:<id>] [--name "…"] [--priority secondary]
  mechanic rm <id>
  archetypes                    every archetype: id, colours, name, its mechanics and the rules scoped to it
  archetype set <id> [--name "…"] [--colors WU] [--description "…"]  change an archetype (only the flags given),
                                or create one from a new id (--colors needed: 2 to 5 of WUBRG)
  archetype rm <id>             delete an archetype with its mechanics and the rules scoped to it
  showcase                      the About's showcase sections: cube cards shown as images (sweepers, combat tricks…)
  showcase set <id> [--name "…"] [--filter "<filter>"] [--refs <id>,<id>] [--show|--hide] [--csv-tag|--no-csv-tag]
                                [--position <n>]   create or change one (only the flags given): its cards are the
                                cube cards the filter matches (whole cube) and the cards of the mechanics or rules
                                named in --refs (each in its own scope), merged; no target, never checked. --csv-tag
                                also tags its cards in the CSV with its name; --position moves it (0 = first)
  showcase rm <id>
  changes                       adds and removes against the imported list
  maybeboard [--add <card>] [--remove <card>]  cards kept aside (CubeCobra's maybeboard); lists them without flags
  about [--numbers [--candidates]] [--star] [--gold] [--no-footer] [--cube-id <id>] [--showcase <id>,<id> | --no-showcase]
                                About text for CubeCobra: intro (the cube's description), --star the archetype
                                star image (config.cube.starImage, an https address), archetypes, --gold each
                                archetype's gold and hybrid cards as card images, --numbers each mechanic's count
                                with links to the cube on CubeCobra (by the CSV's tag, with the cube id) and to
                                exactly the counted cards on Scryfall (--candidates adds the filter searched in the
                                sets the cube's "every card" set rule allows), the
                                showcase sections not hidden (--showcase: these ones, --no-showcase: none), "Made
                                with cubewarden" (unless --no-footer), then the hidden rules line
  export csv [--status <status>]  the whole list as a CSV for CubeCobra's Replace with CSV, with mechanic tags; status
                                empty by default (CubeCobra gives new cards "Not Owned"), or one of Not Owned,
                                Ordered, Owned, Premium Owned, Proxied, Borrowed
  import <CubeCobra id> [--force]  start a project from a public CubeCobra cube (read only); --force replaces
                                an existing project in this folder
  serve [--port 3300]           open the page on this project, for you and for agents in the browser
  data build [--winrates <file>|17lands] [--pool "<Scryfall query>"] [--refresh]
                                cards.json: the cube's cards and every card you may add (see data help)
  syntax                        the filter and rule syntax
`;

interface Args { _: string[]; flags: Record<string, string[]>; bool: Set<string> }
const BOOL = new Set(["json", "numbers", "star", "gold", "no-footer", "all-cards", "help", "force", "refresh", "to-maybeboard", "maybeboard", "reverse",
  "show", "hide", "csv-tag", "no-csv-tag", "no-showcase", "candidates"]);
function parseArgs(argv: string[]): Args {
  const a: Args = { _: [], flags: {}, bool: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith("--")) {
      const k = t.slice(2);
      if (BOOL.has(k)) a.bool.add(k);
      else (a.flags[k] ||= []).push(argv[++i] ?? "");
    } else a._.push(t);
  }
  return a;
}

class UsageError extends Error {}

export async function run(argv: string[], io: Io): Promise<number> {
  const args = parseArgs(argv);
  const flag = (k: string) => args.flags[k]?.at(-1);
  const json = args.bool.has("json");
  const out = (v: unknown, text: string) => io.write((json ? JSON.stringify(v, null, 2) : text) + "\n");
  const projectPath = resolve(io.cwd, flag("project") || "cubewarden.json");
  const cardsPath = resolve(io.cwd, flag("cards") || "cards.json");

  async function load() {
    const project: Project = JSON.parse(await readFile(projectPath, "utf8"));
    const raw = JSON.parse(await readFile(cardsPath, "utf8"));
    const list: Card[] = Array.isArray(raw) ? raw : raw.cards;
    return createWorkspace(project, Object.fromEntries(list.map((c) => [c.id, withManaValue(c)])));
  }
  const save = (p: Project) => writeFile(projectPath, JSON.stringify(p, null, 1) + "\n");
  /** Runs a change; a printing the card data lacks is looked up on Scryfall first. */
  const scryfall = <T>(f: () => T): Promise<T> => Promise.resolve(withScryfallPrintings(f, { fetch: io.fetch ?? fetch, headers: { "User-Agent": "cubewarden/0.1" } }));
  const line = (f: Finding) => `  ${f.scope} · ${f.name}: ${f.value ?? "?"}${f.buckets ? " bucket(s) off" : ""}${f.leftOut ? ` (${f.leftOut})${f.provisional ? " provisional" : ""}` : ""} (target ${f.target}) ${f.status}${f.error ? " — " + f.error : ""}\n      ${f.rule}` +
    (f.buckets || []).map((b) => `\n      MV${b.label} ${b.value}${b.target.includes("%") ? "%" : ""} (target ${b.target}) ${b.status}`).join("");

  try {
    const [cmd, ...rest] = args._;
    switch (cmd) {
      case undefined: case "help": io.write(HELP); return 0;
      case "syntax": io.write(SYNTAX_HELP); return 0;
      case "check": {
        const r = (await load()).check();
        const text = [
          `${r.size} cards${r.targetSize ? ` (target ${r.targetSize})` : ""}: ${r.ok ? "every primary rule is met" : `${r.failing.length} primary rule(s) not met`}`,
          ...(r.failing.length ? ["Not met:", ...r.failing.map(line)] : []),
          ...(r.warnings.length ? ["Warnings (secondary):", ...r.warnings.map(line)] : []),
        ].join("\n");
        out(r, text);
        return r.ok ? 0 : 1;
      }
      case "explain": {
        if (!rest[0]) throw new UsageError("explain needs a rule id (see `cubewarden rules`)");
        const e = (await load()).explain(rest[0]);
        const text = [line(e).trimStart(), ...(e.byScope || []).map((s) => `  ${s.scope}: ${s.value ?? "?"} ${s.status}`),
          ...e.cards.map((c) => `  ${c.name}${typeof c.value === "number" ? ` — ${c.value}` : ""}${c.leftOut ? " · left out: " + c.leftOut.map((w) => WR_WARNING_LABEL[w]).join(", ") : ""}${c.wrArchetype ? " · " + archetypeWrText(c.wrArchetype) : ""}`)].join("\n");
        out(e, text);
        return 0;
      }
      case "search": {
        if (!rest[0]) throw new UsageError('search needs a filter, e.g. cubewarden search "otag:removal c=w"');
        const mb = args.bool.has("maybeboard");
        const r = (await load()).search(rest[0], { scope: flag("scope"), limit: flag("limit") ? Number(flag("limit")) : undefined, respectCubeRules: !args.bool.has("all-cards"), sort: flag("sort") as SortKey | undefined, reverse: args.bool.has("reverse"), source: mb ? "maybeboard" : "all" });
        out(r, [`${r.total} card(s)${mb ? " in the maybeboard" : ""}`, ...r.cards.map((c) => `  ${c.name} (${c.colors || "C"}, mv ${c.mv}${c.wrDelta != null ? `, WR Δ ${points(c.wrDelta)}` : ""}${c.wrArchetype ? ", " + archetypeWrText(c.wrArchetype) : ""}${c.ata != null ? `, ATA ${c.ata.toFixed(2)}` : ""})`)].join("\n"));
        return 0;
      }
      case "try": case "apply": {
        const w = await load();
        const ch = { add: args.flags.add || [], remove: args.flags.remove || [], toMaybeboard: args.bool.has("to-maybeboard") };
        if (!ch.add.length && !ch.remove.length) throw new UsageError(`${cmd} needs --add and/or --remove`);
        const d = await scryfall(() => (cmd === "try" ? w.tryChanges(ch) : w.applyChanges(ch)));
        if (cmd === "apply") await save(w.project);
        out(d, [`Size ${d.size.before} → ${d.size.after}${cmd === "apply" ? " (saved)" : " (not saved)"}`,
          ...d.changed.map((c) => `  ${c.scope} · ${c.name}: ${c.before.value} ${c.before.status} → ${c.after.value} ${c.after.status}`)].join("\n"));
        return 0;
      }
      case "rules": {
        const r = (await load()).rules();
        out(r, r.map((x) => `${x.id}  ${x.scope}  ${x.priority}  ${x.name}: ${x.text}`).join("\n"));
        return 0;
      }
      case "rule": {
        const w = await load();
        if (rest[0] === "set" && rest[1]) {
          const r = w.setRule({ id: rest[1], text: flag("text"), scope: flag("scope"), name: flag("name"), priority: flag("priority") as "primary" | undefined, description: flag("description") });
          await save(w.project);
          out(r, `saved ${r.id}: ${r.text}`);
          return 0;
        }
        if (rest[0] === "rm" && rest[1]) { w.removeRule(rest[1]); await save(w.project); out({ removed: rest[1] }, `removed ${rest[1]}`); return 0; }
        throw new UsageError('use: rule set <id> --text "<rule>" … or rule rm <id>');
      }
      case "mechanics": {
        const r = (await load()).mechanics();
        out(r, r.map((x) => `${x.id}  ${x.scope}  ${x.priority}  ${x.name}: ${x.text}`).join("\n"));
        return 0;
      }
      case "mechanic": {
        const w = await load();
        if (rest[0] === "set" && rest[1]) {
          const r = w.setMechanic({ id: rest[1], text: flag("text"), scope: flag("scope"), name: flag("name"), priority: flag("priority") as "primary" | undefined });
          await save(w.project);
          out(r, `saved ${r.id}: ${r.text}`);
          return 0;
        }
        if (rest[0] === "rm" && rest[1]) { w.removeMechanic(rest[1]); await save(w.project); out({ removed: rest[1] }, `removed ${rest[1]}`); return 0; }
        throw new UsageError('use: mechanic set <id> --text "<filter> >= n" … or mechanic rm <id>');
      }
      case "showcase": {
        const w = await load();
        if (!rest[0]) {
          const r = w.showcase();
          out(r, r.length ? r.map((x) => `${x.id}  ${x.show ? "shown" : "hidden"}${x.csvTag ? "  csv tag" : ""}  ${x.name}: ${x.cards.length} card(s) from ${[x.filter, ...x.refs].filter(Boolean).join(" + ")}`).join("\n") : "no showcase sections");
          return 0;
        }
        if (rest[0] === "set" && rest[1]) {
          const list = (k: string) => (flag(k) == null ? undefined : flag(k)!.split(",").map((x) => x.trim()).filter(Boolean));
          const on = (yes: string, no: string) => (args.bool.has(yes) ? true : args.bool.has(no) ? false : undefined);
          const pos = flag("position");
          const r = w.setShowcase({ id: rest[1], name: flag("name"), filter: flag("filter"), refs: list("refs"), show: on("show", "hide"), csvTag: on("csv-tag", "no-csv-tag"),
            position: pos == null ? undefined : Number(pos) });
          await save(w.project);
          out(r, `saved ${r.id}: ${r.cards.length} card(s)${r.show ? "" : " (hidden)"}`);
          return 0;
        }
        if (rest[0] === "rm" && rest[1]) { w.removeShowcase(rest[1]); await save(w.project); out({ removed: rest[1] }, `removed ${rest[1]}`); return 0; }
        throw new UsageError('use: showcase, showcase set <id> --filter "<filter>" | --refs <ids> …, or showcase rm <id>');
      }
      case "archetypes": {
        const r = (await load()).archetypes();
        out(r, r.map((a) => [`${a.id}  ${a.colors}  ${a.name || "(no name)"}`, a.mechanics.length ? `mechanics: ${a.mechanics.join(", ")}` : "",
          a.rules.length ? `rules: ${a.rules.join(", ")}` : ""].filter(Boolean).join("  ")).join("\n"));
        return 0;
      }
      case "archetype": {
        const w = await load();
        if (rest[0] === "set" && rest[1]) {
          const a = w.setArchetype({ id: rest[1], name: flag("name"), colors: flag("colors"), description: flag("description") });
          await save(w.project);
          out(a, `saved ${a.id}: ${a.name || "(no name)"} (${a.colors})`);
          return 0;
        }
        if (rest[0] === "rm" && rest[1]) {
          const r = w.removeArchetype(rest[1]);
          await save(w.project);
          out(r, `removed ${r.id} with ${r.mechanics.length} mechanics and ${r.rules.length} rule(s)`);
          return 0;
        }
        throw new UsageError('use: archetype set <id> [--name "…"] [--colors WU] [--description "…"] or archetype rm <id>');
      }
      case "changes": {
        const c = (await load()).changes();
        out(c, c.text);
        return 0;
      }
      case "printing": {
        if (!rest[0]) throw new UsageError("use: printing <card> [<set> [<number>]]");
        const w = await load();
        if (rest[1]) {
          const r = await scryfall(() => w.setPrinting(rest[0], rest[1], rest[2]));
          await save(w.project);
          out(r, `${r.name}: ${printingLabel(r.printing)}${r.allowed === false ? " (outside the allowed sets)" : ""} (saved)`);
          return 0;
        }
        const o = w.printings(rest[0]);
        out(o, [`${o.name} (${o.board}):`, ...o.options.map((x) => `  ${x.label.padEnd(10)} ${x.allowed === true ? "allowed" : x.allowed === false ? "outside the allowed sets" : ""}${x.shown ? "  shown" : ""}`.trimEnd())].join("\n"));
        return 0;
      }
      case "printings": {
        const w = await load();
        const none = (x: { name: string; from: string }) => `  ${x.name}: ${x.from}, no printing in an allowed set`;
        if (rest[0] === "fix") {
          const r = w.useAllowedPrintings(rest.length > 1 ? rest.slice(1) : undefined);
          if (r.changed.length) await save(w.project);
          out(r, [`${r.changed.length} card(s) switched to an allowed printing${r.changed.length ? " (saved)" : ""}`,
            ...r.changed.map((x) => `  ${x.name}: ${x.from} → ${x.to}`), ...r.skipped.map(none)].join("\n"));
          return 0;
        }
        if (rest[0]) throw new UsageError("use: printings [fix [<card>…]]");
        const issues = w.printingIssues();
        out(issues, [`${issues.length} card(s) shown outside the allowed sets`, ...issues.map((x) => x.fix
          ? `  ${x.name}: ${printingLabel(x.printing)} → ${printingLabel(x.fix)}${x.board === "maybeboard" ? " (maybeboard)" : ""}`
          : none({ name: x.name, from: printingLabel(x.printing) }))].join("\n"));
        return 0;
      }
      case "maybeboard": {
        const w = await load();
        const ch = { add: args.flags.add || [], remove: args.flags.remove || [] };
        const changed = ch.add.length + ch.remove.length > 0;
        const ids = await scryfall(() => w.maybeboard(ch));
        if (changed) await save(w.project);
        out(ids, [`${ids.length} card(s) in the maybeboard${changed ? " (saved)" : ""}`, ...ids.map((id) => `  ${w.cardsById[id]?.name ?? id}`)].join("\n"));
        return 0;
      }
      case "about": {
        const w = await load();
        const pick = args.bool.has("no-showcase") ? false : flag("showcase") != null ? flag("showcase")!.split(",").map((x) => x.trim()).filter(Boolean) : true;
        io.write(await w.about({ numbers: args.bool.has("numbers"), star: args.bool.has("star"), gold: args.bool.has("gold"), footer: !args.bool.has("no-footer"),
          cubeId: flag("cube-id") || undefined, candidates: args.bool.has("candidates"), showcase: pick }));
        return 0;
      }
      case "export": {
        if (rest[0] !== "csv") throw new UsageError("use: export csv");
        const w = await load();
        io.write(w.csv({ status: (flag("status") ?? "") as never }) + "\n");
        return 0;
      }
      case "import": {
        if (!rest[0]) throw new UsageError("import needs a CubeCobra cube id");
        for (const p of [projectPath, cardsPath]) {
          if (!args.bool.has("force") && existsSync(p)) throw new UsageError(`${p} already exists: import would replace it. Use another folder, or --force to replace it.`);
        }
        const cube = await fetchCubeCobra(rest[0], {}, io.fetch ?? fetch);
        const project: Project = {
          version: 1, cubeId: cube.id, original: cube.mainboard, current: [...cube.mainboard],
          ...(cube.maybeboard.length ? { maybeboard: [...new Set(cube.maybeboard)], originalMaybeboard: [...new Set(cube.maybeboard)] } : {}),
          config: cube.config ?? { version: 1, cube: { name: cube.name }, colors: "WUBRGCL".split("").map((code) => ({ code: code as "W", mechanics: [] })), archetypes: [], rules: [] },
        };
        await save(project);
        await writeFile(cardsPath, JSON.stringify(Object.values(cube.cards)) + "\n");
        out({ cubeId: cube.id, cards: cube.mainboard.length, rulesRestored: !!cube.config },
          `Imported "${cube.name}": ${cube.mainboard.length} cards${cube.maybeboard.length ? ` (${new Set(cube.maybeboard).size} kept in the maybeboard)` : ""}, ${cube.config ? "rules restored from the cube's text" : "no saved rules found"}.\n` +
          (cube.duplicates ? `${cube.duplicates} repeated card(s) counted once.\n` : "") +
          `cards.json now holds the cube's cards only. Next: cubewarden data build, which adds the cards you may add\n` +
          `(from the sets your rules allow, e.g. cubewarden rule set sets --scope cube --name "Sets" --text "every(s:fdn,tla)",\n` +
          `or with --pool "<Scryfall query>"). Then cubewarden check, or cubewarden serve for the page.`);
        return 0;
      }
      case "data": {
        const { runDataCommand } = await import("./data/command.ts");
        return await runDataCommand(argv.slice(argv.indexOf("data") + 1), io);
      }
      case "serve": {
        const { serve } = await import("./serve.ts");
        await serve({ cwd: io.cwd, project: flag("project"), cards: flag("cards"), port: flag("port") ? Number(flag("port")) : undefined, write: io.write });
        return await new Promise<number>(() => {});
      }
      default:
        throw new UsageError(`Unknown command "${cmd}". Run cubewarden help.`);
    }
  } catch (e) {
    io.write((e instanceof Error ? e.message : String(e)) + "\n");
    return 2;
  }
}
