/**
 * WR in archetype: a card's 17Lands GIH WR in the decks whose main colours are an archetype's colours (Card.wrByDeck),
 * read as points above those decks' own WR. "WB" decks include WB decks with a splash. Sets without public game data
 * have no per-deck win rates, so their cards have no WR in archetype.
 */
import type { Card, DeckWr } from "./model.ts";
import { colorSet } from "./colors.ts";
import { points } from "./fields.ts";
import { WR_LOW_GAMES } from "./wr-warnings.ts";

/** Games in hand within the colours below which the value is a small sample: still shown, marked low data. */
export const WR_ARCHETYPE_LOW_GAMES = WR_LOW_GAMES;

/** A card's WR in the decks of `colors` (WUBRG order); lowData: fewer than WR_ARCHETYPE_LOW_GAMES games in hand there. */
export interface ArchetypeWr extends DeckWr { colors: string; lowData: boolean }
/** The same with its rank among a list of cards: 1 = the highest delta, out of `of` cards that have a value. */
export interface RankedArchetypeWr extends ArchetypeWr { rank: number; of: number }

/** The card's WR in decks of these main colours at any sample size, or null without colours or without data. */
export function wrInArchetype(card: Card, colors: string | null | undefined): ArchetypeWr | null {
  const key = colorSet(colors);
  const w = key ? card.wrByDeck?.[key] : undefined;
  return w ? { colors: key, ...w, lowData: w.games < WR_ARCHETYPE_LOW_GAMES } : null;
}

/** Each card's WR in archetype by id, ranked among the given cards that have one, low data included (ties by name). Empty without colours. */
export function archetypeWrRanks(cards: Card[], colors: string | null | undefined): Record<string, RankedArchetypeWr> {
  const known = cards.map((c) => [c, wrInArchetype(c, colors)] as const).filter((x): x is readonly [Card, ArchetypeWr] => !!x[1]);
  known.sort((a, b) => b[1].delta - a[1].delta || a[0].name.localeCompare(b[0].name));
  return Object.fromEntries(known.map(([c, w], i) => [c.id, { ...w, rank: i + 1, of: known.length }]));
}

/** "WR in WU +4.5 over 800 games", with " (low data)" under WR_ARCHETYPE_LOW_GAMES games. */
export const archetypeWrText = (w: ArchetypeWr) =>
  `WR in ${w.colors} ${points(w.delta)} over ${w.games.toLocaleString("en")} games${w.lowData ? " (low data)" : ""}`;
