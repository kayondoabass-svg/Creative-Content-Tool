// Local-only rendered-layout checks. Never change application auth or sessions.
import {execFileSync} from "node:child_process";
import {mkdirSync, writeFileSync, mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import {build} from "esbuild";

const root = process.cwd();
const output = path.join(root, "generated-artifacts/workspace-geometry");
mkdirSync(output, {recursive: true});
const chromium = process.env.CHROMIUM_BIN || execFileSync("sh", ["-c", "command -v chromium || command -v chromium-browser"], {encoding: "utf8"}).trim();
await build({
  entryPoints: ["client/src/workspace-layout.fixture.tsx"], outfile: path.join(output, "fixture.js"),
  bundle: true, format: "iife", platform: "browser", jsx: "automatic", logLevel: "silent",
  alias: {"@": path.join(root, "client/src"), "@shared": path.join(root, "shared"), "@assets": path.join(root, "attached_assets")},
  define: {"process.env.NODE_ENV": '"production"', "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "false"},
});
execFileSync(path.join(root, "node_modules/.bin/tailwindcss"), ["-i", "client/src/index.css", "-o", path.join(output, "fixture.css")], {stdio: "pipe"});
writeFileSync(path.join(output, "index.html"), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./fixture.css"></head><body><div id="root"></div><script src="./fixture.js"></script></body></html>');
const results = [];
for (const width of [1440, 1024, 390]) for (const flow of ["document", "internal"])
  for (const theme of ["light", "dark"]) for (const content of ["minimal", "short", "long"]) {
  const profile = mkdtempSync(path.join(tmpdir(), "bb-workspace-"));
  const query = new URLSearchParams({theme, content, history: content === "long" ? "24" : "0",
    flow,
    mobileHistory: width < 1024 && content === "long" ? "1" : "0"});
  const url = `file://${output}/index.html?${query}`;
  try {
    const dom = execFileSync(chromium, ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--allow-file-access-from-files",
      "--no-first-run", "--hide-scrollbars", `--user-data-dir=${profile}`, `--window-size=${width},900`, "--virtual-time-budget=4000", "--dump-dom", url],
      {encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000, maxBuffer: 8 * 1024 * 1024});
    const payload = dom.match(/<pre id="layout-result"[^>]*>([\s\S]*?)<\/pre>/)?.[1];
    assert.ok(payload, `No measurements for ${width}/${theme}/${content}`);
    const result = JSON.parse(payload.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    results.push(result);
    writeFileSync(path.join(output, "results.json"), JSON.stringify(results, null, 2));
    assert.equal(result.passed, true, `${width}/${flow}/${theme}/${content}: ${JSON.stringify(result.checks)}`);
  } finally {
    rmSync(profile, {recursive: true, force: true});
  }
}
writeFileSync(path.join(output, "results.json"), JSON.stringify(results, null, 2));
console.log(`PASS: ${results.length} local rendered workspace cases across document and internal scroll modes. Home footer reaches the true document bottom with no body gap; internal scroll geometry remains available for editor routes. API responses were fixture data, not a production login.`);
