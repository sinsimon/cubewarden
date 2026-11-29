/**
 * Warnings on a card's win rates, shown next to WR Δ, Raw WR and WR in archetype:
 *   lowData   the value rests on fewer than WR_LOW_GAMES games;
 *   pickLate  its GIH WR is well above what its pick order predicts in its set (ataResidual ≥ ATA_RESIDUAL_FLAG):
 *             drafters take it late, so mostly the ones in its lane play it and its WR may be inflated;
 *   pickEarly well below (ataResidual ≤ −ATA_RESIDUAL_FLAG): taken early on hype, played in decks that don't use it.
 * ataResidual comes from the data step (src/data/ata.ts), so here it is only a threshold.
 */
import type { Card } from "./model.ts";
import { pct } from "./fields.ts";

/** Fewer games than this: a small sample. */
export const WR_LOW_GAMES = 200;
/** Points between a card's GIH WR and the WR its ATA predicts in its set, from which the gap is flagged. */
export const ATA_RESIDUAL_FLAG = 3;

export type WrWarning = "lowData" | "pickLate" | "pickEarly";

/** The warnings of a card's win rate; `games` = the games the shown value rests on (default: the card's GIH games). */
export function wrWarnings(card: Card, games: number | null | undefined = card.games): WrWarning[] {
  const r = card.ataResidual;
  return [
    ...(games != null && games < WR_LOW_GAMES ? ["lowData" as const] : []),
    ...(r != null && r >= ATA_RESIDUAL_FLAG ? ["pickLate" as const] : []),
    ...(r != null && r <= -ATA_RESIDUAL_FLAG ? ["pickEarly" as const] : []),
  ];
}

/** The warnings in words, one per line, or "" when there are none. */
export function wrWarningText(card: Card, games: number | null | undefined = card.games): string {
  const pick = () => `ATA ${card.ata!.toFixed(2)}, expected WR ${pct(card.wrRaw! - card.ataResidual! / 100)} at that pick, GIH WR ${pct(card.wrRaw)}`;
  const text: Record<WrWarning, () => string> = {
    lowData: () => `low data: ${games} games (under ${WR_LOW_GAMES}), a small sample`,
    pickLate: () => `picked later than its WR suggests (WR may be inflated: only drafters in its lane take it); ${pick()}`,
    pickEarly: () => `picked earlier than its WR suggests (taken on hype, played in decks that don't use it); ${pick()}`,
  };
  return wrWarnings(card, games).map((w) => "⚠ " + text[w]()).join("\n");
}
