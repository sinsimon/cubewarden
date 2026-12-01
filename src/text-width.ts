/**
 * Text width without a browser: Helvetica's advance widths (Arial has the same), per 1000 units of font size, for
 * printable ASCII. The exported star names fit with these, so the server and the page draw the same picture, and a
 * viewer's Helvetica or Arial sets the text as measured.
 */
const ASCII = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722,
  667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833,
  556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

function charWidth(ch: string): number {
  let c = ch.codePointAt(0)!;
  if (c < 32 || c > 126) c = ch.normalize("NFD").codePointAt(0)!; // an accented letter counts as its base letter
  return c >= 32 && c <= 126 ? ASCII[c - 32] : 556;
}

/** Width of a string in Helvetica at this font size. */
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch);
  return (w * size) / 1000;
}
