// Built by scripts/build-api.ts from src/star-endpoint.ts: do not edit.

// src/colors.ts
var WUBRG = "WUBRG";
function colorSet(s) {
  const up = String(s || "").toUpperCase();
  return WUBRG.split("").filter((c) => up.includes(c)).join("");
}

// src/star.ts
function chordBadgeT(k, n2) {
  return 0.5 + (k - (n2 - 1) / 2) * 0.2;
}
var GAP = 6;
var LINE = 14;
var ASCENT = 9;
var DESCENT = 3;
var PAD = 6;
var BADGE_PAD = 5;
var PHI2 = ((1 + Math.sqrt(5)) / 2) ** 2;
var reach = (n2) => GAP + ASCENT + DESCENT + (n2 - 1) * LINE;
function fitLines(text, width, measure, maxLines) {
  const cut = (s) => {
    if (measure(s) <= width) return s;
    let n2 = s.length;
    while (n2 > 1 && measure(s.slice(0, n2).trimEnd() + "\u2026") > width) n2--;
    return s.slice(0, n2).trimEnd() + "\u2026";
  };
  const words = text.trim().split(/\s+/).filter(Boolean), out = [];
  let i = 0;
  while (i < words.length && out.length < maxLines) {
    if (out.length === maxLines - 1) {
      out.push(cut(words.slice(i).join(" ")));
      break;
    }
    if (measure(words[i]) > width) {
      out.push(cut(words.slice(i).join(" ")));
      break;
    }
    let line = words[i++];
    while (i < words.length && measure(line + " " + words[i]) <= width) line += " " + words[i++];
    out.push(line);
  }
  return out;
}
var COLOR_GROUP_NAMES = /* @__PURE__ */ new Set([
  "azorius",
  "dimir",
  "rakdos",
  "gruul",
  "selesnya",
  "orzhov",
  "izzet",
  "golgari",
  "boros",
  "simic",
  "bant",
  "esper",
  "grixis",
  "jund",
  "naya",
  "abzan",
  "jeskai",
  "sultai",
  "mardu",
  "temur"
]);
function compactName(name) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.length > 1 && COLOR_GROUP_NAMES.has(words[0].toLowerCase()) ? words.slice(1).join(" ") : words.join(" ");
}
var whole = (lines, text) => lines.join(" ") === text.trim().split(/\s+/).filter(Boolean).join(" ");
function fitName(name, width, measure, maxLines) {
  const full = fitLines(name, width, measure, maxLines);
  const short = compactName(name);
  return whole(full, name) || short === name.trim() ? full : fitLines(short, width, measure, maxLines);
}
function enemyLabel(colors, names, g, measure) {
  if (colors.length !== 2 || !names.length) return null;
  const a = WUBRG.indexOf(colors[0]), b = WUBRG.indexOf(colors[1]);
  if (a < 0 || b < 0) return null;
  const i = (b - a + 5) % 5 === 2 ? a : (a - b + 5) % 5 === 2 ? b : -1;
  if (i < 0) return null;
  const pos = (k) => {
    const t = (-90 + 72 * (k % 5)) * Math.PI / 180;
    return [g.cx + g.radius * Math.cos(t), g.cy + g.radius * Math.sin(t)];
  };
  const [x0, y0] = pos(i), [x2, y2] = pos(i + 2), [x1, y1] = pos(i + 1);
  const len = Math.hypot(x2 - x0, y2 - y0), ux = (x2 - x0) / len, uy = (y2 - y0) / len;
  const fromI = names.map((_, k) => (WUBRG[i] === colors[0] ? chordBadgeT(k, names.length) : 1 - chordBadgeT(k, names.length)) * len);
  const end = Math.min(len / PHI2 - PAD, ...fromI.map((d) => d - g.badgeRadius - BADGE_PAD));
  const start = (n3) => Math.max(g.nodeRadius + PAD, reach(n3) / Math.tan(Math.PI / 5) + 4);
  let angle = Math.atan2(uy, ux) * 180 / Math.PI;
  if (angle > 90) angle -= 180;
  else if (angle <= -90) angle += 180;
  const r = angle * Math.PI / 180, side = -Math.sin(r) * (x1 - x0) + Math.cos(r) * (y1 - y0) > 0 ? 1 : -1;
  const slot = (n3) => ({ from: start(n3), width: Math.max(0, end - start(n3)) });
  let s = slot(1), texts = [];
  if (names.length === 1) {
    const short = compactName(names[0]);
    for (const [text, n3] of [[names[0], 1], [names[0], 2], [short, 1], [short, 2]]) {
      texts = fitLines(text, slot(n3).width, measure, n3);
      if (whole(texts, text)) break;
    }
    s = slot(texts.length);
  } else {
    s = slot(names.length);
    texts = names.map((n3) => fitName(n3, s.width, measure, 1)[0] ?? "");
  }
  const mid = s.from + s.width / 2, n2 = texts.length;
  return {
    x: x0 + ux * mid,
    y: y0 + uy * mid,
    angle,
    width: s.width,
    lines: texts.map((text, k) => ({ text, dy: side < 0 ? -(GAP + DESCENT) - (n2 - 1 - k) * LINE : GAP + ASCENT + k * LINE }))
  };
}

// src/text-width.ts
var ASCII = [
  278,
  278,
  355,
  556,
  556,
  889,
  667,
  191,
  333,
  333,
  389,
  584,
  278,
  333,
  278,
  278,
  556,
  556,
  556,
  556,
  556,
  556,
  556,
  556,
  556,
  556,
  278,
  278,
  584,
  584,
  584,
  556,
  1015,
  667,
  667,
  722,
  722,
  667,
  611,
  778,
  722,
  278,
  500,
  667,
  556,
  833,
  722,
  778,
  667,
  778,
  722,
  667,
  611,
  722,
  667,
  944,
  667,
  667,
  611,
  278,
  278,
  278,
  469,
  556,
  333,
  556,
  556,
  500,
  556,
  556,
  278,
  556,
  556,
  222,
  222,
  500,
  222,
  833,
  556,
  556,
  556,
  556,
  333,
  500,
  278,
  556,
  500,
  722,
  500,
  500,
  500,
  334,
  260,
  334,
  584
];
function charWidth(ch) {
  let c = ch.codePointAt(0);
  if (c < 32 || c > 126) c = ch.normalize("NFD").codePointAt(0);
  return c >= 32 && c <= 126 ? ASCII[c - 32] : 556;
}
function textWidth(s, size) {
  let w = 0;
  for (const ch of s) w += charWidth(ch);
  return w * size / 1e3;
}

// src/star-svg.ts
var W = 820;
var H = 640;
var CX = 410;
var CY = 316;
var RR = 186;
var OUT = RR + 92;
var NODE_R = 31;
var FONT = 11.5;
var DOT = 7;
var MANA_FILL = { W: "#F7F0D4", U: "#A7D2EE", B: "#BFB5B1", R: "#F19E7D", G: "#94CDA4" };
var MANA_LINE = { W: "#C8A93E", U: "#2F7FC1", B: "#5E534F", R: "#D0482C", G: "#2E9150" };
var THEMES = {
  light: { bg: "#FFFFFF", guide: "#D3D8E0", label: "#2B3340", ink: "#1A2130", node: "#8A94A6" },
  dark: { bg: "#161A21", guide: "#3A4150", label: "#D5DAE3", ink: "#E8ECF2", node: "#8A94A6" }
};
var STAR_NAME_MAX = 60;
var STAR_ARCHETYPES_MAX = 30;
var esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var n = (x) => +x.toFixed(2);
function exportStarSvg(archetypes, opts = {}) {
  const T = THEMES[opts.theme ?? "light"], measure = opts.measure ?? ((s) => textWidth(s, FONT));
  const ang = (c) => (-90 + 72 * WUBRG.indexOf(c)) * Math.PI / 180;
  const pos = (c, r = RR) => [CX + r * Math.cos(ang(c)), CY + r * Math.sin(ang(c))];
  const named = archetypes.map((a) => ({ colors: colorSet(a.colors), name: a.name.trim() })).filter((a) => a.name && a.colors.length >= 2);
  const text = (x, y, s, extra = "") => `<text x="${n(x)}" y="${n(y)}" font-size="${FONT}" fill="${T.label}"${extra}>${esc(s)}</text>`;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif"><rect width="${W}" height="${H}" rx="18" fill="${T.bg}"/>`;
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
    const [x1, y1] = pos(WUBRG[i]), [x2, y2] = pos(WUBRG[j]);
    svg += `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${T.guide}" stroke-width="1.5" stroke-dasharray="3 4"/>`;
  }
  const outer = named.filter((a) => a.colors.length === 3 || a.colors.length === 4).map((a) => {
    let vx = 0, vy = 0;
    for (const c of a.colors) {
      vx += Math.cos(ang(c));
      vy += Math.sin(ang(c));
    }
    return { a, t: Math.atan2(vy, vx) };
  }).sort((p, q) => p.t - q.t);
  for (let it = 0; it < 40 && outer.length > 1; it++) {
    for (let i = 0; i < outer.length; i++) {
      const p = outer[i], q = outer[(i + 1) % outer.length];
      let d = q.t - p.t;
      if (i === outer.length - 1) d += 2 * Math.PI;
      if (d < 0.27) {
        const push = (0.27 - d) / 2;
        p.t -= push;
        q.t += push;
      }
    }
  }
  if (outer.length) svg += `<circle cx="${CX}" cy="${CY}" r="${OUT}" fill="none" stroke="${T.guide}" stroke-width="1" stroke-dasharray="2 5"/>`;
  const grads = /* @__PURE__ */ new Set();
  for (const a of named.filter((x) => x.colors.length === 2)) {
    const [x1, y1] = pos(a.colors[0]), [x2, y2] = pos(a.colors[1]), id = "g" + a.colors;
    if (!grads.has(id)) {
      grads.add(id);
      svg += `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"><stop offset="0" stop-color="${MANA_LINE[a.colors[0]]}"/><stop offset="1" stop-color="${MANA_LINE[a.colors[1]]}"/></linearGradient></defs>`;
      svg += `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="url(#${id})" stroke-width="6" stroke-linecap="round" opacity=".85"/>`;
    }
  }
  for (const { a, t } of outer) {
    const bx = CX + OUT * Math.cos(t), by = CY + OUT * Math.sin(t), ox = Math.cos(t), oy = Math.sin(t);
    for (const c of a.colors) {
      const [x, y] = pos(c);
      svg += `<line x1="${n(bx)}" y1="${n(by)}" x2="${n(x)}" y2="${n(y)}" stroke="${T.node}" stroke-width="2.5" opacity=".55"/>`;
    }
    const anchor = Math.abs(ox) < 0.3 ? "middle" : ox > 0 ? "start" : "end";
    svg += text(bx + ox * 16, by + oy * 16 + (oy > 0.3 ? 10 : oy < -0.3 ? -2 : 4), fitName(a.name, 150, measure, 1)[0] ?? "", ` text-anchor="${anchor}"`);
    svg += `<circle cx="${n(bx)}" cy="${n(by)}" r="5" fill="${T.node}"/>`;
  }
  const centre = named.filter((a) => a.colors.length === 5);
  centre.forEach((_, k) => {
    const bx = CX + (k - (centre.length - 1) / 2) * 44;
    svg += `<circle cx="${n(bx)}" cy="${CY}" r="18" fill="${T.bg}" stroke="${T.node}" stroke-width="2.5"/><text x="${n(bx)}" y="${CY + 4}" text-anchor="middle" font-size="11" font-weight="650" fill="${T.ink}">5C</text>`;
  });
  for (const pair of [...new Set(named.filter((a) => a.colors.length === 2).map((a) => a.colors))]) {
    const group = named.filter((a) => a.colors === pair).map((a) => a.name);
    const i = WUBRG.indexOf(pair[0]), j = WUBRG.indexOf(pair[1]);
    if ((j - i + 5) % 5 !== 1 && (i - j + 5) % 5 !== 1) {
      const el = enemyLabel(pair, group, { cx: CX, cy: CY, radius: RR, nodeRadius: NODE_R, badgeRadius: DOT }, measure);
      if (el) svg += `<text transform="translate(${n(el.x)} ${n(el.y)}) rotate(${n(el.angle)})" text-anchor="middle" font-size="${FONT}" fill="${T.label}" paint-order="stroke" stroke="${T.bg}" stroke-width="3" stroke-linejoin="round">` + el.lines.map((l) => `<tspan x="0" y="${l.dy}">${esc(l.text)}</tspan>`).join("") + `</text>`;
      continue;
    }
    const mid = Math.atan2(Math.sin(ang(pair[0])) + Math.sin(ang(pair[1])), Math.cos(ang(pair[0])) + Math.cos(ang(pair[1])));
    const lx = CX + (RR * 0.81 + 30) * Math.cos(mid), ly = CY + (RR * 0.81 + 30) * Math.sin(mid);
    const anchor = Math.abs(Math.cos(mid)) < 0.3 ? "middle" : Math.cos(mid) > 0 ? "start" : "end";
    const lines = group.length === 1 ? fitName(group[0], 150, measure, 2) : group.map((x) => fitName(x, 150, measure, 1)[0] ?? "");
    const y0 = ly + 4 - (lines.length - 1) * 14 / 2;
    svg += `<text text-anchor="${anchor}" font-size="${FONT}" fill="${T.label}">` + lines.map((l, k) => `<tspan x="${n(lx)}" y="${n(y0 + k * 14)}">${esc(l)}</tspan>`).join("") + `</text>`;
  }
  for (const c of WUBRG) {
    const [x, y] = pos(c);
    svg += `<circle cx="${n(x)}" cy="${n(y)}" r="${NODE_R}" fill="${MANA_FILL[c]}" stroke="${MANA_LINE[c]}" stroke-width="3"/><text x="${n(x)}" y="${n(y + 6)}" text-anchor="middle" font-size="18" font-weight="700" fill="#1A2130">${c}</text>`;
  }
  return svg + "</svg>";
}
var StarQueryError = class extends Error {
};
function parseStarQuery(search) {
  let theme = "light";
  const archetypes = [];
  for (const [k, v] of new URLSearchParams(search)) {
    if (k === "theme") {
      if (v !== "light" && v !== "dark") throw new StarQueryError(`theme must be light or dark, not "${v.slice(0, 20)}"`);
      theme = v;
      continue;
    }
    if (!/^[WUBRG]{2,5}$/.test(k) || colorSet(k) !== k) throw new StarQueryError(`"${k.slice(0, 20)}" is not a colour pair: use 2 to 5 of WUBRG in that order (WU, BRG)`);
    const name = v.trim();
    if (!name) throw new StarQueryError(`${k} has no name`);
    if (name.length > STAR_NAME_MAX) throw new StarQueryError(`${k}: names are at most ${STAR_NAME_MAX} characters`);
    if (/[\u0000-\u001f\u007f]/.test(name)) throw new StarQueryError(`${k}: the name has control characters`);
    archetypes.push({ colors: k, name });
    if (archetypes.length > STAR_ARCHETYPES_MAX) throw new StarQueryError(`at most ${STAR_ARCHETYPES_MAX} archetypes`);
  }
  if (!archetypes.length) throw new StarQueryError("no archetypes: add colours=name, e.g. ?WU=Azorius+Fliers");
  return { theme, archetypes };
}

// src/star-endpoint.ts
var STAR_URL_MAX = 4096;
function starResponse(url) {
  const text = (status, body) => ({ status, body, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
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
        "Access-Control-Allow-Origin": "*"
      }
    };
  } catch (e) {
    if (e instanceof StarQueryError) return text(400, `Bad star link: ${e.message}.`);
    throw e;
  }
}
function handler(req, res) {
  const r = starResponse(req.url || "");
  res.statusCode = r.status;
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.end(r.body);
}
export {
  STAR_URL_MAX,
  handler as default,
  starResponse
};
