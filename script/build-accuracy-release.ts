// Additive main-site build: retain TV, media, fonts and all older hashed assets.
import { build } from "esbuild";
import { build as viteBuild } from "vite";
import { readFile } from "node:fs/promises";
await viteBuild({ build: { emptyOutDir: false }, publicDir: false });
const source = await readFile("script/build.ts", "utf8");
const match = source.match(/const allowlist = \[([\s\S]*?)\];/);
if (!match) throw new Error("Production dependency allowlist was not found.");
const allowlist = Array.from(match[1].matchAll(/"([^"]+)"/g), m => m[1]);
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const serverBundle = await build({
  entryPoints: ["server/index.ts"], platform: "node", bundle: true,
  metafile: true,
  format: "cjs", outfile: "dist/index.cjs", minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  external: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(dep => !allowlist.includes(dep)),
});
if (Object.values(serverBundle.metafile.outputs).some(output => output.imports.some(item => item.path === "@pdf-lib/fontkit")))
  throw new Error("Unicode PDF support must be bundled; this release does not install dependencies on the VPS.");
await build({ entryPoints: ["server/accuracy/smoke.ts"], platform: "node", bundle: true,
  format: "cjs", outfile: "dist/accuracy-check.cjs", external: ["sharp"] });
await build({ entryPoints: ["server/accuracy/unicode-smoke.ts"], platform: "node", bundle: true,
  format: "cjs", outfile: "dist/unicode-check.cjs" });
