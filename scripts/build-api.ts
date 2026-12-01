/**
 * Builds api/star.js, the Vercel function behind /star.svg, from src/star-endpoint.ts. The bundle is committed:
 * Vercel runs plain JavaScript in api/ as is, and a test checks the file matches this build.
 */
import { writeFile } from "node:fs/promises";
import { build } from "esbuild";

const out = await build({
  entryPoints: ["src/star-endpoint.ts"], bundle: true, platform: "node", format: "esm", target: "node20", write: false, legalComments: "none",
  banner: { js: "// Built by scripts/build-api.ts from src/star-endpoint.ts: do not edit." },
});
await writeFile("api/star.js", out.outputFiles[0].text);
console.log("api/star.js built");
