/**
 * Warnings on a card's win rates, shown next to WR Δ, Raw WR and WR in archetype:
 *   lowData   the value rests on fewer than WR_LOW_GAMES games;
 *   pickLate  its GIH WR is well above what its pick order predicts in its set (ataResidual ≥ ATA_LATE_FLAG) and it is
 *             taken after pick ATA_LATE_MIN_ATA (a first-to-third pick cannot be picked any earlier): drafters take it
 *             late, so mostly the ones in its lane play it and its WR may be inflated;
 *   pickEarly well below (ataResidual ≤ ATA_EARLY_FLAG): taken early on hype, played in decks that don't use it.
 * ataResidual comes from the data step (src/data/ata.ts), so here it is only a threshold.
 */
import type { Card } from "./model.ts";
import { pct } from "./fields.ts";

/** Fewer games than this: a small sample. */
export const WR_LOW_GAMES = 200;
/** Points above the WR its ATA predicts in its set from which a card is "picked later than its WR suggests"... */
export const ATA_LATE_FLAG = 4;
/** ...when it is taken on average after this pick. */
export const ATA_LATE_MIN_ATA = 3;
/** Points (negative) below the WR its ATA predicts from which a card is "picked earlier than its WR suggests". */
export const ATA_EARLY_FLAG = -4;

export type WrWarning = "lowData" | "pickLate" | "pickEarly";

/** Each warning in a few words, as averages list the cards they leave out ("2 low data, 1 picked late"). */
export const WR_WARNING_LABEL: Record<WrWarning, string> = { lowData: "low data", pickLate: "picked late", pickEarly: "picked early" };

/** The warnings of a card's win rate; `games` = the games the shown value rests on (default: the card's GIH games). */
export function wrWarnings(card: Card, games: number | null | undefined = card.games): WrWarning[] {
  const r = card.ataResidual;
  return [
    ...(games != null && games < WR_LOW_GAMES ? ["lowData" as const] : []),
    ...(r != null && r >= ATA_LATE_FLAG && (card.ata ?? 0) > ATA_LATE_MIN_ATA ? ["pickLate" as const] : []),
    ...(r != null && r <= ATA_EARLY_FLAG ? ["pickEarly" as const] : []),
  ];
}

/** The warnings in words, one per line, or "" when there are none. colors: the deck colours `games` were counted in. */
export function wrWarningText(card: Card, games: number | null | undefined = card.games, colors?: string): string {
  const r = card.ataResidual!;
  const pick = () => `ATA ${card.ata!.toFixed(2)}, expected WR ${pct(card.wrRaw! - r / 100)} at that pick, GIH WR ${pct(card.wrRaw)} ` +
    `(${Math.abs(r).toFixed(1)} points ${r > 0 ? "above" : "below"})`;
  const text: Record<WrWarning, () => string> = {
    lowData: () => colors
      ? `provisional: fewer than ${WR_LOW_GAMES} games in hand in these colours (${games} in ${colors} decks)`
      : `provisional: fewer than ${WR_LOW_GAMES} games in hand (${games})`,
    pickLate: () => `picked later than its WR suggests (WR may be inflated: only drafters in its lane take it); ${pick()}`,
    pickEarly: () => `picked earlier than its WR suggests (taken on hype, played in decks that don't use it); ${pick()}`,
  };
  return wrWarnings(card, games).map((w) => "⚠ " + text[w]()).join("\n");
}
