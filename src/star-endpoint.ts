/**
 * GET /star.svg?WU=Name&…: the exported archetype star drawn from its query string alone (see star-svg.ts). Nothing
 * is stored or read besides the query. Deployed on Vercel as api/star.js, a bundle of this file built by
 * scripts/build-api.ts (vercel.json rewrites /star.svg to it).
 */
import { exportStarSvg, parseStarQuery, StarQueryError } from "./star-svg.ts";

export interface StarResponse { status: number; headers: Record<string, string>; body: string }

/** Longest request URL answered: ample for 30 archetypes of 60 characters. */
export const STAR_URL_MAX = 4096;

export function starResponse(url: string): StarResponse {
  const text = (status: number, body: string): StarResponse => ({ status, body, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  if (url.length > STAR_URL_MAX) return text(414, `The star link is longer than ${STAR_URL_MAX} characters.`);
  const q = url.indexOf("?");
  try {
    const { theme, archetypes } = parseStarQuery(q < 0 ? "" : url.slice(q));
    return {
      status: 200,
      body: exportStarSvg(archetypes, { theme }),
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        // The same query always draws the same star: browsers keep it a day, the CDN a month.
        "Cache-Control": "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800",
        // Opened on its own the SVG is a document: it may not run or load anything.
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
      },
    };
  } catch (e) {
    if (e instanceof StarQueryError) return text(400, `Bad star link: ${e.message}.`);
    throw e;
  }
}

/** Vercel Node function: (req, res) in Node's http shape. */
export default function handler(req: { url?: string }, res: { statusCode: number; setHeader(k: string, v: string): void; end(body: string): void }) {
  const r = starResponse(req.url || "");
  res.statusCode = r.status;
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.end(r.body);
}
