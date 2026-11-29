import { WR_ARCHETYPE_LOW_GAMES } from "./archetype-wr.ts";

/** Where each kind of data comes from, in one plain sentence (shown in the page and in llms.txt). */
export const SOURCES: Record<string, string> = {
  cards: "Scryfall: oracle text, types, mana cost, images (api.scryfall.com, cached).",
  tags: "Scryfall Tagger oracle tags (otag:), the community's functional labels for each card, read through CubeCobra.",
  wrRaw: "17Lands GIH WR: win rate of Premier Draft games where the card was drawn or in the opening hand (17Lands Public Datasets, CC BY 4.0).",
  wrDelta: "WR Δ: the adjusted WR (GIH WR minus the strength of the decks the card was played in) minus the average adjusted WR of the commons and uncommons of its set, in percentage points. 0 = an average common or uncommon of its set, so cards from different sets compare; the strength of a set as a whole is not in the number.",
  wrArch: `WR in archetype: the card's GIH WR in the 17Lands Premier Draft decks whose main colours are the archetype's colours (a splash included), minus those decks' own win rate, in points. Under ${WR_ARCHETYPE_LOW_GAMES} games in hand in those decks the value is a small sample: shown marked "low data" (provisional) and left out of rule averages; cards of sets without public 17Lands game data have none. The rank counts every card of the archetype that has a value, low data included.`,
  ata: "ATA: 17Lands average taken at, the mean pick number (1 = first pick of a pack) of Premier Draft picks that took the card, from the set's public draft data (17Lands Public Datasets, CC BY 4.0). Lower = picked earlier. Picks = how many times it was taken. Win-rate cells carry a ⚠ when the value rests on under 200 games, or when the card's GIH WR is 4+ points away from what its ATA predicts in its set (a per-set straight line of GIH WR on ATA over cards with 500+ games and 500+ picks): 4+ above for a card taken after pick 3 = picked later than its WR suggests (WR may be inflated: only drafters in its lane take it); 4+ below = picked earlier (taken on hype, played in decks that don't use it).",
  cube: "CubeCobra public cube JSON (cubecobra.com/cube/api/cubeJSON/<id>).",
  cubecobra: "CubeCobra card data: ELO from draft picks on CubeCobra, how many CubeCobra cubes include the card, how many times it was picked.",
};
