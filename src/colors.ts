export const WUBRG = "WUBRG";

/** Any colour string ("uw", "W/U", "GWU") → canonical WUBRG order, upper case. */
export function colorSet(s: string | null | undefined): string {
  const up = String(s || "").toUpperCase();
  return WUBRG.split("").filter((c) => up.includes(c)).join("");
}

/** The mana symbols of a cost, e.g. "{2}{B/R}" → ["2", "B/R"], upper case. */
const symbols = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].map((m) => m[1].toUpperCase());

/**
 * True when one mana symbol can be paid with these colours: generic and colourless always; a coloured symbol {X}
 * (Phyrexian {X/P} too) needs X; a hybrid {X/Y} needs X or Y; a twobrid {2/X} can always be paid with two generic mana.
 */
function payable(symbol: string, colors: string): boolean {
  const parts = symbol.split("/");
  if (parts.some((p) => /^\d+$/.test(p))) return true;
  const coloured = parts.filter((p) => WUBRG.includes(p) && p.length === 1);
  return coloured.length === 0 || coloured.some((c) => colors.includes(c));
}

/**
 * True when the card can be cast with only these colours (any spelling): every face with a mana cost ("A // B", the
 * faces CubeCobra and Scryfall list a cost for) is payable symbol by symbol. False without a mana cost.
 */
export function castableWith(manaCost: string | null | undefined, colors: string): boolean {
  const want = colorSet(colors);
  const faces = String(manaCost || "").split(" // ").filter(Boolean);
  return faces.length > 0 && faces.every((f) => symbols(f).every((s) => payable(s, want)));
}

/** True when a cost holds a hybrid or twobrid symbol ({B/R}, {2/W}, {G/U/P}) on any face; a plain Phyrexian {W/P} is not one. */
export function hasHybridSymbol(manaCost: string | null | undefined): boolean {
  return symbols(String(manaCost || "")).some((s) => s.split("/").filter((p) => p !== "P").length > 1);
}
