/**
 * How far a card's win rate sits from what its pick order predicts. Per set, a least-squares line of GIH WR on ATA
 * over the cards with at least MIN_GAMES games and ATA_FIT_MIN_PICKS picks; a card's ataResidual is its GIH WR minus
 * the line at its ATA, in points (2 decimals), for those same cards. Fewer than 3 such cards: no line, no residuals.
 */
import type { Card } from "../model.ts";
import { MIN_GAMES } from "./winrates.ts";

/** Picks below which a card's ATA is too noisy to fit or flag. */
export const ATA_FIT_MIN_PICKS = 500;

export function ataResiduals(cards: Pick<Card, "id" | "wrRaw" | "games" | "ata" | "ataPicks">[]): Map<string, number> {
  const fit = cards.filter((c) => c.wrRaw != null && c.ata != null && (c.games ?? 0) >= MIN_GAMES && (c.ataPicks ?? 0) >= ATA_FIT_MIN_PICKS);
  const out = new Map<string, number>();
  if (fit.length < 3) return out;
  const mx = fit.reduce((s, c) => s + c.ata!, 0) / fit.length, my = fit.reduce((s, c) => s + c.wrRaw!, 0) / fit.length;
  const sxx = fit.reduce((s, c) => s + (c.ata! - mx) ** 2, 0);
  if (!sxx) return out;
  const slope = fit.reduce((s, c) => s + (c.ata! - mx) * (c.wrRaw! - my), 0) / sxx;
  for (const c of fit) out.set(c.id, Math.round((c.wrRaw! - (my + slope * (c.ata! - mx))) * 1e4) / 1e2);
  return out;
}
