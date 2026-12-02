---
name: cubewarden
description: Check and edit a Magic the Gathering cube against the designer's own rules (whole cube, colours, archetypes) with the cubewarden CLI or the cubewarden page. Use when asked to balance a cube, check cube rules, find cards to add or cut for an archetype or colour, or write cube rules.
---

# cubewarden

The cube lives in a project folder: `cubewarden.json` (rules + card list) and `cards.json` (card data).
If the person has the page open (`cubewarden serve`), work in the page through `window.cubewarden` so they see your
changes; otherwise use the CLI in the project folder.

## Loop

1. `cubewarden check --json`: what is not met. `failing` = primary rules, `warnings` = secondary.
2. `cubewarden explain <id> --json`: the value, the target and the cards behind one rule or mechanic.
3. `cubewarden search "<filter>" --scope <colour or archetype id> --json`: candidates outside the cube. Only cards the
   cube's "every card" rules allow. Default order: most used on CubeCobra (`--sort cubes`); `--sort wr` for win rate, `--sort ata` for 17Lands pick order (average pick when taken, earliest first).
   With `--scope`, `member:<mechanic id>` or `member:any` finds cards that fit that colour's or archetype's mechanics.
   `--maybeboard` looks only at the cards the person kept aside: check there first when they already have candidates.
4. `cubewarden try --add "<card>" --remove "<card>" --json`: the effect on every rule. Nothing is saved.
5. Show the person the swap and its effect. Run `cubewarden apply …` only after they agree.
   Cards the person wants to keep in view without counting them go to the maybeboard: `cubewarden maybeboard --add "<card>"`,
   or `cubewarden apply --remove "<card>" --to-maybeboard` for a cut.
6. Printings: `cubewarden printings` lists cube and maybeboard cards shown in a set the cube's "every card" set rule
   does not allow; `cubewarden printings fix` switches them to an allowed printing (ask first).
   `cubewarden printing "<card>"` lists a card's printings, `cubewarden printing "<card>" <set> [<number>]` picks one.
   A printing changes only what is shown and exported (CSV set and collector number), never what the rules count.

## Rules

`cubewarden syntax` prints the syntax. Write rules with `cubewarden rule set <id> --scope <scope> --name "<name>" --text "<rule>"`.
Scopes: `cube`, `color:W`…`color:G`, `color:C`, `color:L`, `archetype:<id>`, `allColors`, `allArchetypes`.
`cubewarden archetypes` lists the archetypes; `cubewarden archetype set <id> [--name "…"] [--colors WB] [--description "…"]`
changes one (only the flags given) or creates one from a new id; `cubewarden archetype rm <id>` deletes it with its
mechanics and the rules scoped to it.
Every rule is the person's: never add one they did not ask for.

## Rules of conduct

- Nothing is written to CubeCobra. To publish, give the person `cubewarden changes` (a changelist) or
  `cubewarden export csv [--status <CubeCobra status>]` (status empty by default: CubeCobra's own "Not Owned"), and `cubewarden about [--star] [--gold] [--no-footer]` (About text: intro, star image,
  archetypes with their gold cards as card images, the showcase sections, a cubewarden link, and a last line that
  stores the rules). A showcase section (`cubewarden showcase set <id> --name "Sweepers" --filter "otag:sweeper"` or
  `--refs w-sweeper,b-sweeper`) shows a kind of cube card as card images in the About; it has no target and is never
  checked.
- Win rates are a choice of the designer, not a quality score: do not suggest cuts by win rate unless a rule says so.
- `wr` is the WR Δ in points above (+) or below (−) the average common or uncommon of the card's set
  (`avg(wr, member:any) in 1..3.5`, `wr>=1.5`); `wrraw` is the raw GIH WR in percent. Never write `wr` in percent.
- In an archetype (`--scope <archetype id>`, or explaining its rules and mechanics) cards carry `wrArchetype`: their
  17Lands GIH WR in decks of the archetype's main colours, `delta` in points above those decks' own WR (null for
  sets without public game data; `lowData: true` under 200 games: a small sample). In archetype rules and archetype searches it is `wrarch` (points, e.g. `avg(wrarch, member:any) in 2..3.5`);
  outside an archetype it has no value. Averages leave out values on fewer than 200 games (provisional) and report
  `excluded`, `leftOut` and `provisional: true` when a quarter or more of the cards were left out: say so when quoting it.
- Every average over `wr`, `wrraw` or `wrarch` leaves out the cards whose value has a `wrWarnings` entry (`lowData`,
  `pickLate`, `pickEarly`) and says so in `excluded` / `leftOut`; `explain` marks those cards with `leftOut`.
- `spellmv` matches any mana value a card can be cast for as a noncreature spell (its own, an adventure or omen side,
  kicker, flashback and other recasts; X spells go up from X=0); `mv` is only the front face's printed mana value.
  Creatures without a spell side and lands never match `spellmv`. Scryfall cannot filter it.
