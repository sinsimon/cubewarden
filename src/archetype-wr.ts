/**
 * WR in archetype: a card's 17Lands GIH WR in the decks whose main colours are an archetype's colours (Card.wrByDeck),
 * read as points above those decks' own WR. "WB" decks include WB decks with a splash. Sets without public game data
 * have no per-deck win rates, so their cards have no WR in archetype.
 */
import type { Card, DeckWr } from "./model.ts";
import { colorSet } from "./colors.ts";
import { points } from "./fields.ts";

/** Games in hand within the colours below which the value is noise and reads as missing. */
export const WR_ARCHETYPE_MIN_GAMES = 200;

/** A card's WR in the decks of `colors` (WUBRG order). */
export interface ArchetypeWr extends DeckWr { colors: string }
/** The same with its rank among a list of cards: 1 = the highest delta, out of `of` cards that have a value. */
export interface RankedArchetypeWr extends ArchetypeWr { rank: number; of: number }

/** The card's WR in decks of these main colours, or null without colours, without data or under the floor. */
export function wrInArchetype(card: Card, colors: string | null | undefined): ArchetypeWr | null {
  const key = colorSet(colors);
  const w = key ? card.wrByDeck?.[key] : undefined;
  return w && w.games >= WR_ARCHETYPE_MIN_GAMES ? { colors: key, ...w } : null;
}

/** Each card's WR in archetype by id, ranked among the given cards that have one (ties by name). Empty without colours. */
export function archetypeWrRanks(cards: Card[], colors: string | null | undefined): Record<string, RankedArchetypeWr> {
  const known = cards.map((c) => [c, wrInArchetype(c, colors)] as const).filter((x): x is readonly [Card, ArchetypeWr] => !!x[1]);
  known.sort((a, b) => b[1].delta - a[1].delta || a[0].name.localeCompare(b[0].name));
  return Object.fromEntries(known.map(([c, w], i) => [c.id, { ...w, rank: i + 1, of: known.length }]));
}

/** "WR in WU +4.5 over 800 games". */
export const archetypeWrText = (w: ArchetypeWr) => `WR in ${w.colors} ${points(w.delta)} over ${w.games.toLocaleString("en")} games`;
