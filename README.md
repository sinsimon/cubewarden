# cubewarden

Keep a Magic: The Gathering cube balanced against **rules you write yourself**: for the whole cube, for each colour
and for each archetype. Import a cube from CubeCobra, write the rules, then edit the list until they pass. Changes go
back to CubeCobra as a changelist or a CSV.

cubewarden ships no rules of its own. "At most 360 cards", "3 gold cards per archetype" or "cards on average 1 to
3.5 win-rate points above their set's average common" are rules a designer writes for their cube.

## Rules in one minute

A rule is a **scope**, a **measure** and a **target**, written as text:

```
count() <= 360                                  whole cube: at most 360 cards
every(s:fdn,trk,dft)                            every card printed in one of these sets
count(t:creature) >= 55%                        each colour: at least 55% creatures
count(c=scope -is:hybrid) = 3 fixed             each archetype: exactly 3 gold cards (never scaled)
avg(wr, member:any) in 1..3.5                   archetype members average 1 to 3.5 points of WR Δ (see Card data)
otag:counterspell >= 4                          blue: at least 4 counterspells
curve(t:creature) 1:1..3 2:5..7 3:4..6 6+:0..2  creatures per mana value (6+ = six and above)
curve(t:creature) 2:20%..30% 3:15%..25%         the same in percent of the creatures
curve(-t:land) 1-2:8..12 3-4:6..9 5+:2..4       a bucket can cover a range of mana values (1-2 = one or two)
count(spellmv<=2) >= 12                         spells castable for 2 or less (kicker, flashback, adventures… count)
```

An **archetype** is 2 to 5 colours, a name and **mechanics**: a mechanic is a filter (with AND, OR, groups and NOT)
plus an optional target. Filters use CubeCobra and Scryfall syntax (`otag:`, `t:`, `o:`, `kw:`, `mv`, `c=`…), plus
terms of their own: `spellmv` (every mana value a card can be cast for as a noncreature spell: adventure and omen
sides, kicker, flashback and other recasts), `wr`, `elo`, `member:`. An archetype draws from the nonland cards
castable with its colours: colourless cards, cards in its colours and hybrid cards it can pay for (a `{B/R}` card
counts in UR, a twobrid `{2/R}` card in every archetype).
`cubewarden syntax` prints the whole syntax.

Rules are **primary** (they must pass) or **secondary** (warnings). Counts in a colour or archetype can be read as if
the cube already had its target size.

## Use it

```sh
npx cubewarden import <CubeCobra cube id>     # cubewarden.json: rules + card list (rules restored if saved)
npx cubewarden data build                     # cards.json: card data for the cube and the cards you may add
npx cubewarden serve                          # the workbench on http://localhost:3300
npx cubewarden check                          # every rule not met; exit code 1 when a primary rule fails
```

Until cubewarden is on npm, run it from a clone: `git clone https://github.com/sinsimon/cubewarden && cd cubewarden
&& npm install && npm link`, then use `cubewarden` instead of `npx cubewarden`.

The workbench keeps your work in the browser. Changes → "Download project file" hands it to the command line, and
"Open project file" loads one an agent changed.

### Saving rules inside CubeCobra

CubeCobra has no write API. Overview → "About for CubeCobra" builds the text to paste into your cube on CubeCobra (its About,
Edit Primer, first tab, which the overview also shows):
an optional intro, the archetype star as an image (the cubewarden star link, `https://cubewarden.vercel.app/star.svg?WU=…`,
drawn on the fly from the archetype names in the link with nothing stored; or download the PNG, upload it anywhere
that gives an https address and paste the address: CubeCobra shows no other kind of image), each archetype's name and description, its gold and
hybrid cards as CubeCobra card images (`[[!Name|id]]`, nothing to upload), optionally each mechanic's current count
with links to your cube on CubeCobra (filtered by the tag the CSV gives those cards; the cube id comes from the
import or Cube settings) and to exactly the counted cards on Scryfall (by name, in the set of their printing), plus,
on request, "candidates on Scryfall" (the filter searched in the sets your "every card" set rule allows), and a "Made with
cubewarden" link, each part a checkbox (`cubewarden about --star --gold --no-footer` on the command line).
A showcase section shows a kind of card from the cube as a row of card images, such as the sweepers or the combat
tricks: give it a name and a filter read over the whole cube (`otag:sweeper`), or pick mechanics and rules you already
have (each read in its own colour or archetype, merged), or both. It has no target and is never checked. In the About
panel, "+ Add section" creates one; each can be shown or hidden, moved, and optionally tag its cards with its name in
the CSV (`cubewarden showcase set sweepers --name Sweepers --filter "otag:sweeper"`). It ends with one hidden line (`[cubewarden-v1]: cw:…`, a markdown link definition CubeCobra never displays) that holds
your rules, so importing the cube again restores them.

### Printings

Each card in the cube or the maybeboard is shown and exported in one printing (set and collector number): the one
in your CubeCobra list until you pick another. Click a card's set in the table, or "Printing: … ▾" with one card
selected, to choose among the printings in the card data, or "Other printing (set and number)…" for any printing of
the card on Scryfall (a Commander or Universes Beyond one the card data lacks): it changes the image and the CSV, never
the win rate. With an "every card" set rule, cards shown in a set it does
not allow (say a Commander reprint) are marked ⚠, and "⚠ n printings outside your sets" above the table switches them
all to an allowed printing: the set their win rate comes from, else the newest allowed set. The printing never changes
what the rules count. CubeCobra gets the new printings with "Replace with CSV" (Changes → Download CSV).

## For AI agents

Every operation is available in three places, with the same names and results:

- **Command line**: `cubewarden check | explain | search | try | apply | printing | printings | rules | rule set | archetypes | archetype set | showcase | changes | about | export`,
  with `--json` and exit codes (0 ok, 1 primary rules not met, 2 bad input).
- **In the page**: `window.cubewarden` (`check()`, `explain(id)`, `search(filter)`, `tryChanges({add, remove})`,
  `applyChanges(…)`, `setPrinting(…)`, `useAllowedPrintings()`, `rules()`, `setRule(…)`, `archetypes()`,
  `setArchetype(…)`, `removeArchetype(id)`, `showcase()`, `setShowcase(…)`), for agents that drive a browser.
- **WebMCP**: where the browser supports it, the page registers the same operations as tools (`cubewarden_check`…).

[`web/llms.txt`](web/llms.txt) is the agent-facing summary; [`skills/cubewarden/SKILL.md`](skills/cubewarden/SKILL.md)
is a ready-made skill for agent harnesses.

## Card data

| Data | Source |
|---|---|
| Oracle text, types, costs, images, printings | [Scryfall](https://scryfall.com/docs/api) |
| Oracle tags (functional tags), ELO, cube count, picks | [CubeCobra](https://cubecobra.com) card details (read only) |
| Pick order | [17Lands](https://www.17lands.com) public draft data: ATA (`ata`, average pick when taken, see below) |
| Win rates (optional) | [17Lands](https://www.17lands.com): GIH WR (`wrraw`, in percent) and WR Δ (`wr`, in points, see below) |

**WR Δ** (`wr`, shown signed: `+3.0`, `−1.2`) puts cards from different sets on one scale. The adjusted WR is the
GIH WR minus the strength of the decks the card was played in; the WR Δ is the adjusted WR minus the mean adjusted WR
of the commons and uncommons of the card's set, in percentage points. 0 is an average common or uncommon of its set.
A card whose win rate comes from another set is measured against that set. The strength of a set as a whole is not
in the number. The hosted data keeps each set's mean in `index.json` (`wr.centre`).

**WR in archetype** (a column of the card table, off by default: Columns) reads a card inside one archetype: its GIH WR
in the 17Lands decks whose main colours are the archetype's colours, minus those decks' own win rate, in points, and
its rank among the archetype's cards that have one (`+4.1 · 3/41`). It is not WR Δ: the baseline is the archetype's
decks, not the set's average common. Limits: decks are grouped by main colours, so WB counts WB decks with a splash
too; under 200 games in hand within those decks the value is still shown but marked low data (and ranked too); and
only sets with a public 17Lands game data archive have it (a set still being drafted, read from Card Ratings, has
none). The card data keeps every colour combination per card (`wrByDeck`); agents get it on search and explain
results, plus `wrArchetype` in an archetype. Rules use it as `wrarch`, in points, inside an archetype:
`avg(wrarch, member:any) in 2..3.5` (an archetype or "each archetype" rule). Outside an archetype no card has a value,
so an average there reads "no data" and `wrarch>=2` matches nothing. Averages and `every` rules leave out values on
fewer than 200 games in hand (they are provisional) the same way they leave out cards with no value, and say how many:
"+2.3 (41 cards; 16 left out: 12 low data, 4 no data)"; averages also leave out cards picked far from their WR (below). When the cards left out are a quarter or more of the cards the
rule is over, the result is marked provisional (⚠). Filters and the column still show those values, marked.

**ATA** (`ata`, a card table column off by default) is 17Lands' average taken at: the mean pick number, 1 to 14 within
a pack, of the Premier Draft picks that took the card, from the set's public draft data archive (CC BY 4.0). Lower =
picked earlier; `ataPicks` says how many picks it rests on. It reads what drafters took, not how well the card won.
Sets without a draft data archive have none. Filter or sort on it: `ata<=3`, `--sort ata` (earliest first).
Win-rate cells carry a small ⚠ when the value rests on fewer than 200 games, or when the card's GIH WR is 4 or more
points away from what its ATA predicts (per set, a straight line of GIH WR on ATA over cards with 500+ games and 500+
picks; the gap is `ataResidual`). 4+ points above, for a card taken after pick 3: picked later than its WR suggests, so
its WR may be inflated (only drafters in its lane take it); a first-to-third pick cannot be picked earlier and is never
flagged so. 4+ points below: picked earlier than its WR suggests (taken on hype, played in decks that don't use it).
Averages over a win rate (`avg(wr …)`, `avg(wrraw …)`, `avg(wrarch …)`, and the page's "avg WR Δ") leave out every card
whose value carries a ⚠, like cards with no data, and say how many and why: "+1.9 (38 cards; 6 left out: 3 low data,
2 picked late, 1 no data)"; counts, filters and `every` rules still see those cards.

`cubewarden data build` takes the pool from the sets your cube's "every card" rule allows (or `--pool "<Scryfall
query>"`). Win rates are optional: `--winrates <file>` reads precomputed win rates, `--winrates 17lands` reads 17Lands'
public card ratings, which today only carry games for sets still being drafted. Data is fetched on your computer
and cached in `.cache/` (`--refresh` to fetch again). Nothing is written to CubeCobra.

## Hosting

The public site (Vercel) is the page alone: `npm run build:site` without a project folder builds it, and
`vercel.json` serves the card data from this repo's `data` branch at `/data`. A nightly GitHub Action
(`.github/workflows/data.yml`) rebuilds that branch: one JSON file per released set with 17Lands Premier Draft
data, rebuilt only when something changed. Its last step (printSets and WR Δ of every set file) also runs alone,
offline: `cubewarden data recentre --out <dir>`. People's cubes never leave their browser.

## Develop

```sh
npm install
npm test            # vitest
npm run typecheck
npm run build:web   # bundles src/browser.ts and the page's Vaadin components (web/ui.js) into web/dist/
```

`src/` is the engine (no I/O except `cli.ts`, `serve.ts` and `src/data/`). Tests sit on four public seams: the rule
syntax, rule evaluation, CubeCobra import/export, and the workspace API behind the CLI and the page.

## License

MIT
